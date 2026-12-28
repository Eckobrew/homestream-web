'use client';
import { createClientId } from '@/lib/client-id';
import { trackRecommendation } from '@/lib/recommendation-client';
import { browserDecoderParameters } from '@/lib/playback-capabilities';
import { apiFetch } from '@/api/client';

import { usePlaybackFallback } from '@/player/usePlaybackFallback';
import { useMediaDelivery } from '@/player/useMediaDelivery';
import { useCastSession } from '@/player/useCastSession';
import { controlCastBridge, fetchCastBridgeDevices, fetchCastBridgeStatus, loadCastBridgeMedia } from '@/player/castBridge';
import { useSubtitles } from '@/player/useSubtitles';
import { subtitleOptionLabel } from '@/player/subtitle-options';
import { useSubtitleCues } from '@/player/useSubtitleCues';
import { browserSubtitleSource } from '@/player/subtitle-source';
import { useProgress } from '@/player/useProgress';
import { useMediaSession } from '@/player/useMediaSession';
import { useSessionHeartbeat } from '@/player/useSessionHeartbeat';
import { negotiatePlayback, MediaAudioTrack, MediaVersion, SkipSegment, type QualityMode } from '@/player/transport';
import { playbackState } from '@/player/state';
import { isTerminalCreditSkip } from '@/player/skip-segment';
import { isTorrentStreamUrl, torrentStreamUrl, tmdbIdFor, torrentStreamStartSeconds, seekTorrentStreamUrl } from '@/player/torrent-stream';
import { castTextTracks, activeCastSubtitleIds, castReceiverId, castStartupState, clearCastIdle, DEFAULT_RECEIVER_ID, requestCastCapabilities, selectCastSubtitles } from '@/player/cast';
import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import Hls from 'hls.js';
import {
  ArrowLeft,
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  SkipForward,
  Subtitles,
  AudioLines,
  Settings,
  Check,
  X,
  AlertCircle,
  Cast,
  Download,
  Users,
  ListVideo,
} from 'lucide-react';
import { MediaItem, Episode, SubtitleTrack } from '@/types';

interface BuiltinPlayerProps {
  item: MediaItem;
  episode?: Episode;
  onClose: () => void;
  onNextEpisode?: () => void;
}

export const BuiltinPlayer: React.FC<BuiltinPlayerProps> = ({
  item,
  episode,
  onClose,
  onNextEpisode,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const castLoadRef = useRef<(compatible?: boolean) => Promise<void>>(async () => {});
  const castCompatibilityRef = useRef(false);
  const castLoadGeneration = useRef(0);
  const castStartup = useRef<{ position: number; autoplay: boolean; attempt: number; deadline: number } | null>(null);
  const [castError, setCastError] = useState(false);
  const cancelCastLoad = useCallback(() => {
    ++castLoadGeneration.current;
    castStartup.current = null;
  }, []);
  useEffect(() => cancelCastLoad, [cancelCastLoad]);
  const syncCastVolume = useCallback((level: number, muted: boolean) => {
    if (Number.isFinite(level)) setVolume(level);
    setIsMuted(muted);
  }, []);
  const containerRef = useRef<HTMLDivElement>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [stopped, setStopped] = useState(false);
  const [showEndOverlay, setShowEndOverlay] = useState(false);
  const [endRecommendations, setEndRecommendations] = useState<MediaItem[]>([]);
  const [endTrailerKey, setEndTrailerKey] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [autoplayEpisodes, setAutoplayEpisodes] = useState(true);
  const nextEpisodeHandler = useRef<() => void>(() => {});
  const castFinishedItem = useRef('');
  useEffect(() => { setAutoplayEpisodes(localStorage.getItem('homestream-autoplay') !== 'false'); }, []);

  useEffect(() => {
    const prevBody = document.body.style.overflow;
    const prevHtml = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBody;
      document.documentElement.style.overflow = prevHtml;
    };
  }, []);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isVolumeHovered, setIsVolumeHovered] = useState(false);
  const [isVolumeInteracting, setIsVolumeInteracting] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [buffered, setBuffered] = useState(0);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverPos, setHoverPos] = useState<number | null>(null);
  const [streamError, setStreamError] = useState(false);
  const [isMidStreamBuffering, setIsMidStreamBuffering] = useState(false);
  const [isLoadingEpisode, setIsLoadingEpisode] = useState(false);
  const [streamUrl, setStreamUrl] = useState(() => {
    const ytRe = /\/api\/(?:v1\/)?youtube\//;
    if (ytRe.test(item.videoStreamUrl || '') || ytRe.test(item.downloadStreamUrl || '') || ytRe.test(episode?.videoStreamUrl || '') || item.id?.startsWith('yt-')) {
      return episode?.videoStreamUrl || item.videoStreamUrl || item.downloadStreamUrl || '';
    }
    return '';
  });
  const [streamDelivery, setStreamDelivery] = useState<{ url: string; type: string; offset?: number; resume?: number } | null>(null);
  const [isTranscoding, setIsTranscoding] = useState(false);
  const [isLoadingStream, setIsLoadingStream] = useState(!streamUrl);
  const [skipSegments, setSkipSegments] = useState<SkipSegment[]>([]);
  const [versions, setVersions] = useState<MediaVersion[]>([]);
  const [requestedVersionId, setRequestedVersionId] = useState<string | undefined>(undefined);
  const [selectedVersionId, setSelectedVersionId] = useState<string | undefined>(undefined);
  const [audioTracks, setAudioTracks] = useState<MediaAudioTrack[]>([]);
  const [selectedAudioIndex, setSelectedAudioIndex] = useState<number | undefined>(undefined);
  const [qualityMode, setQualityMode] = useState<QualityMode>('auto');
  const [playbackDiag, setPlaybackDiag] = useState<{ playMethod?: string; resolution?: string; sourceVideoCodec?: string; sourceAudioCodec?: string; transcodeReasons?: string } | null>(null);
  const [versionResumeSec, setVersionResumeSec] = useState<number | null>(null);
  const [trickplayUrl, setTrickplayUrl] = useState<string | undefined>(undefined);
  const [trickplayCues, setTrickplayCues] = useState<Array<{ start: number; end: number; src: string; x: number; y: number; w: number; h: number }>>([]);
  const [syncRoomCode, setSyncRoomCode] = useState('');
  const [syncJoinCode, setSyncJoinCode] = useState('');
  const [syncParticipants, setSyncParticipants] = useState<Array<{ profileId: string; name: string }>>([]);
  const [activeMenu, setActiveMenu] = useState<'audio' | 'subtitles' | 'syncplay' | 'settings' | 'episodes' | null>(null);
  const [subtitleStyle, setSubtitleStyle] = useState<{
    size: 'sm' | 'md' | 'lg' | 'xl';
    color: string;
    bg: 'pill' | 'black' | 'shadow';
    bottomPct: number;
  }>({ size: 'md', color: '#ffffff', bg: 'pill', bottomPct: 12 });

  useEffect(() => {
    try {
      const saved = localStorage.getItem('homestream-subtitle-style');
      if (saved) setSubtitleStyle((prev) => ({ ...prev, ...JSON.parse(saved) }));
    } catch {}
  }, []);

  const updateSubtitleStyle = useCallback((patch: Partial<typeof subtitleStyle>) => {
    setSubtitleStyle((prev) => {
      const next = { ...prev, ...patch };
      try { localStorage.setItem('homestream-subtitle-style', JSON.stringify(next)); } catch {}
      return next;
    });
  }, []);

  // Titles that are not in the library stream straight from the swarm via the in-process torrent engine.
  const isTorrentStream = [item.videoStreamUrl, item.downloadStreamUrl, episode?.videoStreamUrl].some(isTorrentStreamUrl);
  const torrentStartSeconds = isTorrentStream && streamUrl ? torrentStreamStartSeconds(streamUrl) : 0;
  const playbackOffsetSeconds = isTorrentStream ? torrentStartSeconds : streamDelivery?.url === streamUrl ? streamDelivery.offset || 0 : 0;
  const nativeSeekController = useRef<AbortController | null>(null);
  const nativeSeekTarget = useRef<number | null>(null);
  const nativeSeekHandler = useRef<(target: number) => Promise<void>>(async () => {});
  const seekTorrentHandler = useRef<(seconds: number) => void>(() => {});

  const [hasTriedFallbackTranscode, setHasTriedFallbackTranscode] = useState(false);
  const [playbackDuration, setPlaybackDuration] = useState<number>(0);

  // Chromecast / Remote Playback state
  const [isCastAvailable, setIsCastAvailable] = useState(false);
  const [isCasting, setIsCasting] = useState(false);
  const [bridgeDeviceId, setBridgeDeviceId] = useState('');
  const [isCastConnecting, setIsCastConnecting] = useState(false);
  const [castDeviceName, setCastDeviceName] = useState<string>('');

  const currentTimeRef = useRef(0);
  const lastProgressTime = useRef(0);
  useEffect(() => {
    currentTimeRef.current = currentTime;
  }, [currentTime]);

  const streamUrlRef = useRef(streamUrl);
  useEffect(() => {
    streamUrlRef.current = streamUrl;
  }, [streamUrl, streamDelivery]);

  const lastCastedUrlRef = useRef<string>('');
  const lastCastedKeyRef = useRef<string>('');
  const castSubtitlesRef = useRef<SubtitleTrack[]>([]);
  const endOverlayAbortRef = useRef<AbortController | null>(null);
  const playbackOffsetRef = useRef(playbackOffsetSeconds);
  playbackOffsetRef.current = playbackOffsetSeconds;
  const isCastingRef = useRef(isCasting);
  isCastingRef.current = isCasting;
  const isLoadingStreamRef = useRef(isLoadingStream);
  isLoadingStreamRef.current = isLoadingStream;

  // Active episode / target ID
  const [activeEpisode, setActiveEpisode] = useState<Episode | undefined>(episode);
  const [activePlayableId, setActivePlayableId] = useState<string | undefined>(
    episode?.id ||
    item.playableEpisodeId ||
    (item.type !== 'Series' ? item.id : undefined)
  );

  const { subtitles, selectedSubtitleId, setSelectedSubtitleId, isLoadingSubtitles } = useSubtitles(activePlayableId, videoRef, selectedVersionId, playbackOffsetSeconds);
  const selectedSoftSubtitle = subtitles.find(track => track.id === selectedSubtitleId && !track.burnIn);
  const { lines: activeCueLines, error: subtitleLoadError } = useSubtitleCues(videoRef, selectedSoftSubtitle?.src);
  const torrentTmdb = isTorrentStream ? tmdbIdFor(item) : undefined;
  const torrentProgressId = torrentTmdb ? item.type === 'Movie' ? `tmdb-movie-${torrentTmdb}`
    : `tmdb-ep-${torrentTmdb}-${activeEpisode?.seasonNumber || item.seasonNumber || 1}-${activeEpisode?.episodeNumber || item.episodeNumber || 1}` : undefined;
  const learningSessionId = useMemo(() => createClientId(), [torrentProgressId, activePlayableId, item.id]);
  const fallbackPlayback = usePlaybackFallback(activePlayableId || item.playableEpisodeId || (item.type !== 'Series' ? item.id : undefined), selectedVersionId, selectedAudioIndex, qualityMode, learningSessionId);
  const reportProgress = useProgress(torrentProgressId || activePlayableId || item.playableEpisodeId || (item.type !== 'Series' ? item.id : undefined), videoRef, isPlaying && !isLoadingStream,
    () => isCasting ? currentTimeRef.current : playbackOffsetSeconds + (videoRef.current?.currentTime || 0), { sessionId: learningSessionId, playbackSessionId: learningSessionId, recommendation: item.recommendation });
  useEffect(() => () => { nativeSeekController.current?.abort(); nativeSeekTarget.current = null; }, [learningSessionId]);
  const state = playbackState({ stopped, error: streamError, loading: isLoadingStream || isLoadingEpisode, buffering: isMidStreamBuffering, playing: isPlaying });

  const measuredPlayback = useRef({ key: '', played: false, failed: false });
  useEffect(() => {
    const key = torrentProgressId || activePlayableId || item.id;
    if (measuredPlayback.current.key !== key) measuredPlayback.current = { key, played: false, failed: false };
    if (streamError && !measuredPlayback.current.failed) {
      measuredPlayback.current.failed = true;
      trackRecommendation(item, 'failure', undefined, undefined, learningSessionId, torrentProgressId || activePlayableId || item.id);
    }
  }, [streamError, torrentProgressId, activePlayableId, item.id]);

  const isLibraryItem = Boolean(item.source === 'native' || String(item.id || '').startsWith('nat-'));

  // Series playlist episodes
  const [seriesEpisodes, setSeriesEpisodes] = useState<Episode[]>(
    item.seasons?.flatMap((s) => s.episodes || []) || []
  );

  // Load full media details (especially durationMinutes / runtime) for accurate timeline display
  useEffect(() => {
    const hasDuration =
      (item.durationMinutes && item.durationMinutes > 0) ||
      (item.totalDurationTicks && item.totalDurationTicks > 0) ||
      (activeEpisode?.durationMinutes && activeEpisode.durationMinutes > 0);

    if (!hasDuration && item.id && !item.id.startsWith('yt-')) {
      apiFetch(`/api/media/${item.id}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.item?.durationMinutes) {
            const durSec = data.item.durationMinutes * 60;
            setPlaybackDuration(durSec);
            setDuration(durSec);
          }
        })
        .catch(() => {});
    }
  }, [item.id, item.durationMinutes, item.totalDurationTicks, activeEpisode?.durationMinutes]);

  // For torrent streaming, probe the exact duration from the swarm before playback starts
  useEffect(() => {
    if (!isTorrentStream || !isTorrentStreamUrl(streamUrl)) return;
    const controller = new AbortController();
    apiFetch(`${streamUrl}${streamUrl.includes('?') ? '&' : '?'}probe=1`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.durationSeconds && data.durationSeconds > 0) {
          setPlaybackDuration(data.durationSeconds);
          setDuration(data.durationSeconds);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [isTorrentStream, streamUrl]);

  // If item is a series or episode, ensure series seasons/episodes are loaded for navigation & episode selector
  useEffect(() => {
    const isPlayableEp = (ep: Episode) => Boolean(ep.id && (ep as any).isAvailableForPlayback !== false);
    if (item.type === 'Series' || (item.type === 'Episode' && (item as any).seriesId)) {
      if (item.type === 'Series' && item.seasons && item.seasons.length > 0) {
        const allEps = item.seasons.flatMap((s) => s.episodes || []);
        setSeriesEpisodes(allEps.filter(isPlayableEp).sort((a, b) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber));
        if (!activeEpisode) {
          const found = activePlayableId
            ? allEps.find((ep) => ep.id === activePlayableId)
            : allEps.find(isPlayableEp);
          if (found) {
            setActiveEpisode(found);
            if (!activePlayableId) setActivePlayableId(found.id);
          }
        }
        return;
      }

      const seriesLookupId = item.type === 'Episode' ? (item as any).seriesId : item.id;
      if (!seriesLookupId) return;
      setIsLoadingEpisode(true);
      apiFetch(`/api/media/${seriesLookupId}`)
        .then((res) => res.json())
        .then((data) => {
          const media = data.item;
          if (!media) return;
          const targetPlayableId = activePlayableId || media.playableEpisodeId;
          if (targetPlayableId && !activePlayableId) {
            setActivePlayableId(targetPlayableId);
          }
          if (media.seasons) {
            const allEps = media.seasons.flatMap((s: any) => s.episodes || []);
            setSeriesEpisodes(allEps.filter(isPlayableEp).sort((a: Episode, b: Episode) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber));
            if (!activeEpisode) {
              const found = targetPlayableId
                ? allEps.find((ep: any) => ep.id === targetPlayableId)
                : allEps.find(isPlayableEp);
              if (found) {
                setActiveEpisode(found);
              }
            }
          }
        })
        .catch(console.error)
        .finally(() => setIsLoadingEpisode(false));
    }
  }, [item, activeEpisode, activePlayableId]);

  // Compute next episode in TV series
  const nextEpisode = useMemo(() => {
    if (!seriesEpisodes || seriesEpisodes.length === 0) return null;
    const currentId = activeEpisode?.id || activePlayableId;
    const currentIdx = seriesEpisodes.findIndex(
      (ep) => (currentId && ep.id === currentId) ||
              (activeEpisode && ep.seasonNumber === activeEpisode.seasonNumber && ep.episodeNumber === activeEpisode.episodeNumber)
    );
    if (currentIdx !== -1 && currentIdx + 1 < seriesEpisodes.length) {
      return seriesEpisodes[currentIdx + 1];
    }
    return null;
  }, [seriesEpisodes, activeEpisode, activePlayableId]);

  const currentTitle = useMemo(() => {
    return activeEpisode
      ? `${item.title}: S${activeEpisode.seasonNumber}E${activeEpisode.episodeNumber} - ${activeEpisode.name}`
      : item.title;
  }, [item.title, activeEpisode]);

  // Synchronize subtitle track change locally and on remote Chromecast receiver
  const changeSubtitleTrack = useCallback(
    (subId: string | null) => {
      setSelectedSubtitleId(subId);
      // If casting via Google Cast SDK, update active tracks on receiver
      if (isCasting && typeof window !== 'undefined' && (window as any).cast?.framework) {
        try {
          const session = (window as any).cast.framework.CastContext.getInstance().getCurrentSession();
          const media = session?.getMediaSession();
          if (media) {
            const trackPool = castSubtitlesRef.current.length > 0 ? castSubtitlesRef.current : subtitles;
            const activeTrackIds = activeCastSubtitleIds(trackPool, subId);
            selectCastSubtitles({ createRequest: ids => new (window as any).chrome.cast.media.EditTracksInfoRequest(ids), editTracks: (request, success, failure) => media.editTracksInfo(request, success, failure) }, activeTrackIds.length ? activeTrackIds[0] - 1 : -1);
          }
        } catch (e) {
          console.warn('Chromecast subtitle edit exception:', e);
        }
      }
    },
    [isCasting, setSelectedSubtitleId, subtitles]
  );

  const returnFromFailedCast = useCallback((start: { position: number; autoplay: boolean }) => {
    cancelCastLoad();
    setIsCastConnecting(false);
    setIsCasting(false);
    setCastError(true);
    (window as any).cast?.framework?.CastContext.getInstance().endCurrentSession(true);
    if (videoRef.current) {
      videoRef.current.currentTime = start.position;
      if (start.autoplay) void videoRef.current.play().catch(() => {});
    }
  }, [cancelCastLoad]);

  // Load media stream with metadata and subtitles onto connected Chromecast receiver
  const loadCastMedia = useCallback(async (compatible = false) => {
    const generation = ++castLoadGeneration.current;
    castCompatibilityRef.current = compatible;
    const previous = compatible ? castStartup.current : null;
    setCastError(false);
    const start = {
      position: previous?.position ?? (compatible || isCasting ? currentTimeRef.current : playbackOffsetSeconds + (videoRef.current?.currentTime ?? currentTimeRef.current)),
      autoplay: previous?.autoplay ?? (isCasting ? isPlaying : videoRef.current ? !videoRef.current.paused : true),
      attempt: generation,
      deadline: Date.now() + 30_000,
    };
    castStartup.current = start;
    const failed = () => {
      if (generation !== castLoadGeneration.current) return;
      if (!compatible) { void castLoadRef.current(true); return; }
      returnFromFailedCast(start);
    };
    try {
      if (typeof window === 'undefined' || !(window as any).cast?.framework) return;
      const castContext = (window as any).cast.framework.CastContext.getInstance();
      const session = castContext.getCurrentSession();
      if (!session) { cancelCastLoad(); return; }

      const deviceName = session.getCastDevice()?.friendlyName;
      if (deviceName) setCastDeviceName(deviceName);

      const localUrl = streamUrlRef.current || videoRef.current?.currentSrc || videoRef.current?.src;
      let rawUrl = localUrl;
      let negotiatedContentType = '';
      let negotiatedDuration = 0;
      const torrentTarget = isTorrentStream ? torrentStreamUrl(item, activeEpisode) : undefined;
      const torrentTmdbId = torrentTarget ? new URL(torrentTarget, window.location.origin).searchParams.get('tmdbId') : undefined;
      const targetId = torrentTmdbId ? `tmdb-${item.type === 'Movie' ? 'movie' : 'tv'}-${torrentTmdbId}`
        : activePlayableId || activeEpisode?.id || item.playableEpisodeId || item.id;
      if (targetId) {
        const params = new URLSearchParams({ itemId: targetId, receiver: 'cast', audioCodecs: 'aac,mp3', forceTranscode: String(compatible) });
        if (selectedVersionId) params.set('versionId', selectedVersionId);
        if (selectedAudioIndex !== undefined) params.set('audioIndex', String(selectedAudioIndex));
        params.set('playbackSessionId', `${learningSessionId}-cast`);

        if (activeEpisode) {
          if (activeEpisode.seasonNumber) params.set('season', String(activeEpisode.seasonNumber));
          if (activeEpisode.episodeNumber) params.set('episode', String(activeEpisode.episodeNumber));
          params.set('type', 'tv');
        } else if (item.type) {
          params.set('type', item.type === 'Movie' ? 'movie' : 'tv');
        }
        if (item.title) params.set('title', item.title);
        const capabilities = compatible || castReceiverId() === DEFAULT_RECEIVER_ID
          ? undefined : await requestCastCapabilities(session);
        if (generation !== castLoadGeneration.current) return;
        if (capabilities) {
          params.set('videoCapabilities', capabilities.video);
          if (capabilities.audioCodecs !== undefined) params.set('audioCodecs', capabilities.audioCodecs);
        }
        const response = await apiFetch(`/api/playback?${params}`);
        if (!response.ok) throw new Error('Cast stream negotiation failed');
        const result = await response.json();
        rawUrl = result.streamUrl;
        negotiatedContentType = result.contentType || '';
        negotiatedDuration = result.durationSeconds || 0;
      }
      if (generation !== castLoadGeneration.current) return;
      if (!rawUrl || castContext.getCurrentSession() !== session) { failed(); return; }

      const absoluteMediaUrl = new URL(rawUrl, window.location.href).href;
      lastCastedUrlRef.current = absoluteMediaUrl;
      lastCastedKeyRef.current = torrentProgressId || targetId;

      const isHls = absoluteMediaUrl.includes('.m3u8');
      const contentType = negotiatedContentType || (isHls ? 'application/x-mpegURL' : new URL(absoluteMediaUrl).pathname.endsWith('.webm') ? 'video/webm' : 'video/mp4');

      const mediaInfo = new (window as any).chrome.cast.media.MediaInfo(absoluteMediaUrl, contentType);
      mediaInfo.metadata = new (window as any).chrome.cast.media.GenericMediaMetadata();
      mediaInfo.metadata.title = currentTitle;
      mediaInfo.metadata.subtitle = activeEpisode ? item.title : (item.overview || '');

      const poster = activeEpisode?.thumbnailUrl || item.backdropUrl || item.posterUrl;
      if (poster) {
        mediaInfo.metadata.images = [{ url: new URL(poster, window.location.href).href }];
      }

      mediaInfo.streamType = (window as any).chrome.cast.media.StreamType.BUFFERED;
      const finalDuration = negotiatedDuration > 0
        ? negotiatedDuration
        : (item.durationMinutes ? item.durationMinutes * 60 : 0) || (activeEpisode?.totalDurationTicks ? activeEpisode.totalDurationTicks / 10000000 : 0);
      if (finalDuration > 0) {
        mediaInfo.duration = finalDuration;
      }

      mediaInfo.customData = { playbackKey: torrentProgressId || targetId, itemId: targetId, streamItemId: torrentProgressId || targetId, attempt: generation, playback: { durationSeconds: finalDuration > 0 ? finalDuration : undefined } };
      clearCastIdle(session);

      // Cast plays its own timeline; fetch unshifted tracks rather than reusing
      // captions retimed for a locally resumed HLS stream.
      const captionQuery = new URLSearchParams({ itemId: targetId });
      if (selectedVersionId) captionQuery.set('versionId', selectedVersionId);
      const captionResponse = await apiFetch(`/api/subtitles?${captionQuery}`);
      const castSubtitles: SubtitleTrack[] = captionResponse.ok ? (await captionResponse.json()).subtitles || [] : [];
      if (generation !== castLoadGeneration.current) return;
      castSubtitlesRef.current = castSubtitles;
      if (castSubtitles.length > 0 && (window as any).chrome?.cast?.media?.Track) {
        mediaInfo.tracks = castTextTracks(castSubtitles).map((sub) => {
          const track = new (window as any).chrome.cast.media.Track(
            sub.castTrackId,
            (window as any).chrome.cast.media.TrackType.TEXT
          );
          const normalizedSub = sub.src.startsWith('/api/native/') ? sub.src.replace(/^\/api\/native\//, '/api/v1/native/') : sub.src;
          track.trackContentId = new URL(normalizedSub, window.location.href).href;
          track.trackContentType = 'text/vtt';
          track.subtype = (window as any).chrome.cast.media.TextTrackType.SUBTITLES;
          track.name = sub.title;
          track.language = sub.language;
          return track;
        });
      }

      const request = new (window as any).chrome.cast.media.LoadRequest(mediaInfo);
      request.currentTime = start.position;
      request.autoplay = start.autoplay;
      request.activeTrackIds = activeCastSubtitleIds(castSubtitles, selectedSubtitleId);

      session.loadMedia(request).then(
        () => {
          if (generation !== castLoadGeneration.current) return;
          setIsCasting(true);
          setIsCastConnecting(false);
          if (videoRef.current && !videoRef.current.paused) {
            videoRef.current.pause();
          }
        },
        failed
      );
    } catch {
      failed();
    }
  }, [currentTitle, item, activeEpisode, subtitles, activePlayableId, isTorrentStream, torrentProgressId, selectedSubtitleId, selectedVersionId, selectedAudioIndex, learningSessionId, isCasting, isPlaying, playbackOffsetSeconds, cancelCastLoad, returnFromFailedCast]);
  castLoadRef.current = loadCastMedia;

  const inspectCastStartup = useCallback((media: unknown) => {
    const pending = castStartup.current;
    if (!pending) return false;
    const state = castStartupState(pending, media);
    if (state === 'ready') {
      castStartup.current = null;
      return false;
    }
    if (state === 'failed') {
      if (!castCompatibilityRef.current) void castLoadRef.current(true);
      else returnFromFailedCast(pending);
    }
    return true;
  }, [returnFromFailedCast]);

  // Disconnect from Chromecast session
  const handleDisconnectCast = useCallback(() => {
    cancelCastLoad();
    if (typeof window !== 'undefined' && (window as any).cast?.framework) {
      try {
        const castContext = (window as any).cast.framework.CastContext.getInstance();
        castContext.endCurrentSession(true);
      } catch (e) {}
    }
    const video = videoRef.current;
    if (video && (video as any).remote?.state === 'connected') {
      (video as any).remote.prompt().catch(() => {});
    }
    if (bridgeDeviceId) void controlCastBridge('stop').catch(() => {});
    setBridgeDeviceId('');
    setIsCasting(false);
    setIsCastConnecting(false);
    setCastDeviceName('');
    lastCastedUrlRef.current = '';
    lastCastedKeyRef.current = '';
    castSubtitlesRef.current = [];
    if (videoRef.current) {
      videoRef.current.currentTime = currentTimeRef.current || currentTime;
      if (isPlaying) {
        videoRef.current.play().catch(console.error);
      }
    }
  }, [cancelCastLoad, currentTime, isPlaying, bridgeDeviceId]);

  // Cast button click handler supporting both Google Cast SDK and RemotePlayback API
  const handleCastClick = useCallback(async (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();

    if (isCasting) {
      handleDisconnectCast();
      return;
    }

    setIsCastConnecting(true);

    try {
      const iosBrowser = /iPad|iPhone|iPod/.test(navigator.userAgent)
        || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      if (iosBrowser || !(window as any).cast?.framework || !window.isSecureContext) {
        // LAN Chromecast Bridge (iOS Safari / iOS PWA / non-Chrome browsers on home Wi-Fi)
        const bridgeDevices = await fetchCastBridgeDevices();
        if (bridgeDevices.length > 0 && streamUrl) {
          const target =
            bridgeDevices.length === 1
              ? bridgeDevices[0]
              : (() => {
                  const list = bridgeDevices.map((d, i) => `${i + 1}. ${d.name}`).join('\n');
                  const choice = window.prompt(`Cast to Chromecast:\n${list}\n\nEnter number:`, '1');
                  const idx = choice ? Number(choice) - 1 : -1;
                  return idx >= 0 && idx < bridgeDevices.length ? bridgeDevices[idx] : null;
                })();
          if (!target) {
            setIsCastConnecting(false);
            return;
          }
          const torrentTarget = isTorrentStream ? torrentStreamUrl(item, activeEpisode) : undefined;
          const tmdb = torrentTarget ? new URL(torrentTarget, window.location.origin).searchParams.get('tmdbId') : undefined;
          const targetId = tmdb ? `tmdb-${item.type === 'Movie' ? 'movie' : 'tv'}-${tmdb}`
            : activePlayableId || activeEpisode?.id || item.playableEpisodeId || item.id;
          const params = new URLSearchParams({ itemId: targetId, receiver: 'cast', audioCodecs: 'aac,mp3' });
          if (selectedVersionId) params.set('versionId', selectedVersionId);
          if (selectedAudioIndex !== undefined) params.set('audioIndex', String(selectedAudioIndex));
          if (activeEpisode?.seasonNumber) params.set('season', String(activeEpisode.seasonNumber));
          if (activeEpisode?.episodeNumber) params.set('episode', String(activeEpisode.episodeNumber));
          params.set('type', activeEpisode || item.type !== 'Movie' ? 'tv' : 'movie');
          params.set('title', item.title);
          const response = await apiFetch(`/api/playback?${params}`);
          if (!response.ok) throw new Error('Could not prepare a Chromecast-compatible stream');
          const playback = await response.json();
          if (!playback.streamUrl) throw new Error('No Chromecast stream available');
          const absUrl = new URL(playback.streamUrl, window.location.origin).href;
          const artUrl = item.posterUrl ? new URL(item.posterUrl, window.location.origin).href : undefined;
          const status = await loadCastBridgeMedia({
            deviceId: target.id,
            contentUrl: absUrl,
            contentType: playback.contentType || (absUrl.includes('.m3u8') ? 'application/x-mpegURL' : 'video/mp4'),
            title: currentTitle,
            artworkUrl: artUrl,
            currentTime: currentTimeRef.current || 0,
          });
          setIsCastConnecting(false);
          if (status?.connected) {
            videoRef.current?.pause();
            lastCastedKeyRef.current = torrentProgressId || targetId;
            setBridgeDeviceId(target.id);
            setIsPlaying(status.playerState !== 'PAUSED');
            setIsCasting(true);
            setCastDeviceName(target.name);
            return;
          }
        }
      }

      // 1. Guard against insecure HTTP contexts where Chrome explicitly blocks casting
      if (
        typeof window !== 'undefined' &&
        !window.isSecureContext &&
        window.location.protocol === 'http:' &&
        window.location.hostname !== 'localhost' &&
        window.location.hostname !== '127.0.0.1'
      ) {
        setIsCastConnecting(false);
        const httpsUrl = `https://${window.location.host}${window.location.pathname}${window.location.search}`;
        const confirmed = window.confirm(
          'Chromecast casting is disabled by Google Chrome on unencrypted HTTP.\n\nWould you like to switch to HTTPS on this server now?'
        );
        if (confirmed) {
          window.location.href = httpsUrl;
        }
        return;
      }

      // 2. Google Cast Framework (Chrome macOS, Windows, Linux, Android)
      if (typeof window !== 'undefined' && (window as any).cast?.framework) {
        try {
          const castContext = (window as any).cast.framework.CastContext.getInstance();
          try {
            castContext.setOptions({
              receiverApplicationId: castReceiverId(),
              autoJoinPolicy: (window as any).chrome?.cast?.AutoJoinPolicy?.ORIGIN_SCOPED,
            });
          } catch (initErr) {
            // Already initialized
          }
          await castContext.requestSession();
          return;
        } catch (err: any) {
          if (err?.errorCode === 'cancel' || err?.message?.includes('cancel')) {
            setIsCastConnecting(false);
            return;
          }
          console.warn('Google Cast requestSession fallback:', err);
        }
      }

      // 3. HTMLMediaElement Remote Playback API (Android Chrome / Samsung Internet)
      const video = videoRef.current;
      if (video && 'remote' in video && (video as any).remote?.prompt) {
        try {
          await (video as any).remote.prompt();
          return;
        } catch (err: any) {
          setIsCastConnecting(false);
          if (err?.name === 'AbortError' || err?.name === 'NotAllowedError') {
            return;
          }
          console.warn('RemotePlayback prompt fallback:', err);
        }
      }


      setIsCastConnecting(false);
      alert(
        'To cast to Chromecast or Google TV:\n• Open HomeStream using your server’s HTTPS address\n• Ensure your phone/Mac is on the same Wi-Fi as your Chromecast.\n• On iOS PWA, set CAST_BRIDGE_DEVICES in your backend .env.'
      );
    } catch (error) {
      setIsCastConnecting(false);
      alert(error instanceof Error ? error.message : 'Chromecast connection failed');
    }
  }, [isCasting, handleDisconnectCast, streamUrl, item, activeEpisode, activePlayableId, selectedVersionId, selectedAudioIndex, isTorrentStream, torrentProgressId, currentTitle]);

  useCastSession({videoRef, loadCastMedia: castLoadRef, cancelCastLoad, inspectCastStartup, syncCastVolume, setIsCastConnecting, setIsCasting, setIsCastAvailable, setCastDeviceName, lastCastedUrlRef, lastCastedKeyRef, isCasting, isScrubbing, setCurrentTime, castCompatibilityRef, castLoadRef, castFinishedItem, autoplayEpisodes, nextEpisodeHandler, setIsPlaying});

  useEffect(() => {
    if (!bridgeDeviceId) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const status = await fetchCastBridgeStatus();
        if (disposed || !status) return;
        if (!status.connected) {
          setBridgeDeviceId('');
          setIsCasting(false);
          setCastDeviceName('');
          return;
        }
        if (!isScrubbing && typeof status.currentTime === 'number') setCurrentTime(status.currentTime);
        if (status.playerState === 'PLAYING') setIsPlaying(true);
        if (status.playerState === 'PAUSED') setIsPlaying(false);
      } catch { /* Retry transient network failures. */ }
      finally { if (!disposed) timer = setTimeout(poll, 1000); }
    };
    void poll();
    return () => { disposed = true; clearTimeout(timer); };
  }, [bridgeDeviceId, isScrubbing]);

  const bridgeControl = (action: Parameters<typeof controlCastBridge>[0], value?: number | boolean) => {
    void controlCastBridge(action, value).then(status => {
      if (!status?.connected) return;
      if (typeof status.currentTime === 'number') setCurrentTime(status.currentTime);
      if (status.playerState === 'PLAYING') setIsPlaying(true);
      if (status.playerState === 'PAUSED') setIsPlaying(false);
      if (typeof status.volume === 'number') setVolume(status.volume);
      if (typeof status.muted === 'boolean') setIsMuted(status.muted);
    }).catch(error => alert(error instanceof Error ? error.message : 'Cast control failed'));
  };

  // Auto-reload on Chromecast ONLY when media/episode actually changes while casting
  useEffect(() => {
    if (isCasting && streamUrl && lastCastedKeyRef.current) {
      const torrentTarget = isTorrentStream ? torrentStreamUrl(item, activeEpisode) : undefined;
      const tmdb = torrentTarget ? new URL(torrentTarget, window.location.origin).searchParams.get('tmdbId') : undefined;
      const playbackTargetId = tmdb ? `tmdb-${item.type === 'Movie' ? 'movie' : 'tv'}-${tmdb}`
        : activePlayableId || activeEpisode?.id || item.playableEpisodeId || item.id;
      const currentItemKey = torrentProgressId || playbackTargetId;
      if (lastCastedKeyRef.current !== currentItemKey) {
        lastCastedKeyRef.current = currentItemKey;
        if (bridgeDeviceId) {
          const params = new URLSearchParams({ itemId: playbackTargetId, receiver: 'cast', audioCodecs: 'aac,mp3' });
          if (selectedVersionId) params.set('versionId', selectedVersionId);
          if (selectedAudioIndex !== undefined) params.set('audioIndex', String(selectedAudioIndex));
          if (activeEpisode?.seasonNumber) params.set('season', String(activeEpisode.seasonNumber));
          if (activeEpisode?.episodeNumber) params.set('episode', String(activeEpisode.episodeNumber));
          params.set('type', activeEpisode || item.type !== 'Movie' ? 'tv' : 'movie');
          params.set('title', item.title);
          void apiFetch(`/api/playback?${params}`).then(async (res) => {
            if (!res.ok) return;
            const playback = await res.json().catch(() => null);
            if (!playback?.streamUrl) return;
            const absUrl = new URL(playback.streamUrl, window.location.origin).href;
            const artUrl = item.posterUrl ? new URL(item.posterUrl, window.location.origin).href : undefined;
            await loadCastBridgeMedia({
              deviceId: bridgeDeviceId,
              contentUrl: absUrl,
              contentType: playback.contentType || (absUrl.includes('.m3u8') ? 'application/x-mpegURL' : 'video/mp4'),
              title: currentTitle,
              artworkUrl: artUrl,
              currentTime: 0,
            });
          }).catch(() => {});
        } else {
          void loadCastMedia();
        }
      }
    }
  }, [streamUrl, activeEpisode, activePlayableId, item, isCasting, isTorrentStream, torrentProgressId, bridgeDeviceId, selectedVersionId, selectedAudioIndex, currentTitle, loadCastMedia]);

  // Resolve known media duration in seconds
  const knownDurationSeconds =
    playbackDuration ||
    (activeEpisode?.totalDurationTicks ? activeEpisode.totalDurationTicks / 10000000 : undefined) ||
    (activeEpisode?.durationMinutes ? activeEpisode.durationMinutes * 60 : undefined) ||
    (item.totalDurationTicks ? item.totalDurationTicks / 10000000 : undefined) ||
    (item.durationMinutes ? item.durationMinutes * 60 : undefined) ||
    0;

  useEffect(() => {
    if (knownDurationSeconds > 0) {
      setDuration((prev) => {
        if (!prev || prev <= 10 || Math.abs(prev - knownDurationSeconds) > 60) {
          return knownDurationSeconds;
        }
        return prev;
      });
    }
  }, [knownDurationSeconds]);

  // Negotiate dynamic playback stream (DirectPlay / Transcoding)
  useEffect(() => {
    if (isTorrentStream) {
      const controller = new AbortController();
      const raw = torrentStreamUrl(item, activeEpisode) || activeEpisode?.videoStreamUrl || item.videoStreamUrl || item.downloadStreamUrl;
      setIsLoadingStream(true);
      setStreamError(false);
      void browserDecoderParameters(mime => videoRef.current?.canPlayType(mime) || '',
        navigator.mediaCapabilities?.decodingInfo.bind(navigator.mediaCapabilities)).then(capabilities => {
        if (controller.signal.aborted) return;
        if (!raw) { setStreamError(true); setIsLoadingStream(false); return; }
        const url = new URL(raw, window.location.origin);
        const resume = (activeEpisode?.playbackPositionTicks || item.playbackPositionTicks || 0) / 10000000;
        if (resume > 0) { url.searchParams.set('start', String(resume)); setCurrentTime(resume); }
        capabilities.forEach((value, key) => url.searchParams.set(key, value));
        if (qualityMode === '720p') { url.searchParams.set('maxWidth', '1280'); url.searchParams.set('maxHeight', '720'); }
        if (qualityMode === '1080p') { url.searchParams.set('maxWidth', '1920'); url.searchParams.set('maxHeight', '1080'); }
        setStreamDelivery({ url: url.pathname + url.search, type: 'video/mp4' });
        setStreamUrl(url.pathname + url.search);
      }).catch(() => { if (!controller.signal.aborted) { setStreamError(true); setIsLoadingStream(false); } });
      return () => controller.abort();
    }

    if (!activePlayableId && item.type === 'Series') {
      return;
    }

    if (!isLibraryItem) {
      setStreamUrl(activeEpisode?.videoStreamUrl || item.downloadStreamUrl || item.videoStreamUrl || '');
      setIsLoadingStream(false);
      return;
    }

    const targetId = activePlayableId || item.playableEpisodeId || (item.type !== 'Series' ? item.id : undefined);
    if (!targetId) return;

    setIsLoadingStream(true);
    setStreamError(false);
    setHasTriedFallbackTranscode(false);

    const controller = new AbortController();
    let isMounted = true;
    negotiatePlayback(targetId, mime => videoRef.current?.canPlayType(mime) || '', controller.signal, false, requestedVersionId, selectedAudioIndex, undefined, qualityMode, learningSessionId, versionResumeSec ?? (activeEpisode ? activeEpisode.playbackPositionTicks || 0 : item.playbackPositionTicks || 0) / 10000000)
      .then((data) => {
        if (!isMounted) return;
        if (data.streamUrl) {
          setStreamDelivery({ url: data.streamUrl, type: data.contentType || '', offset: (data.startTimeTicks || 0) / 10000000, resume: Math.max(0, (data.requestedStartSeconds || 0) - (data.startTimeTicks || 0) / 10000000) });
          setStreamUrl(data.streamUrl);
          setIsTranscoding(Boolean(data.isTranscoding));
          setPlaybackDiag({
            playMethod: data.playMethod || (data.isTranscoding ? 'Transcode' : 'DirectPlay'),
            resolution: data.resolution,
            sourceVideoCodec: data.sourceVideoCodec,
            sourceAudioCodec: data.sourceAudioCodec,
            transcodeReasons: data.transcodeReasons,
          });
          setSkipSegments(Array.isArray(data.skipSegments) ? data.skipSegments : []);
          setVersions(Array.isArray(data.versions) ? data.versions : []);
          if (!requestedVersionId && data.selectedVersionId) {
            setSelectedVersionId(data.selectedVersionId);
          }
          setAudioTracks(data.audioTracks || []);
          setTrickplayUrl(data.trickplayUrl);
          if (data.durationSeconds && data.durationSeconds > 0) {
            setPlaybackDuration(data.durationSeconds);
            setDuration(data.durationSeconds);
          }
        } else {
          setStreamError(true);
        }
      })
      .catch((err) => {
        console.error('Failed to negotiate playback stream:', err);
        if (!isMounted) return;
        setStreamError(true);
      })
      .finally(() => {
        if (isMounted) setIsLoadingStream(false);
      });

    return () => {
      isMounted = false; controller.abort();
    };
  }, [activePlayableId, item.id, item.type, item.playableEpisodeId, item.playbackPositionTicks, item.videoStreamUrl, item.downloadStreamUrl, isLibraryItem, isTorrentStream, activeEpisode?.id, activeEpisode?.playbackPositionTicks, activeEpisode?.videoStreamUrl, activeEpisode?.seasonNumber, activeEpisode?.episodeNumber, requestedVersionId, selectedAudioIndex, qualityMode, learningSessionId]);

  // Parse Trickplay WebVTT sprite sheet cues when trickplayUrl is available
  useEffect(() => {
    setTrickplayCues([]);
    if (!trickplayUrl) return;
    const controller = new AbortController();
    const apiPath = trickplayUrl.startsWith('/api/native/')
      ? trickplayUrl.replace('/api/', '/api/v1/')
      : trickplayUrl;
    fetch(apiPath, { credentials: 'same-origin', signal: controller.signal })
      .then((r) => (r.ok ? r.text() : ''))
      .then((text) => {
        if (controller.signal.aborted || !text) return;
        const parseTs = (ts: string) => {
          const parts = ts.trim().split(':').map(Number);
          if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
          if (parts.length === 2) return parts[0] * 60 + parts[1];
          return 0;
        };
        const lines = text.split(/\r?\n/);
        const parsed: Array<{ start: number; end: number; src: string; x: number; y: number; w: number; h: number }> = [];
        for (let i = 0; i < lines.length; i++) {
          const m = /^(\d{2}:\d{2}:\d{2}(?:\.\d+)?)\s*-->\s*(\d{2}:\d{2}:\d{2}(?:\.\d+)?)/.exec(lines[i]);
          if (!m) continue;
          const nextLine = (lines[i + 1] || '').trim();
          const xy = /#xywh=(\d+),(\d+),(\d+),(\d+)/.exec(nextLine);
          if (!xy) continue;
          const rawSrc = nextLine.split('#')[0];
          const src = rawSrc.startsWith('/api/native/') ? rawSrc.replace('/api/', '/api/v1/') : rawSrc;
          parsed.push({
            start: parseTs(m[1]),
            end: parseTs(m[2]),
            src,
            x: Number(xy[1]),
            y: Number(xy[2]),
            w: Number(xy[3]),
            h: Number(xy[4]),
          });
        }
        setTrickplayCues(parsed);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [trickplayUrl]);

  // SyncPlay polling when inside a room
  useEffect(() => {
    if (!syncRoomCode) return;
    const localItem = activePlayableId || item.id;
    const timer = setInterval(async () => {
      try {
        const res = await apiFetch(`/api/syncplay?code=${encodeURIComponent(syncRoomCode)}`);
        if (!res.ok) return;
        const d = await res.json();
        const room = d.room;
        if (!room) return;
        const roomItem = room.episodeId || room.itemId;
        if (roomItem && localItem && roomItem !== localItem) {
          setSyncRoomCode('');
          setSyncParticipants([]);
          return;
        }
        setSyncParticipants(Array.isArray(room.participants) ? room.participants : []);
        const video = videoRef.current;
        if (video && !isCastingRef.current && nativeSeekTarget.current === null && !isLoadingStreamRef.current) {
          const targetSec = (room.positionTicks || 0) / 10_000_000;
          const logicalPos = playbackOffsetRef.current + video.currentTime;
          if (Math.abs(logicalPos - targetSec) > 2.5) {
            if (isTorrentStream) seekTorrentHandler.current(targetSec);
            else void nativeSeekHandler.current(targetSec);
          }
          if (room.isPaused && !video.paused) {
            video.pause();
            setIsPlaying(false);
          } else if (!room.isPaused && video.paused) {
            void video.play().catch(() => {});
            setIsPlaying(true);
          }
        }
      } catch {}
    }, 2000);
    return () => clearInterval(timer);
  }, [syncRoomCode, activePlayableId, item.id, isTorrentStream]);

  const activeSkipSegment = useMemo(
    () => skipSegments.find((s) => currentTime >= s.startSeconds && currentTime < s.endSeconds - 1),
    [skipSegments, currentTime]
  );

  const activeHoverCue = useMemo(() => {
    if (hoverTime === null || trickplayCues.length === 0) return null;
    return trickplayCues.find((c) => hoverTime >= c.start && hoverTime < c.end) || null;
  }, [hoverTime, trickplayCues]);

  const handlePlaybackError = useCallback(() => {
    const targetId = activePlayableId || item.playableEpisodeId || (item.type !== 'Series' ? item.id : undefined);

    if (isLibraryItem && targetId && !hasTriedFallbackTranscode) {
      console.warn('Playback error encountered on direct stream. Attempting automatic transcoding fallback...');
      setHasTriedFallbackTranscode(true);
      setIsLoadingStream(true);

      void fallbackPlayback({
        position: currentTimeRef.current,
        ready: data => {
          setStreamDelivery({url:data.streamUrl,type:data.contentType || '',offset:(data.startTimeTicks || 0)/10000000,resume:Math.max(0,(data.requestedStartSeconds || 0)-(data.startTimeTicks || 0)/10000000)});
          setStreamUrl(data.streamUrl);setIsTranscoding(true);setStreamError(false);
          if(data.durationSeconds){setPlaybackDuration(data.durationSeconds);setDuration(data.durationSeconds);}
        },
        failed: () => {setStreamError(true);setIsPlaying(false);},
        finished: () => setIsLoadingStream(false),
      });
      return;
    }

    setStreamError(true);
    setIsPlaying(false);
    setIsLoadingStream(false);
  }, [activePlayableId, item, isLibraryItem, hasTriedFallbackTranscode, fallbackPlayback]);

  const handleRetryPlayback = () => {
    const targetId = activePlayableId || item.playableEpisodeId || (item.type !== 'Series' ? item.id : undefined);
    setStreamError(false);
    setIsLoadingStream(true);

    if (isLibraryItem && targetId) {
      setHasTriedFallbackTranscode(true);
      void fallbackPlayback({
        position: currentTimeRef.current,
        ready: data => {
          setStreamDelivery({url:data.streamUrl,type:data.contentType || '',offset:(data.startTimeTicks || 0)/10000000,resume:Math.max(0,(data.requestedStartSeconds || 0)-(data.startTimeTicks || 0)/10000000)});
          setStreamUrl(data.streamUrl);setIsTranscoding(true);setStreamError(false);
          if(data.durationSeconds){setPlaybackDuration(data.durationSeconds);setDuration(data.durationSeconds);}
        },
        failed: () => {setStreamError(true);setIsPlaying(false);},
        finished: () => setIsLoadingStream(false),
      });
    } else {
      if (videoRef.current) {
        videoRef.current.load();
        videoRef.current.play().catch(console.error);
      }
      setIsLoadingStream(false);
    }
  };

  // Auto-hide controls timer
  const hideTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const resetControlsTimer = useCallback(() => {
    setShowControls(true);
    if (hideTimeoutRef.current) clearTimeout(hideTimeoutRef.current);
    hideTimeoutRef.current = setTimeout(() => {
      if (isPlaying && !activeMenu && !isCasting) {
        setShowControls(false);
      }
    }, 3500);
  }, [isPlaying, activeMenu, isCasting]);

  useEffect(() => {
    resetControlsTimer();
    return () => {
      if (hideTimeoutRef.current) clearTimeout(hideTimeoutRef.current);
    };
  }, [resetControlsTimer]);

  useMediaDelivery({
    url: streamUrl, contentType: streamDelivery?.url === streamUrl ? streamDelivery.type : '', itemId: activePlayableId,
    sourceOffset: playbackOffsetSeconds,
    resumeSeconds: streamDelivery?.url === streamUrl && streamDelivery.resume !== undefined ? streamDelivery.resume : isTorrentStream ? 0 : versionResumeSec !== null
      ? versionResumeSec
      : (activeEpisode ? activeEpisode.playbackPositionTicks || 0 : item.playbackPositionTicks || 0) / 10000000,
    videoRef, hlsRef, revision: streamDelivery, setIsLoadingStream, setIsPlaying, setCurrentTime, onError: handlePlaybackError, disabled: isCasting,
  });

  // Video event handlers
  const updateBufferState = () => {
    if (!videoRef.current) return;
    const cur = videoRef.current.currentTime;
    const effectiveDuration = duration > 0 ? duration : (knownDurationSeconds > 0 ? knownDurationSeconds : (videoRef.current.duration || 0));
    if (effectiveDuration > 0 && videoRef.current.buffered.length > 0) {
      const b = videoRef.current.buffered;
      let buffEnd = 0;
      for (let i = 0; i < b.length; i++) {
        if (b.start(i) <= cur + 2 && cur <= b.end(i)) {
          buffEnd = b.end(i);
          break;
        }
      }
      if (buffEnd === 0 && b.length > 0) {
        buffEnd = b.end(b.length - 1);
      }
      setBuffered(Math.min(100, Math.max(0, ((playbackOffsetSeconds + buffEnd) / effectiveDuration) * 100)));
    }
  };

  const handleTimeUpdate = () => {
    if (isCasting) return;
    if (videoRef.current && !isScrubbing) {
      if (nativeSeekTarget.current !== null) return;
      const cur = playbackOffsetSeconds + videoRef.current.currentTime;
      setCurrentTime(previous => Math.floor(previous) === Math.floor(cur) ? previous : cur);

      // Always anchor duration to true whole movie length (knownDurationSeconds)
      setDuration((prev) => {
        if (knownDurationSeconds > 0) {
          return knownDurationSeconds;
        }
        return Math.max(prev, cur);
      });

      const ytTargetId = activeEpisode?.id || activePlayableId || item.id;
      if (ytTargetId?.startsWith('yt-') && Math.abs(cur - lastProgressTime.current) >= 5) {
        lastProgressTime.current = cur;
        const videoId = ytTargetId.replace(/^yt-(?:archive-)?/, '');
        apiFetch('/api/youtube/progress', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            videoId,
            title: activeEpisode?.name || item.title,
            channelName: item.genres?.[1] || 'YouTube',
            thumbnailUrl: activeEpisode?.thumbnailUrl || item.posterUrl,
            positionSeconds: cur,
            durationSeconds: duration > 0 ? duration : (knownDurationSeconds > 0 ? knownDurationSeconds : cur),
            streamUrl: activeEpisode?.videoStreamUrl || item.videoStreamUrl || item.downloadStreamUrl,
          }),
        }).catch(() => {});
      }

      updateBufferState();
    }
  };

  const handleProgress = () => {
    updateBufferState();
  };

  const handleScrubberMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetDur = displayDuration || 100;
    setHoverTime(pos * targetDur);
    setHoverPos(pos * 100);
  };

  const handleLoadedMetadata = () => {
    if (videoRef.current) {
      const videoDur = videoRef.current.duration;
      // Prefer knownDurationSeconds so transcode chunk duration never shrinks or skews the whole movie length
      if (knownDurationSeconds > 0) {
        setDuration(knownDurationSeconds);
      } else if (Number.isFinite(videoDur) && videoDur > 30) {
        setDuration(videoDur);
      }
    }
  };

  const displayDuration = knownDurationSeconds > 0
    ? knownDurationSeconds
    : duration > 0
      ? duration
      : (item.durationMinutes ? item.durationMinutes * 60 : 0);

  const playPercent = displayDuration > 0
    ? Math.min(100, Math.max(0, (currentTime / displayDuration) * 100))
    : 0;

  const togglePlay = () => {
    if (bridgeDeviceId) { bridgeControl(isPlaying ? 'pause' : 'play'); return; }
    if (isCasting && typeof window !== 'undefined' && (window as any).cast?.framework) {
      try {
        const session = (window as any).cast.framework.CastContext.getInstance().getCurrentSession();
        const media = session?.getMediaSession();
        if (media) {
          if (isPlaying) {
            media.pause(null, () => setIsPlaying(false), console.error);
          } else {
            media.play(null, () => setIsPlaying(true), console.error);
          }
          return;
        }
      } catch (err) {
        console.warn('Cast play/pause error:', err);
      }
    }
    if (!videoRef.current) return;
    if (isPlaying) {
      videoRef.current.pause();
      setIsPlaying(false);
      setShowControls(true);
    } else {
      videoRef.current.play();
      setIsPlaying(true);
      resetControlsTimer();
    }
  };

  const seekTorrentTo = (seconds: number) => {
    const next = seekTorrentStreamUrl(streamUrl, seconds);
    setStreamError(false);
    setIsLoadingStream(true);
    setCurrentTime(seconds);
    setIsTranscoding(seconds > 0);
    setStreamDelivery({ url: next, type: 'video/mp4' });
    setStreamUrl(next);
  };
  seekTorrentHandler.current = seekTorrentTo;

  const seekLocalTo = async (target: number) => {
    const video = videoRef.current;
    if (!video) return;
    nativeSeekController.current?.abort();
    const relative = target - playbackOffsetSeconds;
    const inRange = Array.from({ length: video.seekable.length }, (_, index) => index)
      .some(index => relative >= video.seekable.start(index) && relative <= video.seekable.end(index));
    if (!isTranscoding || inRange) { nativeSeekTarget.current = null; video.currentTime = Math.max(0, relative); setCurrentTime(target); return; }
    const targetId = activePlayableId || item.playableEpisodeId || item.id;
    const controller = new AbortController();
    nativeSeekController.current = controller;
    nativeSeekTarget.current = target;
    setCurrentTime(target); setIsLoadingStream(true);
    try {
      await new Promise(resolve => setTimeout(resolve, 200));
      if (controller.signal.aborted) return;
      const data = await negotiatePlayback(targetId, mime => video.canPlayType(mime), controller.signal, hasTriedFallbackTranscode,
        selectedVersionId, selectedAudioIndex, undefined, qualityMode, learningSessionId, target);
      if (controller.signal.aborted) return;
      const offset = (data.startTimeTicks || 0) / 10000000;
      setStreamDelivery({ url: data.streamUrl, type: data.contentType || '', offset, resume: Math.max(0, target - offset) });
      setStreamUrl(data.streamUrl); setIsTranscoding(data.isTranscoding); setStreamError(false);
    } catch {
      if (!controller.signal.aborted) { nativeSeekTarget.current = null; setIsLoadingStream(false); setStreamError(true); }
    }
  };

  nativeSeekHandler.current = seekLocalTo;

  const seek = (seconds: number) => {
    const targetDuration = duration > 0 ? duration : (knownDurationSeconds || videoRef.current?.duration || 100);
    const newTime = Math.max(0, Math.min(currentTime + seconds, targetDuration));
    if (bridgeDeviceId) { bridgeControl('seek', newTime); return; }
    if (isCasting && typeof window !== 'undefined' && (window as any).cast?.framework) {
      try {
        const session = (window as any).cast.framework.CastContext.getInstance().getCurrentSession();
        const media = session?.getMediaSession();
        if (media) {
          const seekReq = new (window as any).chrome.cast.media.SeekRequest();
          seekReq.currentTime = newTime;
          media.seek(seekReq, () => setCurrentTime(newTime), console.error);
          resetControlsTimer();
          return;
        }
      } catch (err) {
        console.warn('Cast seek error:', err);
      }
    }
    if (!videoRef.current) return;
    if (isTorrentStream) { seekTorrentTo(newTime); resetControlsTimer(); return; }
    void seekLocalTo(newTime);
    resetControlsTimer();
  };

  const handleScrubChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newTime = Number(e.target.value);
    setCurrentTime(newTime);
    setIsScrubbing(true);
    resetControlsTimer();
  };

  const mediaSessionDuration = duration > 0 ? duration : (knownDurationSeconds || videoRef.current?.duration || 0);
  const mediaSessionSubtitle = activeEpisode
    ? `S${activeEpisode.seasonNumber} E${activeEpisode.episodeNumber}${activeEpisode.name ? ` · ${activeEpisode.name}` : ''}`
    : (item.year ? String(item.year) : '');
  const mediaSessionArtwork = activeEpisode?.thumbnailUrl || item.backdropUrl || item.posterUrl;

  useMediaSession({
    active: !stopped,
    title: item.title,
    artist: mediaSessionSubtitle,
    album: activeEpisode ? item.title : '',
    artworkUrl: mediaSessionArtwork,
    isPlaying,
    currentTime,
    duration: mediaSessionDuration,
    onPlay: () => {
      if (!isPlaying) togglePlay();
    },
    onPause: () => {
      if (isPlaying) togglePlay();
    },
    onSeekTo: (time) => {
      seek(time - currentTime);
    },
    onSeekBackward: (offset) => {
      seek(-offset);
    },
    onSeekForward: (offset) => {
      seek(offset);
    },
    onNextTrack: (nextEpisode || onNextEpisode) ? () => nextEpisodeHandler.current() : undefined,
    onStop: onClose,
  });

  useSessionHeartbeat({
    active: !stopped,
    mediaId: activePlayableId || activeEpisode?.id || item.id,
    mediaType: 'video',
    title: item.title,
    subtitle: mediaSessionSubtitle,
    artworkUrl: mediaSessionArtwork,
    isPlaying,
    positionMs: currentTime * 1000,
    getPositionMs: () => (isCastingRef.current ? currentTimeRef.current : playbackOffsetRef.current + (videoRef.current?.currentTime || 0)) * 1000,
    durationMs: mediaSessionDuration * 1000,
    canSeek: mediaSessionDuration > 0,
    canSkipNext: Boolean(nextEpisode || onNextEpisode),
    canSkipPrev: false,
    onCommand: (cmd) => {
      switch (cmd.type) {
        case 'play':
          if (!isPlaying) togglePlay();
          break;
        case 'pause':
          if (isPlaying) togglePlay();
          break;
        case 'togglePlayPause':
          togglePlay();
          break;
        case 'stop':
          onClose();
          break;
        case 'seekTo':
          if (typeof cmd.positionMs === 'number') seek(cmd.positionMs / 1000 - currentTimeRef.current);
          break;
        case 'seekBy':
          if (typeof cmd.deltaMs === 'number') seek(cmd.deltaMs / 1000);
          break;
        case 'next':
          if (nextEpisode || onNextEpisode) nextEpisodeHandler.current();
          break;
        case 'muteToggle':
          if (videoRef.current) {
            const nextMuted = !videoRef.current.muted;
            videoRef.current.muted = nextMuted;
            setIsMuted(nextMuted);
          }
          break;
        case 'volumeUp':
          if (videoRef.current) {
            const nextVol = Math.min(1, videoRef.current.volume + 0.1);
            videoRef.current.volume = nextVol;
            setVolume(nextVol);
            if (nextVol > 0 && videoRef.current.muted) { videoRef.current.muted = false; setIsMuted(false); }
          }
          break;
        case 'volumeDown':
          if (videoRef.current) {
            const nextVol = Math.max(0, videoRef.current.volume - 0.1);
            videoRef.current.volume = nextVol;
            setVolume(nextVol);
            if (nextVol === 0) setIsMuted(true);
          }
          break;
      }
    },
  });

  const handleScrubEnd = () => {
    setIsScrubbing(false);
    if (bridgeDeviceId) { bridgeControl('seek', currentTime); return; }
    if (isCasting && typeof window !== 'undefined' && (window as any).cast?.framework) {
      try {
        const session = (window as any).cast.framework.CastContext.getInstance().getCurrentSession();
        const media = session?.getMediaSession();
        if (media) {
          const seekReq = new (window as any).chrome.cast.media.SeekRequest();
          seekReq.currentTime = currentTime;
          media.seek(seekReq, () => {}, console.error);
          resetControlsTimer();
          return;
        }
      } catch (err) {
        console.warn('Cast scrub seek error:', err);
      }
    }
    if (isTorrentStream) seekTorrentTo(currentTime);
    else void seekLocalTo(currentTime);
    resetControlsTimer();
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newVol = Number(e.target.value);
    if (bridgeDeviceId) { bridgeControl('volume', newVol); return; }
    if (isCasting && typeof window !== 'undefined' && (window as any).cast?.framework) {
      try {
        const castContext = (window as any).cast.framework.CastContext.getInstance();
        const session = castContext.getCurrentSession();
        if (session) { void session.setVolume(newVol).catch(() => {}); return; }
      } catch (e) {}
    }
    setVolume(newVol);
    setIsMuted(newVol === 0);
    if (videoRef.current) {
      videoRef.current.volume = newVol;
      videoRef.current.muted = newVol === 0;
    }
  };

  const toggleMute = () => {
    const nextMuted = !isMuted;
    if (bridgeDeviceId) { bridgeControl('mute', nextMuted); return; }
    if (isCasting && typeof window !== 'undefined' && (window as any).cast?.framework) {
      try {
        const castContext = (window as any).cast.framework.CastContext.getInstance();
        const session = castContext.getCurrentSession();
        if (session) { void session.setMute(nextMuted).catch(() => {}); return; }
      } catch (e) {}
    }
    setIsMuted(nextMuted);
    if (videoRef.current) {
      videoRef.current.muted = nextMuted;
    }
  };

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().then(() => setIsFullscreen(true)).catch(console.error);
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(console.error);
    }
  };

  const handleRestart = () => {
    if (bridgeDeviceId) { bridgeControl('seek', 0); bridgeControl('play'); return; }
    if (isCasting && typeof window !== 'undefined' && (window as any).cast?.framework) {
      try {
        const session = (window as any).cast.framework.CastContext.getInstance().getCurrentSession();
        const media = session?.getMediaSession();
        if (media) {
          const seekReq = new (window as any).chrome.cast.media.SeekRequest();
          seekReq.currentTime = 0;
          media.seek(seekReq, () => {
            setCurrentTime(0);
            setIsPlaying(true);
          }, console.error);
          resetControlsTimer();
          return;
        }
      } catch (err) {
        console.warn('Cast restart error:', err);
      }
    }
    if (isTorrentStream && !isCasting) { seekTorrentTo(0); resetControlsTimer(); return; }
    if (videoRef.current) {
      void seekLocalTo(0);
      videoRef.current.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    }
    setCurrentTime(0);
    reportProgress(false, 0);
    resetControlsTimer();
  };

  const handleSelectEpisode = (targetEp: Episode) => {
    reportProgress(true);
    setActiveEpisode(targetEp);
    setIsPlaying(true);
    setCurrentTime(0);
    setDuration(targetEp.totalDurationTicks ? targetEp.totalDurationTicks / 10000000 : 0);
    setPlaybackDuration(0);

    if (isTorrentStream) {
      const nextUrl = torrentStreamUrl(item, targetEp);
      if (nextUrl) {
        setStreamUrl('');
        setStreamDelivery(null);
        setIsLoadingStream(true);
        setActiveMenu(null);
        resetControlsTimer();
        return;
      }
    }

    setActivePlayableId(targetEp.id);
    setStreamUrl('');
    setStreamDelivery({ url: '', type: '' });
    setSkipSegments([]);
    setVersions([]);
    setRequestedVersionId(undefined);
    setSelectedVersionId(undefined);
    setAudioTracks([]);
    setSelectedAudioIndex(undefined);
    setVersionResumeSec(null);
    setTrickplayUrl(undefined);
    setTrickplayCues([]);
    setHasTriedFallbackTranscode(false);
    setIsLoadingStream(true);
    setActiveMenu(null);
    resetControlsTimer();
  };

  const handleNextEpisode = () => {
    if (onNextEpisode) {
      onNextEpisode();
      return;
    }
    if (nextEpisode) {
      handleSelectEpisode(nextEpisode);
    }
  };

  nextEpisodeHandler.current = handleNextEpisode;

  const handleClose = () => {
    setStopped(true);
    reportProgress(true);
    if (isCasting) {
      handleDisconnectCast();
    }
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    onClose();
  };

  // Keyboard navigation
  const keyActionsRef = useRef({ handleClose, togglePlay, seek, handleRestart, handleNextEpisode, toggleFullscreen, toggleMute, hasNext: Boolean(nextEpisode || onNextEpisode) });
  keyActionsRef.current = { handleClose, togglePlay, seek, handleRestart, handleNextEpisode, toggleFullscreen, toggleMute, hasNext: Boolean(nextEpisode || onNextEpisode) };
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const actions = keyActionsRef.current;
      if (e.key === 'Escape') { actions.handleClose(); return; }
      const target = e.target as HTMLElement | null;
      if (target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName || '')) return;
      if (e.key === ' ' || e.key === 'k') {
        e.preventDefault();
        actions.togglePlay();
      }
      if (e.key === 'ArrowLeft') actions.seek(-10);
      if (e.key === 'ArrowRight') actions.seek(10);
      if (e.key === '0' || e.key === 'Home') actions.handleRestart();
      if ((e.key === 'n' || e.key === 'N') && actions.hasNext) {
        actions.handleNextEpisode();
      }
      if (e.key === 'f') actions.toggleFullscreen();
      if (e.key === 'm') actions.toggleMute();
      if (e.key === 'c' || e.key === 'C') {
        setActiveMenu((prev) => (prev === 'subtitles' ? null : 'subtitles'));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    return () => { endOverlayAbortRef.current?.abort(); };
  }, [item.id, activePlayableId]);

  const formatTime = (secs: number) => {
    const hours = Math.floor(secs / 3600);
    const minutes = Math.floor((secs % 3600) / 60);
    const seconds = Math.floor(secs % 60);
    if (hours > 0) {
      return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    }
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  };

  return (
    <div
      ref={containerRef} data-playback-state={state}
      onMouseMove={resetControlsTimer}
      onClick={resetControlsTimer}
      className="fixed inset-0 z-50 bg-black flex items-center justify-center select-none overflow-hidden cursor-auto"
    >
      {/* Loading Indicator */}
      {!streamError && (isLoadingEpisode || isLoadingStream) && (
        <div className="absolute inset-0 bg-black flex flex-col items-center justify-center z-40 space-y-4 p-6 text-center">
          <div className="relative">
            <div className="w-14 h-14 border-4 border-red-600/30 border-t-red-600 rounded-full animate-spin" />
            {isTorrentStream && (
              <div className="absolute inset-0 flex items-center justify-center">
                <Download size={18} className="text-red-500 animate-pulse" />
              </div>
            )}
          </div>
          <div className="space-y-1.5 max-w-sm">
            <span className="text-sm font-bold text-white">
              {isTorrentStream
                ? 'Connecting to torrent swarm...'
                : isLoadingEpisode
                ? 'Loading series episode...'
                : isTranscoding
                ? 'Preparing hardware-accelerated stream...'
                : 'Loading media stream...'}
            </span>
            {isTorrentStream && (
              <p className="text-xs text-neutral-400">
                Playback begins automatically once enough data has arrived
              </p>
            )}
          </div>
        </div>
      )}

      {/* Stream Error Dialog */}
      {castError && (
        <button type="button" role="alert" onClick={() => setCastError(false)}
          className="absolute left-1/2 top-4 z-50 -translate-x-1/2 rounded bg-black/90 px-4 py-2 text-sm text-white">
          Chromecast could not start playback. Playback returned to this device.
        </button>
      )}
      {streamError && (
        <div className="absolute inset-0 bg-black/95 flex flex-col items-center justify-center p-6 text-center z-40 space-y-4">
          <div className="w-16 h-16 rounded-full bg-red-600/20 border border-red-500/40 flex items-center justify-center text-red-500">
            <AlertCircle size={32} />
          </div>
          <h3 className="text-xl font-bold text-white">Playback Error</h3>
          <p className="text-sm text-gray-400 max-w-md">
            Unable to stream this media. Verify your server is online and the media file is accessible.
          </p>
          <div className="flex items-center space-x-3 pt-2">
            <button
              onClick={handleRetryPlayback}
              className="bg-red-600 hover:bg-red-700 text-white font-bold px-5 py-2.5 rounded transition-all shadow-lg"
            >
              Retry Playback
            </button>
            <button
              onClick={handleClose}
              className="bg-neutral-800 hover:bg-neutral-700 text-gray-300 font-semibold px-4 py-2.5 rounded transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* HTML5 Stream Player & PC Static Backdrop Preview */}
      <div className="relative w-full h-full flex items-center justify-center" onClick={togglePlay}>
        <video
          ref={videoRef}
          crossOrigin="anonymous"
          onTimeUpdate={() => {
            if (isMidStreamBuffering) setIsMidStreamBuffering(false);
            handleTimeUpdate();
          }}
          onProgress={handleProgress}
          onWaiting={() => setIsMidStreamBuffering(true)}
          onStalled={() => setIsMidStreamBuffering(true)}
          onPlay={() => setIsPlaying(true)}
          onPause={() => { if (!isCasting) setIsPlaying(false); }}
          onPlaying={() => { if (!measuredPlayback.current.played) { measuredPlayback.current.played = true; trackRecommendation(item, 'play', undefined, undefined, learningSessionId, torrentProgressId || activePlayableId || item.id); } reportProgress(false); setIsPlaying(true); setIsLoadingStream(false); setIsMidStreamBuffering(false); }}
          onCanPlay={() => { nativeSeekTarget.current = null; setIsMidStreamBuffering(false); }}
          onLoadedMetadata={handleLoadedMetadata}
          onError={handlePlaybackError}
          onEnded={() => {
            reportProgress(true);
            if (nextEpisode || onNextEpisode) {
              if (autoplayEpisodes) handleNextEpisode();
              return;
            }
            setShowEndOverlay(true);
            setEndTrailerKey(null);
            endOverlayAbortRef.current?.abort();
            const controller = new AbortController();
            endOverlayAbortRef.current = controller;
            void (async () => {
              try {
                const isEpisodeOrSeries = item.type === 'Series' || item.type === 'Episode' || Boolean(item.seriesId);
                const recTargetId = item.type === 'Episode' && item.seriesId ? item.seriesId : item.id;
                const recParams = new URLSearchParams({ type: isEpisodeOrSeries ? 'tv' : 'movie' });
                if (item.tmdbId) recParams.set('tmdbId', String(item.tmdbId));
                const res = await apiFetch(`/api/media/${encodeURIComponent(recTargetId)}/recommendations?${recParams.toString()}`, { signal: controller.signal });
                if (!res.ok || controller.signal.aborted) return;
                const data = (await res.json()) as { recommendations?: MediaItem[]; items?: MediaItem[] };
                if (controller.signal.aborted) return;
                const recs = (data.recommendations || data.items || []).slice(0, 10);
                setEndRecommendations(recs);
                const lead = recs[0];
                if (lead) {
                  const params = new URLSearchParams({
                    title: lead.title,
                    type: lead.type === 'Series' ? 'tv' : 'movie',
                    itemId: lead.id,
                  });
                  if (lead.tmdbId) params.set('tmdbId', String(lead.tmdbId));
                  const tr = await apiFetch(`/api/trailer?${params.toString()}`, { signal: controller.signal });
                  if (tr.ok && !controller.signal.aborted) {
                    const trData = (await tr.json()) as { trailer?: { key?: string }; trailerKey?: string; key?: string };
                    setEndTrailerKey(trData.trailer?.key || trData.trailerKey || trData.key || null);
                  }
                }
              } catch {
                // Ignore recommendation fetch errors on end screen.
              }
            })();
          }}
          className={isCasting ? 'hidden' : 'w-full h-full object-contain cursor-pointer'}
          playsInline
        >
          {subtitles.filter((sub) => !sub.burnIn && sub.src).map((sub) => (
            <track
              key={sub.id}
              id={`sub-${sub.id}`}
              data-subtitle-id={sub.id}
              kind="subtitles"
              src={browserSubtitleSource(sub.src!)}
              srcLang={sub.language}
              label={sub.title}
              default={sub.isDefault}
            />
          ))}
        </video>

        {!isCasting && subtitleLoadError && (
          <p role="alert" className="absolute bottom-24 text-sm text-white bg-black/80 px-3 py-2 rounded">
            Subtitles could not load. Turn them off and on to retry.
          </p>
        )}

        {/* Raised Customizable Subtitle Overlay */}
        {!isCasting && activeCueLines.length > 0 && (
          <div
            className="absolute inset-x-0 z-20 pointer-events-none flex flex-col items-center px-6 text-center transition-all duration-200"
            style={{ bottom: `${subtitleStyle.bottomPct}%` }}
          >
            {activeCueLines.map((line, i) => (
              <span
                key={i}
                className={`inline-block max-w-3xl whitespace-pre-line font-medium leading-snug rounded px-3 py-1 my-0.5 ${
                  subtitleStyle.size === 'sm'
                    ? 'text-sm sm:text-base'
                    : subtitleStyle.size === 'lg'
                      ? 'text-xl sm:text-2xl'
                      : subtitleStyle.size === 'xl'
                        ? 'text-2xl sm:text-3xl'
                        : 'text-base sm:text-xl'
                }`}
                style={{
                  color: subtitleStyle.color,
                  backgroundColor:
                    subtitleStyle.bg === 'black'
                      ? 'rgba(0,0,0,0.92)'
                      : subtitleStyle.bg === 'pill'
                        ? 'rgba(0,0,0,0.72)'
                        : 'transparent',
                  textShadow: '0 2px 6px rgba(0,0,0,0.95)',
                }}
              >
                {line}
              </span>
            ))}
          </div>
        )}

        {/* Mid-Stream Buffering Overlay when waiting for data */}
        {isMidStreamBuffering && !isLoadingEpisode && !isLoadingStream && !isCasting && (
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-30">
            <div className="px-6 py-4 rounded-2xl bg-black/80 backdrop-blur-md border border-white/10 flex flex-col items-center space-y-2.5 shadow-2xl animate-in fade-in duration-200">
              <div className="w-10 h-10 border-4 border-red-600 border-t-transparent rounded-full animate-spin" />
              <div className="text-center">
                <p className="text-xs sm:text-sm font-semibold text-white/95">
                  {isTorrentStream ? 'Buffering torrent stream...' : 'Buffering stream...'}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Static Backdrop Preview when Casting on PC */}
        {isCasting && (
          <div className="hidden md:flex absolute inset-0 w-full h-full items-center justify-center overflow-hidden">
            <img
              src={activeEpisode?.thumbnailUrl || item.backdropUrl || item.posterUrl}
              alt={currentTitle}
              className="w-full h-full object-cover opacity-50 filter blur-sm scale-105 pointer-events-none"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black via-black/50 to-black/80 pointer-events-none" />
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 space-y-4 z-10 pointer-events-auto">
              <div className="w-20 h-20 rounded-full bg-red-600/20 border-2 border-red-500/60 flex items-center justify-center text-red-500 animate-pulse shadow-2xl">
                <Cast size={40} />
              </div>
              <div className="space-y-1">
                <h3 className="text-xl sm:text-2xl font-bold text-white drop-shadow">
                  Casting to {castDeviceName || 'Chromecast'}
                </h3>
                <p className="text-xs sm:text-sm text-neutral-400 max-w-md">
                  {currentTitle} is playing on your TV screen.
                </p>
              </div>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleDisconnectCast();
                }}
                className="px-4 py-1.5 rounded-full bg-neutral-800/90 hover:bg-neutral-700 text-neutral-200 text-xs font-semibold border border-neutral-700 transition-colors shadow"
              >
                Disconnect Cast
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Mobile Cast Remote UI (Samsung S26 / Mobile phones) */}
      {isCasting && (
        <div className="flex md:hidden absolute inset-0 flex-col justify-between p-4 pb-8 z-40 bg-neutral-950/95 overflow-y-auto pointer-events-auto">
          {/* Top Bar: Back button, Casting status badge, Disconnect */}
          <div className="flex items-center justify-between pt-2">
            <button
              onClick={handleClose}
              className="p-2 -ml-2 rounded-full hover:bg-white/10 text-white"
              title="Close"
            >
              <ArrowLeft size={24} />
            </button>

            <div className="flex items-center space-x-1.5 bg-red-950/80 border border-red-800/80 px-2.5 py-1 rounded-full text-xs text-red-300 font-medium shadow">
              <Cast size={13} className="text-red-400" />
              <span className="truncate max-w-[130px]">{castDeviceName || 'Chromecast'}</span>
            </div>

            <button
              onClick={handleDisconnectCast}
              className="text-xs text-neutral-300 hover:text-white px-2.5 py-1 rounded border border-neutral-700 bg-neutral-900 active:bg-neutral-800"
            >
              Disconnect
            </button>
          </div>

          {/* Center: Static Artwork Preview & Metadata */}
          <div className="flex flex-col items-center justify-center my-auto space-y-4 px-2 py-4">
            <div className="relative w-44 aspect-[2/3] sm:w-52 rounded-xl overflow-hidden shadow-2xl border border-neutral-800">
              <img
                src={activeEpisode?.thumbnailUrl || item.posterUrl || item.backdropUrl}
                alt={currentTitle}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex items-end p-3">
                <div className="flex items-center space-x-1 text-[11px] text-red-400 font-semibold">
                  <Cast size={12} />
                  <span>Playing on TV</span>
                </div>
              </div>
            </div>

            <div className="text-center space-y-1 max-w-xs">
              <h2 className="text-lg font-bold text-white line-clamp-1">{item.title}</h2>
              {activeEpisode && (
                <p className="text-xs text-neutral-400 font-medium line-clamp-1">
                  S{activeEpisode.seasonNumber}:E{activeEpisode.episodeNumber} • {activeEpisode.name}
                </p>
              )}
            </div>
          </div>

          {/* Bottom: Timeline Scrubber + Controls + Settings */}
          <div className="space-y-4">
            {/* Timeline Scrubber */}
            <div className="space-y-1.5">
              <div className="relative w-full flex items-center py-1">
                {/* Track background */}
                <div className="relative w-full h-1.5 bg-neutral-800 rounded-full overflow-hidden">
                  {/* Browser buffer in RAM */}
                  <div
                    className="absolute left-0 top-0 bottom-0 bg-white/40 transition-all duration-150"
                    style={{ width: `${buffered}%` }}
                  />
                  {/* Playback progress */}
                  <div
                    className="absolute left-0 top-0 bottom-0 bg-red-600 transition-none"
                    style={{ width: `${playPercent}%` }}
                  />
                </div>
                <input
                  type="range"
                  min={0}
                  max={displayDuration || 100}
                  step={0.5}
                  value={currentTime}
                  onChange={handleScrubChange}
                  onMouseUp={handleScrubEnd}
                  onTouchEnd={handleScrubEnd}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                />
              </div>
              <div className="flex justify-between text-xs font-mono text-neutral-400">
                <span>{formatTime(currentTime)}</span>

                <span>{formatTime(displayDuration)}</span>
              </div>
            </div>

            {seriesEpisodes.length > 0 && <label className="flex items-center justify-center gap-2 text-sm text-neutral-300">
              <input type="checkbox" checked={autoplayEpisodes} onChange={event => { setAutoplayEpisodes(event.target.checked); localStorage.setItem('homestream-autoplay', String(event.target.checked)); }} />
              Play next episode automatically
            </label>}
            {/* Primary Remote Touch Buttons */}
            <div className="flex items-center justify-center space-x-5 sm:space-x-7">
              <button
                onClick={handleRestart}
                className="p-2 text-neutral-400 hover:text-white active:scale-95 transition-all flex flex-col items-center"
                title="Restart from 0:00"
              >
                <RotateCcw size={20} />
                <span className="text-[10px] mt-0.5">Restart</span>
              </button>

              <button
                onClick={() => seek(-10)}
                className="p-2.5 rounded-full bg-neutral-900 border border-neutral-800 text-white hover:bg-neutral-800 active:scale-95 transition-all"
                title="Rewind 10s"
              >
                <RotateCcw size={22} />
              </button>

              <button
                onClick={togglePlay}
                className="w-16 h-16 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center active:scale-90 transition-all shadow-xl"
                title={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? <Pause size={28} /> : <Play size={28} className="fill-white ml-0.5" />}
              </button>

              <button
                onClick={() => seek(10)}
                className="p-2.5 rounded-full bg-neutral-900 border border-neutral-800 text-white hover:bg-neutral-800 active:scale-95 transition-all"
                title="Forward 10s"
              >
                <RotateCw size={22} />
              </button>

              {(item.type === 'Series' || onNextEpisode || nextEpisode) && (
                <button
                  onClick={handleNextEpisode}
                  disabled={!nextEpisode && !onNextEpisode}
                  className={`p-2 transition-all active:scale-95 flex flex-col items-center ${
                    nextEpisode || onNextEpisode ? 'text-neutral-400 hover:text-white' : 'text-neutral-600 opacity-40'
                  }`}
                  title="Next Episode"
                >
                  <SkipForward size={20} />
                  <span className="text-[10px] mt-0.5">Next</span>
                </button>
              )}
            </div>

            {/* Subtitles & Audio bar */}
            <div className="flex items-center justify-between pt-2 border-t border-neutral-800/80 px-1">
              <button
                onClick={() => {
                  setActiveMenu('subtitles');
                }}
                className={`flex items-center space-x-1.5 text-xs font-semibold px-3 py-1.5 rounded-full border transition-colors ${
                  selectedSubtitleId
                    ? 'bg-red-950/80 border-red-700 text-red-400'
                    : 'bg-neutral-900 border-neutral-800 text-neutral-300'
                }`}
              >
                <Subtitles size={14} />
                <span>
                  Subtitles:{' '}
                  {selectedSubtitleId ? (subtitles.find((s) => s.id === selectedSubtitleId) ? subtitleOptionLabel(subtitles.find((s) => s.id === selectedSubtitleId)!) : 'On') : 'Off'}
                </span>
              </button>

              <button
                onClick={toggleMute}
                className="p-2 rounded-full hover:bg-neutral-800 text-neutral-400 hover:text-white transition-colors"
                title={isMuted ? 'Unmute' : 'Mute'}
              >
                {isMuted || volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Web Player Overlay Controls (Desktop / Standard View) */}
      <div
        className={`${isCasting ? 'hidden md:flex' : 'flex'} absolute inset-0 pointer-events-none transition-opacity duration-300 flex-col justify-between ${
          showControls ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {/* Top Header Bar */}
        <div className="p-3 sm:p-6 md:p-8 bg-gradient-to-b from-black/90 via-black/50 to-transparent flex items-center justify-between pointer-events-auto">
          {/* Back button + Media Title + In-Progress Badge */}
          <div className="flex items-center space-x-2.5 sm:space-x-4 min-w-0 flex-1 mr-4">
            <button
              onClick={handleClose}
              className="p-1.5 sm:p-2 rounded-full hover:bg-white/20 text-white transition-colors shrink-0"
              title="Back (Esc)"
            >
              <ArrowLeft className="w-6 h-6 sm:w-7 sm:h-7" />
            </button>
            <div className="space-y-0.5 min-w-0 flex-1">
              <div className="flex items-center space-x-3">
                <h2 className="text-white font-bold text-base sm:text-lg md:text-xl drop-shadow truncate">
                  {item.title}
                </h2>
                {isTorrentStream && (
                  <div className="flex items-center space-x-1.5 px-2.5 py-0.5 bg-blue-600/30 border border-blue-500/40 rounded-full text-blue-300 text-xs backdrop-blur-md shrink-0 shadow">
                    <Download className="w-3 h-3" />
                    <span>Torrent stream</span>
                  </div>
                )}
              </div>
              {activeEpisode && (
                <p className="text-neutral-400 text-xs sm:text-sm font-medium truncate">
                  Season {activeEpisode.seasonNumber}, Episode {activeEpisode.episodeNumber}: {activeEpisode.name}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Center Floating Play/Pause for Mobile & Quick Touch (Hidden while casting) */}
        {!isCasting && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <button
              onClick={togglePlay}
              className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-black/60 hover:bg-black/80 border border-white/20 text-white flex items-center justify-center pointer-events-auto hover:scale-110 active:scale-90 transition-all shadow-2xl backdrop-blur-sm"
              title={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? (
                <Pause className="w-6 h-6 sm:w-7 sm:h-7 fill-white" />
              ) : (
                <Play className="w-6 h-6 sm:w-7 sm:h-7 fill-white ml-1" />
              )}
            </button>
          </div>
        )}

        {/* Bottom Controls Bar */}
        <div
          className="p-3 sm:p-6 md:p-8 pb-4 sm:pb-6 bg-gradient-to-t from-black/95 via-black/60 to-transparent pointer-events-auto space-y-2 sm:space-y-3"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Timeline Scrubber Container */}
          <div
            className="relative group/scrubber cursor-pointer w-full flex items-center py-2 select-none"
            onMouseMove={handleScrubberMouseMove}
            onMouseLeave={() => {
              setHoverTime(null);
              setHoverPos(null);
            }}
          >
            {/* Scrubber Track Bar */}
            <div className="relative w-full h-1 group-hover/scrubber:h-2 bg-neutral-800 rounded-full overflow-hidden transition-all duration-150">

              {/* Browser Buffered Bar (in memory) */}
              <div
                className="absolute left-0 top-0 bottom-0 bg-white/40 transition-all duration-150"
                style={{ width: `${buffered}%` }}
              />

              {/* Playback Progress Bar */}
              <div
                className="absolute left-0 top-0 bottom-0 bg-red-600 transition-none"
                style={{ width: `${playPercent}%` }}
              />
            </div>

            {/* Scrubber Thumb Handle */}
            <div
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 bg-red-600 rounded-full shadow-lg scale-0 group-hover/scrubber:scale-100 transition-transform pointer-events-none z-10"
              style={{ left: `${playPercent}%` }}
            />

            {/* Hover Timestamp, Trickplay Thumbnail & Buffer Preview Tooltip */}
            {hoverTime !== null && hoverPos !== null && (
              <div
                className="absolute bottom-full mb-2 -translate-x-1/2 flex flex-col items-center gap-1 pointer-events-none z-30"
                style={{ left: `${hoverPos}%` }}
              >
                {activeHoverCue && (
                  <div
                    className="rounded-md border border-neutral-600 shadow-2xl overflow-hidden bg-black"
                    style={{
                      width: `${Math.min(180, activeHoverCue.w)}px`,
                      height: `${Math.round((Math.min(180, activeHoverCue.w) * activeHoverCue.h) / activeHoverCue.w)}px`,
                    }}
                  >
                    <div
                      style={{
                        width: `${activeHoverCue.w}px`,
                        height: `${activeHoverCue.h}px`,
                        backgroundImage: `url(${activeHoverCue.src})`,
                        backgroundPosition: `-${activeHoverCue.x}px -${activeHoverCue.y}px`,
                        backgroundRepeat: 'no-repeat',
                        transform: `scale(${Math.min(180, activeHoverCue.w) / activeHoverCue.w})`,
                        transformOrigin: 'top left',
                      }}
                    />
                  </div>
                )}
                <div className="px-2.5 py-1 bg-black/90 backdrop-blur-md border border-neutral-700 rounded text-[11px] font-mono text-white shadow-xl whitespace-nowrap">
                  <span>{formatTime(hoverTime)}</span>

                </div>
              </div>
            )}

            {/* Transparent native range input over top for frictionless scrub & drag */}
            <input
              type="range"
              min={0}
              max={displayDuration || 100}
              step={0.1}
              value={currentTime}
              onChange={handleScrubChange}
              onMouseUp={handleScrubEnd}
              onTouchEnd={handleScrubEnd}
              onKeyUp={event => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) handleScrubEnd(); }}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-20"
              aria-label="Seek time"
            />
          </div>

          {/* Controls Row */}
          <div className="flex items-center justify-between text-white pt-0.5 sm:pt-1">
            {/* Left: Play/Pause, Rewind, Forward, Volume, Time */}
            <div className="flex items-center space-x-2 sm:space-x-4 md:space-x-6 min-w-0">
              <button
                onClick={togglePlay}
                className="hover:text-red-500 transition-colors p-1"
                title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
              >
                {isPlaying ? <Pause className="w-5 h-5 sm:w-6 sm:h-6" /> : <Play className="w-5 h-5 sm:w-6 sm:h-6 fill-white" />}
              </button>

              <button
                onClick={() => seek(-10)}
                className="hover:text-neutral-300 transition-colors p-1"
                title="Rewind 10 seconds"
              >
                <RotateCcw className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>

              <button
                onClick={() => seek(10)}
                className="hover:text-neutral-300 transition-colors p-1"
                title="Fast forward 10 seconds"
              >
                <RotateCw className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>

              {/* Volume control: mute toggle everywhere; range slider on desktop/tablet hover */}
              <div
                className="flex items-center space-x-1 sm:space-x-2 group/volume relative py-1"
                onMouseEnter={() => setIsVolumeHovered(true)}
                onMouseLeave={() => setIsVolumeHovered(false)}
              >
                <button onClick={toggleMute} className="hover:text-neutral-300 transition-colors p-1" title={isMuted ? 'Unmute' : 'Mute'}>
                  {isMuted || volume === 0 ? <VolumeX className="w-4 h-4 sm:w-5 sm:h-5" /> : <Volume2 className="w-4 h-4 sm:w-5 sm:h-5" />}
                </button>
                {(isVolumeHovered || isVolumeInteracting) && (
                  <div className="hidden sm:flex items-center w-20 transition-all duration-200">
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={isMuted ? 0 : volume}
                      onChange={handleVolumeChange}
                      onMouseDown={() => setIsVolumeInteracting(true)}
                      onMouseUp={() => setIsVolumeInteracting(false)}
                      onTouchStart={() => setIsVolumeInteracting(true)}
                      onTouchEnd={() => setIsVolumeInteracting(false)}
                      className="w-20 h-1 bg-neutral-600 rounded appearance-none cursor-pointer accent-white"
                    />
                  </div>
                )}
              </div>

              {/* Time Display */}
              <div className="text-[11px] sm:text-xs md:text-sm font-mono text-neutral-300 whitespace-nowrap">
                <span>{formatTime(currentTime)}</span>
                <span className="mx-1 text-neutral-500">/</span>
                <span>{formatTime(displayDuration)}</span>
              </div>
            </div>

            {/* Center: Title on Tablet/Desktop */}
            <div className="hidden xl:block text-sm font-semibold text-neutral-300 truncate max-w-sm px-4">
              {currentTitle}
            </div>

            {/* Right: SyncPlay, Audio, Subtitles, Settings, Next Episode (Series), Fullscreen */}
            <div className="flex items-center space-x-2 sm:space-x-3 md:space-x-4 relative shrink-0">
              {/* SyncPlay Button */}
              <button
                onClick={() => setActiveMenu((prev) => (prev === 'syncplay' ? null : 'syncplay'))}
                className={`transition-colors p-1.5 rounded-lg hover:bg-white/10 flex items-center gap-1 ${
                  syncRoomCode ? 'text-emerald-400' : 'text-neutral-300 hover:text-white'
                }`}
                title="SyncPlay (Watch Together)"
                aria-label="SyncPlay"
              >
                <Users className="w-4 h-4 sm:w-5 sm:h-5" />
                {syncRoomCode && <span className="text-[11px] font-mono">{syncRoomCode}</span>}
              </button>

              {/* Audio Button & Compact Popover */}
              <div className="relative">
                <button
                  onClick={() => setActiveMenu((prev) => (prev === 'audio' ? null : 'audio'))}
                  className={`transition-colors p-1.5 rounded-lg hover:bg-white/10 ${
                    selectedAudioIndex !== undefined ? 'text-red-500' : 'text-neutral-300 hover:text-white'
                  }`}
                  title="Audio"
                  aria-label="Audio"
                >
                  <AudioLines className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>

                {activeMenu === 'audio' && (
                  <div
                    className="absolute bottom-full right-0 mb-2.5 z-50 w-56 sm:w-64 max-h-[45vh] flex flex-col bg-[#141414]/90 backdrop-blur-md border border-white/15 rounded-lg shadow-xl overflow-hidden"
                    onClick={(e) => e.stopPropagation()}
                    role="dialog"
                    aria-label="Audio tracks"
                  >
                    <div className="flex items-center justify-between px-3 py-2 border-b border-white/10">
                      <div className="flex items-center gap-1.5">
                        <AudioLines className="w-3.5 h-3.5 text-[#E50914]" />
                        <span className="text-xs font-semibold text-white">Audio</span>
                      </div>
                      <button
                        onClick={() => setActiveMenu(null)}
                        className="p-0.5 text-neutral-400 hover:text-white rounded hover:bg-white/10"
                        aria-label="Close"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="overflow-y-auto p-1.5 space-y-0.5">
                      <button
                        onClick={() => {
                          setVersionResumeSec(currentTimeRef.current);
                          setHasTriedFallbackTranscode(false);
                          setSelectedAudioIndex(undefined);
                          setActiveMenu(null);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded text-xs flex items-center justify-between transition-colors ${
                          selectedAudioIndex === undefined
                            ? 'bg-[#E50914]/20 text-white font-semibold border border-[#E50914]/50'
                            : 'text-neutral-300 hover:bg-white/10 border border-transparent'
                        }`}
                      >
                        <span>Auto audio</span>
                        {selectedAudioIndex === undefined && <Check size={14} className="text-[#E50914]" />}
                      </button>

                      {audioTracks.map((track) => (
                        <button
                          key={track.index}
                          onClick={() => {
                            setVersionResumeSec(currentTimeRef.current);
                            setHasTriedFallbackTranscode(false);
                            setSelectedAudioIndex(track.index);
                            setActiveMenu(null);
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded text-xs flex items-center justify-between transition-colors ${
                            selectedAudioIndex === track.index
                              ? 'bg-[#E50914]/20 text-white font-semibold border border-[#E50914]/50'
                              : 'text-neutral-300 hover:bg-white/10 border border-transparent'
                          }`}
                        >
                          <span className="truncate pr-2">{track.title}</span>
                          {selectedAudioIndex === track.index && <Check size={14} className="text-[#E50914]" />}
                        </button>
                      ))}

                      {audioTracks.length === 0 && (
                        <div className="text-[11px] text-neutral-500 py-2 text-center italic">
                          Using default audio track
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Subtitles Button & Compact Popover */}
              <div className="relative">
                <button
                  onClick={() => setActiveMenu((prev) => (prev === 'subtitles' ? null : 'subtitles'))}
                  className={`transition-colors p-1.5 rounded-lg hover:bg-white/10 ${
                    selectedSubtitleId ? 'text-red-500' : 'text-neutral-300 hover:text-white'
                  }`}
                  title="Subtitles (C)"
                  aria-label="Subtitles"
                >
                  <Subtitles className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>

                {activeMenu === 'subtitles' && (
                  <div
                    className="absolute bottom-full right-0 mb-2.5 z-50 w-56 sm:w-64 max-h-[45vh] flex flex-col bg-[#141414]/90 backdrop-blur-md border border-white/15 rounded-lg shadow-xl overflow-hidden"
                    onClick={(e) => e.stopPropagation()}
                    role="dialog"
                    aria-label="Subtitles"
                  >
                    <div className="flex items-center justify-between px-3 py-2 border-b border-white/10">
                      <div className="flex items-center gap-1.5">
                        <Subtitles className="w-3.5 h-3.5 text-[#E50914]" />
                        <span className="text-xs font-semibold text-white">Subtitles</span>
                      </div>
                      <button
                        onClick={() => setActiveMenu(null)}
                        className="p-0.5 text-neutral-400 hover:text-white rounded hover:bg-white/10"
                        aria-label="Close"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="overflow-y-auto p-1.5 space-y-2">
                      <div className="space-y-0.5">
                        <button
                          onClick={() => {
                            changeSubtitleTrack(null);
                            setActiveMenu(null);
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded text-xs flex items-center justify-between transition-colors ${
                            selectedSubtitleId === null
                              ? 'bg-[#E50914]/20 text-white font-semibold border border-[#E50914]/50'
                              : 'text-neutral-300 hover:bg-white/10 border border-transparent'
                          }`}
                        >
                          <span>Off</span>
                          {selectedSubtitleId === null && <Check size={14} className="text-[#E50914]" />}
                        </button>

                        {subtitles.map((sub) => (
                          <button
                            key={sub.id}
                            onClick={() => {
                              changeSubtitleTrack(sub.id);
                              setActiveMenu(null);
                            }}
                            className={`w-full text-left px-2.5 py-1.5 rounded text-xs flex items-center justify-between transition-colors ${
                              selectedSubtitleId === sub.id
                                ? 'bg-[#E50914]/20 text-white font-semibold border border-[#E50914]/50'
                                : 'text-neutral-300 hover:bg-white/10 border border-transparent'
                            }`}
                          >
                            <span className="truncate pr-2">{subtitleOptionLabel(sub)}</span>
                            {selectedSubtitleId === sub.id && <Check size={14} className="text-[#E50914]" />}
                          </button>
                        ))}

                        {subtitles.length === 0 && !isLoadingSubtitles && (
                          <div className="text-[11px] text-neutral-500 py-2 text-center italic">
                            No subtitle tracks available
                          </div>
                        )}

                        {isLoadingSubtitles && (
                          <div className="py-2 flex items-center justify-center space-x-1.5 text-neutral-400 text-[11px]">
                            <div className="w-3 h-3 border-2 border-red-500 border-t-transparent rounded-full animate-spin" />
                            <span>Loading subtitles...</span>
                          </div>
                        )}
                      </div>

                      {/* Subtitle Appearance Editor */}
                      <div className="border-t border-white/10 pt-2 px-0.5 space-y-1.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                          Appearance
                        </div>
                        <div className="grid grid-cols-4 gap-1">
                          {(['sm', 'md', 'lg', 'xl'] as const).map((sz) => (
                            <button
                              key={sz}
                              onClick={() => updateSubtitleStyle({ size: sz })}
                              className={`py-1 rounded text-[11px] font-semibold uppercase border transition ${
                                subtitleStyle.size === sz
                                  ? 'bg-[#E50914]/20 text-white border-[#E50914]/50'
                                  : 'bg-white/5 text-neutral-300 hover:bg-white/10 border-transparent'
                              }`}
                            >
                              {sz}
                            </button>
                          ))}
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          {[
                            { label: 'White', value: '#ffffff' },
                            { label: 'Yellow', value: '#fde047' },
                            { label: 'Cyan', value: '#67e8f9' },
                          ].map((c) => (
                            <button
                              key={c.value}
                              onClick={() => updateSubtitleStyle({ color: c.value })}
                              className={`py-1 rounded text-[11px] font-semibold border transition ${
                                subtitleStyle.color === c.value
                                  ? 'bg-[#E50914]/20 text-white border-[#E50914]/50'
                                  : 'bg-white/5 text-neutral-300 hover:bg-white/10 border-transparent'
                              }`}
                            >
                              {c.label}
                            </button>
                          ))}
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          {[
                            { label: 'Pill', value: 'pill' as const },
                            { label: 'Black', value: 'black' as const },
                            { label: 'Shadow', value: 'shadow' as const },
                          ].map((b) => (
                            <button
                              key={b.value}
                              onClick={() => updateSubtitleStyle({ bg: b.value })}
                              className={`py-1 rounded text-[11px] font-semibold border transition ${
                                subtitleStyle.bg === b.value
                                  ? 'bg-[#E50914]/20 text-white border-[#E50914]/50'
                                  : 'bg-white/5 text-neutral-300 hover:bg-white/10 border-transparent'
                              }`}
                            >
                              {b.label}
                            </button>
                          ))}
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          {[
                            { label: 'Low', value: 6 },
                            { label: 'Raised', value: 12 },
                            { label: 'High', value: 18 },
                          ].map((pos) => (
                            <button
                              key={pos.value}
                              onClick={() => updateSubtitleStyle({ bottomPct: pos.value })}
                              className={`py-1 rounded text-[11px] font-semibold border transition ${
                                subtitleStyle.bottomPct === pos.value
                                  ? 'bg-[#E50914]/20 text-white border-[#E50914]/50'
                                  : 'bg-white/5 text-neutral-300 hover:bg-white/10 border-transparent'
                              }`}
                            >
                              {pos.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Settings Button & Compact Popover */}
              <div className="relative">
                <button
                  onClick={() => setActiveMenu((prev) => (prev === 'settings' ? null : 'settings'))}
                  className={`transition-colors p-1.5 rounded-lg hover:bg-white/10 relative ${
                    activeMenu === 'settings' || isCasting
                      ? 'text-white'
                      : 'text-neutral-300 hover:text-white'
                  }`}
                  title="Settings"
                  aria-label="Settings"
                >
                  <Settings className="w-4 h-4 sm:w-5 sm:h-5" />
                  {(isCasting || isCastConnecting) && (
                    <span
                      className={`absolute top-0.5 right-0.5 w-2 h-2 rounded-full ${
                        isCasting
                          ? 'bg-red-500'
                          : 'bg-amber-400 animate-pulse'
                      }`}
                    />
                  )}
                </button>
                {activeMenu === 'settings' && (
                  <div
                    className="absolute bottom-full right-0 mb-2.5 z-50 w-64 sm:w-72 max-h-[45vh] flex flex-col bg-[#141414]/90 backdrop-blur-md border border-white/15 rounded-lg shadow-xl overflow-hidden"
                    onClick={(e) => e.stopPropagation()}
                    role="dialog"
                    aria-label="Player settings"
                  >
                    <div className="flex items-center justify-between px-3 py-2 border-b border-white/10">
                      <div className="flex items-center gap-2">
                        <Settings className="w-3.5 h-3.5 text-[#E50914]" />
                        <span className="text-xs font-semibold text-white">Settings</span>
                      </div>
                      <button
                        onClick={() => setActiveMenu(null)}
                        className="p-1 text-neutral-400 hover:text-white rounded-lg hover:bg-white/10"
                        aria-label="Close settings"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="overflow-y-auto p-2.5 space-y-2.5">

                      {/* Quality */}
                      <div className="space-y-2">
                        <div className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                          Quality
                        </div>
                        <div className="grid grid-cols-4 gap-1.5">
                          {(['auto', 'original', '1080p', '720p'] as QualityMode[]).map((mode) => (
                            <button
                              key={mode}
                              onClick={() => {
                                const cur = currentTimeRef.current;
                                if (Number.isFinite(cur) && cur >= 0) setVersionResumeSec(cur);
                                setHasTriedFallbackTranscode(false);
                                setQualityMode(mode);
                              }}
                              className={`px-2.5 py-2 rounded-lg text-xs font-semibold capitalize transition-colors border ${
                                qualityMode === mode
                                  ? 'bg-red-600/20 text-red-400 border-red-600/40'
                                  : 'bg-neutral-800/70 text-neutral-300 hover:bg-neutral-800 border-transparent'
                              }`}
                            >
                              {mode === 'auto' ? 'Auto' : mode === 'original' ? 'Original' : mode}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Video Version */}
                      {versions.length > 1 && (
                        <div className="space-y-2">
                          <div className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                            Video Version
                          </div>
                          <div className="space-y-1.5">
                            {versions.map((v) => {
                              const isSelected = (selectedVersionId || versions[0]?.id || '') === v.id;
                              return (
                                <button
                                  key={v.id}
                                  onClick={() => {
                                    const cur = currentTimeRef.current;
                                    if (Number.isFinite(cur) && cur >= 0) setVersionResumeSec(cur);
                                    setHasTriedFallbackTranscode(false);
                                    setSelectedAudioIndex(undefined);
                                    setRequestedVersionId(v.id);
                                    setSelectedVersionId(v.id);
                                  }}
                                  className={`w-full text-left px-3.5 py-2.5 rounded-lg text-sm flex items-center justify-between transition-colors border ${
                                    isSelected
                                      ? 'bg-red-600/20 text-red-400 font-semibold border-red-600/40'
                                      : 'text-neutral-300 hover:bg-neutral-800 border-transparent'
                                  }`}
                                >
                                  <span className="truncate pr-2">{v.label}</span>
                                  {isSelected && <Check size={16} />}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Other Controls: Cast, Restart */}
                      <div className="space-y-1.5 pt-1 border-t border-neutral-800">
                        <button
                          onClick={() => {
                            handleCastClick();
                            setActiveMenu(null);
                          }}
                          className="w-full px-3.5 py-2.5 rounded-lg text-sm text-neutral-200 hover:bg-neutral-800 flex items-center justify-between transition-colors"
                        >
                          <span className="flex items-center gap-2.5">
                            <Cast
                              size={16}
                              className={
                                isCasting
                                  ? 'text-red-500'
                                  : isCastConnecting
                                  ? 'text-amber-400 animate-pulse'
                                  : 'text-neutral-400'
                              }
                            />
                            <span>
                              {isCasting
                                ? `Casting to ${castDeviceName || 'Chromecast'}`
                                : isCastConnecting
                                ? 'Connecting to Chromecast...'
                                : 'Cast to Chromecast'}
                            </span>
                          </span>
                          <span className="text-xs text-neutral-500">
                            {isCasting ? 'Disconnect' : isCastAvailable ? 'Ready' : ''}
                          </span>
                        </button>

                            <button
                              onClick={() => {
                                handleRestart();
                                setActiveMenu(null);
                              }}
                              className="w-full px-3.5 py-2.5 rounded-lg text-sm text-neutral-200 hover:bg-neutral-800 flex items-center justify-between transition-colors"
                            >
                              <span className="flex items-center gap-2.5">
                                <RotateCcw size={16} className="text-neutral-400" />
                                <span>Restart {activeEpisode ? 'Episode' : 'Movie'}</span>
                              </span>
                              <span className="text-xs text-neutral-500">0:00</span>
                            </button>
                          </div>

                          {/* Playback Info */}
                          {playbackDiag && (
                            <div className="pt-2 border-t border-neutral-800 text-[11px] text-neutral-400 space-y-0.5">
                              <div className="font-semibold text-neutral-300">Playback Info</div>
                              <div>
                                {[
                                  playbackDiag.playMethod,
                                  playbackDiag.resolution,
                                  playbackDiag.sourceVideoCodec,
                                  playbackDiag.sourceAudioCodec,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                              {playbackDiag.transcodeReasons && (
                                <div className="text-neutral-500">Reason: {playbackDiag.transcodeReasons}</div>
                              )}
                            </div>
                          )}
                    </div>
                  </div>
                )}
              </div>

              {/* Episodes / Mix Playlist listing button */}
              {seriesEpisodes.length > 0 && (
                <button
                  onClick={() => setActiveMenu((prev) => (prev === 'episodes' ? null : 'episodes'))}
                  className={`transition-colors p-1.5 rounded-lg hover:bg-white/10 ${
                    activeMenu === 'episodes' ? 'text-white bg-white/15' : 'text-neutral-300 hover:text-white'
                  }`}
                  title={item.id?.startsWith('yt-') ? 'Mix Playlist' : 'Episodes'}
                  aria-label={item.id?.startsWith('yt-') ? 'Mix Playlist' : 'Episodes'}
                >
                  <ListVideo className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
              )}

              {/* Skip Forward / Next Episode on TV shows */}
              {(item.type === 'Series' || onNextEpisode || nextEpisode) && (
                <button
                  onClick={handleNextEpisode}
                  disabled={!nextEpisode && !onNextEpisode}
                  className={`flex items-center space-x-1 sm:space-x-1.5 transition-colors text-xs sm:text-sm font-semibold p-1.5 rounded-lg hover:bg-white/10 ${
                    nextEpisode || onNextEpisode
                      ? 'hover:text-white text-neutral-300 cursor-pointer'
                      : 'text-neutral-600 cursor-not-allowed opacity-50'
                  }`}
                  title={nextEpisode ? `Next Episode: ${nextEpisode.name || `S${nextEpisode.seasonNumber}E${nextEpisode.episodeNumber}`}` : 'Next Episode (N)'}
                  aria-label="Next Episode"
                >
                  <SkipForward className="w-4 h-4 sm:w-5 sm:h-5" />
                  <span className="hidden lg:inline">Next</span>
                </button>
              )}

              <button
                onClick={toggleFullscreen}
                className="hover:text-neutral-300 transition-colors p-1.5 rounded-lg hover:bg-white/10"
                title="Fullscreen (F)"
                aria-label="Fullscreen"
              >
                {isFullscreen ? <Minimize className="w-4 h-4 sm:w-5 sm:h-5" /> : <Maximize className="w-4 h-4 sm:w-5 sm:h-5" />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {activeMenu === 'episodes' && seriesEpisodes.length > 0 && (
        <div
          className="fixed inset-x-0 bottom-0 sm:inset-auto sm:bottom-24 sm:right-6 z-40 w-full sm:w-96 max-h-[75vh] flex flex-col bg-[#141414]/95 backdrop-blur-xl border-t sm:border border-white/15 rounded-t-2xl sm:rounded-xl shadow-2xl overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
            <div className="flex items-center gap-2">
              <ListVideo className="w-4 h-4 text-[#E50914]" />
              <span className="text-sm font-bold text-white">
                {item.id?.startsWith('yt-') ? 'Mix Playlist' : 'Episodes'}
              </span>
              <span className="text-xs text-neutral-400">({seriesEpisodes.length})</span>
            </div>
            <button
              onClick={() => setActiveMenu(null)}
              className="p-1 text-neutral-400 hover:text-white rounded-lg hover:bg-white/10"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="overflow-y-auto p-2 space-y-1">
            {seriesEpisodes.map((ep, idx) => {
              const isCurrent = ep.id === activePlayableId || ep.id === activeEpisode?.id;
              const isYouTube = item.id?.startsWith('yt-');
              const thumb = (ep as any).stillUrl || (ep as any).thumbnailUrl || (ep as any).posterUrl || (ep as any).backdropUrl || item.backdropUrl || item.posterUrl;
              return (
                <button
                  key={ep.id}
                  onClick={() => handleSelectEpisode(ep)}
                  className={`w-full text-left flex items-center gap-3 p-2 rounded-lg transition ${
                    isCurrent ? 'bg-[#E50914]/20 border border-[#E50914]/50' : 'hover:bg-white/10 border border-transparent'
                  }`}
                >
                  <div className="relative w-24 aspect-video rounded overflow-hidden bg-neutral-800 shrink-0">
                    {thumb && (
                      <img src={thumb} alt={ep.name} className="w-full h-full object-cover" />
                    )}
                    <div className="absolute inset-0 bg-black/25 flex items-center justify-center">
                      <Play className={`w-4 h-4 ${isCurrent ? 'text-[#E50914]' : 'text-white/80'} fill-current`} />
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className={`text-xs font-bold ${isCurrent ? 'text-[#E50914]' : 'text-neutral-400'}`}>
                      {isYouTube ? `#${idx + 1}` : `S${ep.seasonNumber} E${ep.episodeNumber}`}
                    </p>
                    <p className={`text-sm font-semibold truncate ${isCurrent ? 'text-white' : 'text-neutral-200'}`}>
                      {ep.name}
                    </p>
                    {ep.overview && (
                      <p className="text-xs text-neutral-400 truncate mt-0.5">{ep.overview}</p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Universal Subtitles Selection Sheet / Modal (Responsive: Mobile Bottom Sheet + Desktop Centered) */}
      {activeSkipSegment && (
        <button
          onClick={() => {
            const targetSec = activeSkipSegment.endSeconds;
            if (!isCasting && videoRef.current && isTerminalCreditSkip(activeSkipSegment,duration)) {
              videoRef.current.pause();
              reportProgress(true,Math.round(duration * 10000000));
              setCurrentTime(duration);
              videoRef.current.dispatchEvent(new Event('ended'));
              return;
            }
            if (bridgeDeviceId) {
              bridgeControl('seek', targetSec);
              setCurrentTime(targetSec);
              return;
            }
            const castMedia = (window as any).cast?.framework?.CastContext?.getInstance?.()?.getCurrentSession?.()?.getMediaSession?.();
            if (isCasting && castMedia && (window as any).chrome?.cast?.media?.SeekRequest) {
              const req = new (window as any).chrome.cast.media.SeekRequest();
              req.currentTime = targetSec;
              castMedia.seek(req, () => {}, () => {});
            } else if (isTorrentStream) {
              seekTorrentTo(targetSec);
            } else if (videoRef.current) {
              void seekLocalTo(targetSec);
            }
            setCurrentTime(targetSec);
          }}
          className="absolute bottom-24 right-6 z-40 bg-white/95 hover:bg-white text-black font-bold text-xs sm:text-sm px-4 py-2 rounded-lg shadow-2xl transition"
        >
          {activeSkipSegment.type === 'credits'
            ? 'Skip Credits →'
            : activeSkipSegment.type === 'recap'
              ? 'Skip Recap →'
              : 'Skip Intro →'}
        </button>
      )}

      {activeMenu === 'syncplay' && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveMenu(null)}
        >
          <div
            className="w-full sm:max-w-md bg-neutral-900 border border-neutral-800 rounded-t-2xl sm:rounded-xl p-5 space-y-4 max-h-[80vh] overflow-y-auto animate-fade-in shadow-2xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="SyncPlay"
          >
            <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
              <div className="flex items-center space-x-2 text-white font-bold text-base">
                <Users size={18} className="text-emerald-400" />
                <span>SyncPlay (Watch Together)</span>
              </div>
              <button
                onClick={() => setActiveMenu(null)}
                className="p-1.5 rounded-full hover:bg-neutral-800 text-neutral-400 hover:text-white transition-colors"
                aria-label="Close SyncPlay"
              >
                <X size={18} />
              </button>
            </div>

            {syncRoomCode ? (
              <div className="space-y-3 text-xs">
                <div className="bg-black/60 border border-neutral-700 rounded-lg p-3 flex items-center justify-between">
                  <span className="text-neutral-400">Room Code</span>
                  <span className="font-mono font-bold text-emerald-400 text-sm">{syncRoomCode}</span>
                </div>
                <div className="text-neutral-400">
                  Participants ({syncParticipants.length}): {syncParticipants.map((p) => p.name).join(', ')}
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() =>
                      void apiFetch('/api/syncplay', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          action: 'sync',
                          code: syncRoomCode,
                          itemId: activePlayableId || item.id,
                          isPaused: !isPlaying,
                          positionTicks: Math.round(currentTime * 10_000_000),
                        }),
                      })
                    }
                    className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold py-2 rounded-lg"
                  >
                    Push Sync
                  </button>
                  <button
                    onClick={() => {
                      void apiFetch('/api/syncplay', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ action: 'leave', code: syncRoomCode }),
                      });
                      setSyncRoomCode('');
                      setSyncParticipants([]);
                    }}
                    className="px-4 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 py-2 rounded-lg"
                  >
                    Leave
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <button
                  onClick={async () => {
                    const res = await apiFetch('/api/syncplay', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        action: 'create',
                        itemId: activePlayableId || item.id,
                        title: currentTitle,
                        isPaused: !isPlaying,
                        positionTicks: Math.round(currentTime * 10_000_000),
                      }),
                    });
                    const d = await res.json().catch(() => ({}));
                    if (d.room?.code) {
                      setSyncRoomCode(d.room.code);
                      setSyncParticipants(d.room.participants || []);
                    }
                  }}
                  className="w-full bg-red-600 hover:bg-red-700 text-white font-semibold py-2.5 rounded-lg"
                >
                  Create SyncPlay Room
                </button>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={syncJoinCode}
                    onChange={(e) => setSyncJoinCode(e.target.value.toUpperCase())}
                    placeholder="Enter room code"
                    className="flex-1 bg-neutral-950 border border-neutral-700 rounded-lg px-3 py-2 font-mono text-white"
                  />
                  <button
                    onClick={async () => {
                      if (!syncJoinCode.trim()) return;
                      const res = await apiFetch('/api/syncplay', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          action: 'join',
                          code: syncJoinCode.trim(),
                          itemId: activePlayableId || item.id,
                        }),
                      });
                      const d = await res.json().catch(() => ({}));
                      if (res.ok && d.room?.code) {
                        setSyncRoomCode(d.room.code);
                        setSyncParticipants(d.room.participants || []);
                        setSyncJoinCode('');
                      } else if (d?.error) {
                        alert(d.error);
                      }
                    }}
                    className="bg-neutral-800 hover:bg-neutral-700 text-white font-semibold px-4 py-2 rounded-lg"
                  >
                    Join
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}


      {showEndOverlay && (
        <div className="fixed inset-0 z-50 bg-black flex flex-col justify-between p-6 md:p-10 overflow-y-auto">
          {endTrailerKey && (
            <>
              <video
                key={endTrailerKey}
                src={`/api/v1/youtube/stream-video?videoId=${encodeURIComponent(endTrailerKey)}`}
                autoPlay
                muted
                loop
                playsInline
                className="fixed inset-0 w-full h-full object-cover pointer-events-none"
              />
              <div className="fixed inset-0 bg-gradient-to-t from-black/95 via-black/35 to-black/75 pointer-events-none" />
            </>
          )}

          <div className="relative z-10 flex items-center justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-widest text-neutral-400">Up Next</p>
              <h2 className="text-xl md:text-2xl font-bold text-white">
                {endRecommendations[0]?.title || `More Like ${(item.type === 'Episode' && item.seriesName) || item.title}`}
              </h2>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowEndOverlay(false);
                  handleRestart();
                }}
                className="px-4 py-2 rounded-lg bg-neutral-800/80 hover:bg-neutral-700 text-white text-sm font-semibold transition backdrop-blur-sm"
              >
                Replay
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowEndOverlay(false);
                  onClose();
                }}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-sm font-semibold transition"
              >
                Close
              </button>
            </div>
          </div>

          {endRecommendations.length > 0 && (
            <div className="relative z-10 space-y-2.5 mt-auto">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-400">More Like This</h3>
              <div className="flex gap-3 overflow-x-auto pb-2 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
                {endRecommendations.map((rec) => (
                  <a
                    key={rec.id}
                    href={`/${rec.type === 'Series' ? 'tvshows' : 'movies'}/play/${encodeURIComponent(rec.id)}`}
                    className="group relative flex-shrink-0 w-36 sm:w-44 aspect-square rounded-lg overflow-hidden bg-neutral-900 border border-neutral-800 hover:border-white transition"
                  >
                    {(rec.backdropUrl || rec.posterUrl) && (
                      <img
                        src={rec.backdropUrl || rec.posterUrl}
                        alt={rec.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent flex flex-col justify-end p-2.5">
                      <p className="text-xs font-bold text-white truncate">{rec.title}</p>
                      <p className="text-[11px] text-neutral-300">
                        {rec.year ? `${rec.year} • ` : ''}Play now
                      </p>
                    </div>
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
