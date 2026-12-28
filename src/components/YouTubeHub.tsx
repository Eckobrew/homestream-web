'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { apiFetch } from '@/api/client';
import {
  Play,
  Download,
  Search,
  Check,
  RefreshCw,
  Trash2,
  Plus,
  Sliders,
  Radio,
  HardDrive,
  AlertCircle,
  Loader2,
  ArrowLeft,
  X,
  PlaySquare,
  Sparkles,
  UserCheck,
  LogIn,
  Key,
  Film,
  History,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { MediaItem } from '@/types';
import { useProfile } from '@/context/ProfileContext';

export interface YouTubeSearchResult {
  id: string;
  title: string;
  channelId: string;
  channelTitle: string;
  channelAvatarUrl?: string;
  durationSeconds: number;
  durationFormatted: string;
  thumbnailUrl: string;
  uploadDate?: string;
  viewCount?: string;
  description?: string;
  isShort: boolean;
  isDownloaded?: boolean;
}

export interface YouTubeSubscription {
  id: string;
  title: string;
  handle?: string;
  avatarUrl?: string;
  bannerUrl?: string;
  description?: string;
  subscribedAt: string;
  autoDownload: boolean;
  minDurationSeconds: number;
  maxDurationSeconds?: number;
  includeKeywords?: string[];
  excludeKeywords?: string[];
  ignoreShorts: boolean;
  lastCheckedAt?: string;
  lastVideoId?: string;
}

export interface YouTubeDownloadItem {
  videoId: string;
  channelId?: string;
  channelTitle?: string;
  title: string;
  durationSeconds?: number;
  thumbnailUrl?: string;
  uploadDate?: string;
  status: 'queued' | 'downloading' | 'completed' | 'failed' | 'ignored';
  progressPercent: number;
  speedBytes: number;
  etaSeconds?: number;
  filePath?: string;
  errorMessage?: string;
  createdAt: string;
  completedAt?: string;
}

export interface YouTubeArchiveItem {
  id: string;
  title: string;
  channelName: string;
  filePath: string;
  fileSize: number;
  thumbnailUrl?: string;
  modifiedAt: string;
  streamUrl: string;
  aiOneLiner?: string;
  aiSummary?: string[];
}

export interface YouTubeContinueItem {
  videoId: string;
  title: string;
  channelName?: string;
  thumbnailUrl: string;
  positionSeconds: number;
  durationSeconds: number;
  progressPercent: number;
  streamUrl: string;
  updatedAt: string;
}

interface YouTubeHubProps {
  onPlay: (item: MediaItem) => void;
  onBackToHome: () => void;
  activeTab?: 'home' | 'search' | 'subscriptions' | 'queue' | 'archive';
  onTabChange?: (tab: 'home' | 'search' | 'subscriptions' | 'queue' | 'archive') => void;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

function formatDurationSeconds(sec?: number): string {
  if (!sec || sec <= 0) return '0:00';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const YouTubeHub: React.FC<YouTubeHubProps> = ({ onPlay, onBackToHome, activeTab, onTabChange }) => {
  const { activeProfile } = useProfile();
  const profileId = activeProfile?.id || 'default';
  const [currentView, setCurrentView] = useState<'home' | 'search' | 'subscriptions' | 'queue' | 'archive'>(activeTab || 'home');

  useEffect(() => {
    if (activeTab && activeTab !== currentView) {
      setCurrentView(activeTab);
    }
  }, [activeTab]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sec = new URLSearchParams(window.location.search).get('section');
    if (sec && ['home', 'search', 'subscriptions', 'queue', 'archive'].includes(sec)) {
      setCurrentView(sec as 'home' | 'search' | 'subscriptions' | 'queue' | 'archive');
    }
  }, []);

  useEffect(() => {
    onTabChange?.(currentView);
    if (typeof window !== 'undefined' && window.location.pathname === '/youtube') {
      const url = new URL(window.location.href);
      if (url.searchParams.get('section') !== currentView) {
        url.searchParams.set('section', currentView);
        window.history.replaceState(null, '', url.toString());
      }
    }
  }, [currentView, onTabChange]);

  // Home / Discovery State
  const [heroVideo, setHeroVideo] = useState<YouTubeSearchResult | null>(null);
  const [showHeroPreview, setShowHeroPreview] = useState(false);
  const [isHeroMuted, setIsHeroMuted] = useState(true);
  const [hoveredVideoId, setHoveredVideoId] = useState<string | null>(null);
  const heroPreviewVideoRef = useRef<HTMLVideoElement>(null);
  const hoverPreviewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [sections, setSections] = useState<Array<{ id: string; title: string; items: YouTubeSearchResult[] }>>([]);
  const [continueWatching, setContinueWatching] = useState<YouTubeContinueItem[]>([]);
  const [isLoadingHome, setIsLoadingHome] = useState(false);

  useEffect(() => {
    setShowHeroPreview(false);
    if (!heroVideo?.id) return;
    const timer = setTimeout(() => {
      if (!document.hidden) setShowHeroPreview(true);
    }, 1500);
    return () => clearTimeout(timer);
  }, [heroVideo?.id]);

  const scheduleCardPreview = (videoId: string) => {
    if (hoverPreviewTimerRef.current) clearTimeout(hoverPreviewTimerRef.current);
    hoverPreviewTimerRef.current = setTimeout(() => setHoveredVideoId(videoId), 650);
  };

  const clearCardPreview = () => {
    if (hoverPreviewTimerRef.current) clearTimeout(hoverPreviewTimerRef.current);
    hoverPreviewTimerRef.current = null;
    setHoveredVideoId(null);
  };

  useEffect(() => {
    return () => {
      if (hoverPreviewTimerRef.current) clearTimeout(hoverPreviewTimerRef.current);
    };
  }, []);

  // Search State
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<YouTubeSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchFilter, setSearchFilter] = useState<'all' | 'podcasts' | 'longform'>('all');

  // Subscriptions State
  const [subscriptions, setSubscriptions] = useState<YouTubeSubscription[]>([]);
  const [isAddSubModalOpen, setIsAddSubModalOpen] = useState(false);
  const [newSubChannelInput, setNewSubChannelInput] = useState('');
  const [newSubMinDuration, setNewSubMinDuration] = useState(30);
  const newSubExcludeKeywords = 'shorts,clip,teaser,trailer,highlight';
  const newSubIncludeKeywords = '';
  const [newSubAutoDownload, setNewSubAutoDownload] = useState(true);
  const newSubIgnoreShorts = true;
  const [isSubmittingSub, setIsSubmittingSub] = useState(false);
  const [subModalError, setSubModalError] = useState<string | null>(null);
  const [checkingChannelId, setCheckingChannelId] = useState<string | null>(null);
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [editSubMinDuration, setEditSubMinDuration] = useState(30);
  const [editSubAutoDownload, setEditSubAutoDownload] = useState(true);

  // Queue State
  const [downloadQueue, setDownloadQueue] = useState<YouTubeDownloadItem[]>([]);

  // Archive State
  const [archiveItems, setArchiveItems] = useState<YouTubeArchiveItem[]>([]);
  const [summarizingId, setSummarizingId] = useState<string | null>(null);

  // YouTube Account Auth State
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authStatus, setAuthStatus] = useState<{ connected: boolean; accountName?: string }>({ connected: false });
  const [cookiesInput, setCookiesInput] = useState('');
  const [accountNameInput, setAccountNameInput] = useState('');
  const [isSavingAuth, setIsSavingAuth] = useState(false);

  // Toast / feedback message
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = null;
      setToastMessage(null);
    }, 4000);
  }, []);
  useEffect(() => () => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
  }, []);

  const homeAbortRef = useRef<AbortController | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => {
    homeAbortRef.current?.abort();
    searchAbortRef.current?.abort();
  }, []);

  // Fetch Auth Status
  const loadAuthStatus = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await apiFetch(`/api/youtube/auth?profileId=${encodeURIComponent(profileId)}`, { signal });
      if (res.ok && !signal?.aborted) {
        const data = await res.json().catch(() => null);
        if (data && !signal?.aborted) setAuthStatus(data);
      }
    } catch {}
  }, [profileId]);

  // Fetch Continue Watching
  const loadContinueWatching = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await apiFetch(`/api/youtube/continue-watching?profileId=${encodeURIComponent(profileId)}`, { signal });
      if (res.ok && !signal?.aborted) {
        const data = await res.json().catch(() => null);
        if (data && !signal?.aborted) setContinueWatching(data.items || []);
      }
    } catch {}
  }, [profileId]);

  // Fetch Recommendations & Media Sections
  const loadHomeRecommendations = useCallback(async (signal?: AbortSignal) => {
    setIsLoadingHome(true);
    try {
      const res = await apiFetch(`/api/youtube/recommendations?profileId=${encodeURIComponent(profileId)}`, { signal });
      if (res.ok && !signal?.aborted) {
        const data = await res.json().catch(() => null);
        if (data && !signal?.aborted) {
          setHeroVideo(data.hero || null);
          setSections(data.sections || []);
        }
      }
    } catch (err) {
      if (!signal?.aborted) console.error('Failed fetching YouTube recommendations:', err);
    } finally {
      if (!signal?.aborted) setIsLoadingHome(false);
    }
  }, [profileId]);

  // Fetch Subscriptions
  const loadSubscriptions = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await apiFetch('/api/youtube/subscriptions', { signal });
      if (res.ok && !signal?.aborted) {
        const data = await res.json().catch(() => null);
        if (data && !signal?.aborted) setSubscriptions(data.subscriptions || []);
      }
    } catch (err) {
      if (!signal?.aborted) console.error('Failed fetching subscriptions:', err);
    }
  }, []);

  // Fetch Download Queue
  const loadQueue = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await apiFetch('/api/youtube/queue', { signal });
      if (res.ok && !signal?.aborted) {
        const data = await res.json().catch(() => null);
        if (data && !signal?.aborted) setDownloadQueue(data.queue || []);
      }
    } catch {}
  }, []);

  // Fetch Archive
  const loadArchive = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await apiFetch('/api/youtube/archive', { signal });
      if (res.ok && !signal?.aborted) {
        const data = await res.json().catch(() => null);
        if (data && !signal?.aborted) setArchiveItems(data.items || []);
      }
    } catch {}
  }, []);

  // Initial load
  useEffect(() => {
    homeAbortRef.current?.abort();
    const controller = new AbortController();
    homeAbortRef.current = controller;
    void loadAuthStatus(controller.signal);
    void loadContinueWatching(controller.signal);
    void loadHomeRecommendations(controller.signal);
    void loadSubscriptions(controller.signal);
    void loadQueue(controller.signal);
    void loadArchive(controller.signal);
    return () => { controller.abort(); };
  }, [loadAuthStatus, loadContinueWatching, loadHomeRecommendations, loadSubscriptions, loadQueue, loadArchive]);

  // Periodic polling for queue & continue watching
  useEffect(() => {
    const hasActive = downloadQueue.some((q) => q.status === 'downloading' || q.status === 'queued');
    const controller = new AbortController();
    const interval = setInterval(() => {
      void loadQueue(controller.signal);
      if (hasActive) {
        void loadArchive(controller.signal);
      }
    }, hasActive ? 3000 : 12000);

    return () => {
      clearInterval(interval);
      controller.abort();
    };
  }, [downloadQueue, loadQueue, loadArchive]);

  // Search Handler
  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!searchQuery.trim()) return;

    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setCurrentView('search');
    setIsSearching(true);
    try {
      const res = await apiFetch(`/api/youtube/search?q=${encodeURIComponent(searchQuery.trim())}`, { signal: controller.signal });
      if (!res.ok) {
        if (!controller.signal.aborted) showToast('Search failed. Please try again.');
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!controller.signal.aborted) setSearchResults(data.results || []);
    } catch (err) {
      if (!controller.signal.aborted) {
        console.error('Failed YouTube search:', err);
        showToast('Search failed. Please try again.');
      }
    } finally {
      if (!controller.signal.aborted) setIsSearching(false);
    }
  };

  // Stream Resolution & Play (Direct via yt-dlp proxy stream, with Mix playlist support)
  const handlePlayVideo = async (video: { id: string; title: string; thumbnailUrl?: string; durationSeconds?: number; channelTitle?: string; description?: string; isMix?: boolean; mixPlaylistId?: string }) => {
    const videoStreamUrl = `/api/v1/youtube/stream-video?videoId=${encodeURIComponent(video.id)}`;

    let mixSeasons: MediaItem['seasons'];
    if (video.isMix && video.mixPlaylistId) {
      showToast('Loading YouTube Mix...');
      try {
        const res = await apiFetch(`/api/youtube/mix?listId=${encodeURIComponent(video.mixPlaylistId)}&seedId=${encodeURIComponent(video.id)}&profileId=${encodeURIComponent(profileId)}`);
        if (res.ok) {
          const data = await res.json();
          const tracks = Array.isArray(data.items) ? data.items : [];
          if (tracks.length > 0) {
            mixSeasons = [{
              id: video.mixPlaylistId,
              seasonNumber: 1,
              name: data.title || video.title,
              episodeCount: tracks.length,
              episodes: tracks.map((t: any, idx: number) => ({
                id: `yt-${t.id}`,
                name: t.title,
                episodeNumber: idx + 1,
                seasonNumber: 1,
                overview: t.channelTitle || 'YouTube',
                stillUrl: t.thumbnailUrl,
                totalDurationTicks: t.durationSeconds ? t.durationSeconds * 10000000 : 0,
                videoStreamUrl: `/api/v1/youtube/stream-video?videoId=${encodeURIComponent(t.id)}`,
              })),
            }];
          }
        }
      } catch {}
    }

    const firstTrack = mixSeasons?.[0]?.episodes?.[0];
    const mediaItem: MediaItem = {
      id: firstTrack?.id || `yt-${video.id}`,
      title: firstTrack?.name || video.title,
      overview: video.description || `Channel: ${video.channelTitle || 'YouTube'}`,
      type: mixSeasons ? 'Series' : 'Movie',
      posterUrl: video.thumbnailUrl || `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`,
      backdropUrl: video.thumbnailUrl || `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`,
      durationMinutes: video.durationSeconds ? Math.round(video.durationSeconds / 60) : 0,
      genres: ['YouTube', video.channelTitle || 'YouTube'],
      source: 'youtube' as any,
      status: 'available',
      videoStreamUrl: firstTrack?.videoStreamUrl || videoStreamUrl,
      ...(mixSeasons ? { seasons: mixSeasons } : {}),
    };

    onPlay(mediaItem);
  };

  // Resume Continue Watching
  const handleResumeContinueWatching = (item: YouTubeContinueItem) => {
    const normalizedStreamUrl = item.streamUrl
      ? (item.streamUrl.startsWith('/api/v1/') ? item.streamUrl : item.streamUrl.replace(/^\/api\//, '/api/v1/'))
      : `/api/v1/youtube/stream-video?videoId=${encodeURIComponent(item.videoId)}`;
    const mediaItem: MediaItem = {
      id: `yt-${item.videoId}`,
      title: item.title,
      overview: item.channelName || 'YouTube',
      type: 'Movie',
      posterUrl: item.thumbnailUrl,
      backdropUrl: item.thumbnailUrl,
      durationMinutes: item.durationSeconds ? Math.round(item.durationSeconds / 60) : 0,
      playbackPositionTicks: Math.round(item.positionSeconds * 10000000),
      genres: ['YouTube', item.channelName || 'YouTube'],
      source: 'youtube' as any,
      status: 'available',
      videoStreamUrl: normalizedStreamUrl,
    };

    onPlay(mediaItem);
  };

  // Dismiss Continue Watching item
  const handleDismissContinue = async (e: React.MouseEvent, videoId: string) => {
    e.stopPropagation();
    try {
      const res = await apiFetch(`/api/youtube/progress?videoId=${encodeURIComponent(videoId)}&profileId=${encodeURIComponent(profileId)}`, { method: 'DELETE' });
      if (!res.ok) {
        showToast('Failed to remove from continue watching');
        return;
      }
      setContinueWatching((prev) => prev.filter((p) => p.videoId !== videoId));
      showToast('Removed from continue watching');
    } catch {
      showToast('Failed to remove from continue watching');
    }
  };

  // Play from Archive (local NAS storage)
  const handlePlayArchiveItem = (item: YouTubeArchiveItem) => {
    const mediaItem: MediaItem = {
      id: `yt-archive-${item.id}`,
      title: item.title,
      overview: `Channel: ${item.channelName}`,
      type: 'Movie',
      posterUrl: item.thumbnailUrl || `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
      backdropUrl: item.thumbnailUrl || `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
      genres: ['YouTube', item.channelName],
      source: 'youtube' as any,
      status: 'available',
      videoStreamUrl: item.streamUrl,
    };

    onPlay(mediaItem);
  };

  // Queue Video Download to NAS
  const handleQueueDownload = async (video: YouTubeSearchResult) => {
    try {
      const res = await apiFetch('/api/youtube/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoId: video.id,
          channelId: video.channelId,
          channelTitle: video.channelTitle,
          title: video.title,
          durationSeconds: video.durationSeconds,
          thumbnailUrl: video.thumbnailUrl,
          uploadDate: video.uploadDate,
        }),
      });

      if (res.ok) {
        showToast(`Queued "${video.title}" for download to NAS`);
        loadQueue();
      } else {
        const err = await res.json();
        showToast(err.error || 'Failed to queue download');
      }
    } catch {
      showToast('Failed to queue download');
    }
  };

  // Save YouTube Auth (Cookies / Session)
  const handleSaveAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cookiesInput.trim()) return;

    setIsSavingAuth(true);
    try {
      const res = await apiFetch(`/api/youtube/auth?profileId=${encodeURIComponent(profileId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cookiesText: cookiesInput.trim(),
          accountName: accountNameInput.trim() || undefined,
        }),
      });

      if (res.ok) {
        showToast('YouTube account connected! Syncing recommendations...');
        setIsAuthModalOpen(false);
        setCookiesInput('');
        loadAuthStatus();
        loadHomeRecommendations();
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || 'Failed saving YouTube account credentials.');
      }
    } catch {
      showToast('Failed connecting YouTube account.');
    } finally {
      setIsSavingAuth(false);
    }
  };

  // Disconnect YouTube Auth
  const handleDisconnectAuth = async () => {
    try {
      const res = await apiFetch(`/api/youtube/auth?profileId=${encodeURIComponent(profileId)}`, { method: 'DELETE' });
      if (!res.ok) {
        showToast('Failed to disconnect YouTube account.');
        return;
      }
      setAuthStatus({ connected: false });
      showToast('YouTube account disconnected.');
      setIsAuthModalOpen(false);
      loadHomeRecommendations();
    } catch {
      showToast('Failed to disconnect.');
    }
  };

  // Submit Add Subscription
  const handleAddSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubChannelInput.trim()) return;

    setIsSubmittingSub(true);
    setSubModalError(null);

    try {
      const res = await apiFetch('/api/youtube/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channelUrlOrHandle: newSubChannelInput.trim(),
          autoDownload: newSubAutoDownload,
          minDurationSeconds: newSubMinDuration * 60,
          excludeKeywords: newSubExcludeKeywords.split(',').map((s) => s.trim()).filter(Boolean),
          includeKeywords: newSubIncludeKeywords.split(',').map((s) => s.trim()).filter(Boolean),
          ignoreShorts: newSubIgnoreShorts,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setSubModalError(data.error || 'Failed to subscribe to channel');
      } else {
        showToast(`Subscribed to ${data.subscription?.title || 'channel'}`);
        setIsAddSubModalOpen(false);
        setNewSubChannelInput('');
        loadSubscriptions();
      }
    } catch (err: any) {
      setSubModalError(err.message || 'Error subscribing to channel');
    } finally {
      setIsSubmittingSub(false);
    }
  };

  const handleCheckSubscriptions = async (channelId?: string) => {
    setCheckingChannelId(channelId || 'all');
    try {
      const res = await apiFetch('/api/youtube/subscriptions/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(channelId ? { channelId } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Failed to check subscriptions');
      } else {
        showToast(
          typeof data.downloadedCount === 'number'
            ? `Checked channel (${data.downloadedCount} new queued)`
            : data.message || 'Checked all subscribed channels'
        );
        await Promise.all([loadSubscriptions(), loadQueue()]);
      }
    } catch {
      showToast('Failed to check subscriptions');
    } finally {
      setCheckingChannelId(null);
    }
  };

  const handleUpdateSubscription = async (
    sub: YouTubeSubscription,
    patch: { autoDownload?: boolean; minDurationSeconds?: number }
  ) => {
    try {
      const res = await apiFetch('/api/youtube/subscriptions', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: sub.id,
          autoDownload: patch.autoDownload ?? sub.autoDownload,
          minDurationSeconds: patch.minDurationSeconds ?? sub.minDurationSeconds,
          ignoreShorts: sub.ignoreShorts,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast(data.error || 'Failed to update subscription');
        return;
      }
      setEditingSubId(null);
      await loadSubscriptions();
      showToast('Subscription updated');
    } catch {
      showToast('Failed to update subscription');
    }
  };

  const handleDeleteSubscription = async (sub: YouTubeSubscription) => {
    try {
      const res = await apiFetch(`/api/youtube/subscriptions?id=${encodeURIComponent(sub.id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast(data.error || 'Failed to unsubscribe');
        return;
      }
      if (editingSubId === sub.id) setEditingSubId(null);
      await loadSubscriptions();
      showToast(`Unsubscribed from ${sub.title}`);
    } catch {
      showToast('Failed to unsubscribe');
    }
  };

  const handleCancelQueueItem = async (videoId: string) => {
    try {
      const res = await apiFetch(`/api/youtube/queue?videoId=${encodeURIComponent(videoId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast(data.error || 'Failed to remove item from queue');
        return;
      }
      await loadQueue();
      showToast('Removed from download queue');
    } catch {
      showToast('Failed to remove item from queue');
    }
  };

  return (
    <div className="min-h-screen bg-black text-white pb-32">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-24 right-6 z-50 bg-neutral-900 border border-neutral-700 text-white px-5 py-3 rounded-xl shadow-2xl flex items-center gap-3 animate-fade-in">
          <Sparkles size={18} className="text-red-500 animate-pulse" />
          <span className="text-sm font-medium">{toastMessage}</span>
        </div>
      )}

      {/* Top Header / Navigation Bar */}
      <header className="sticky top-0 z-40 bg-black/90 backdrop-blur-md border-b border-neutral-800/80 px-4 md:px-12 py-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <button
              onClick={onBackToHome}
              className="p-2 rounded-full hover:bg-neutral-800 text-neutral-400 hover:text-white transition"
              title="Back to Home"
            >
              <ArrowLeft size={20} />
            </button>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-red-600 flex items-center justify-center shadow-lg shadow-red-900/40">
                <PlaySquare size={18} className="text-white fill-white" />
              </div>
              <span className="text-xl font-bold tracking-tight">YouTube Hub</span>
            </div>
          </div>

          {/* Search Input Bar */}
          <form onSubmit={handleSearch} className="flex-1 max-w-xl mx-2">
            <div className="relative">
              <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search videos, podcasts, channels..."
                className="w-full bg-neutral-900 border border-neutral-700/80 rounded-full pl-10 pr-4 py-2 text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-red-500 transition"
              />
            </div>
          </form>

          {/* Account Login Button */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsAuthModalOpen(true)}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold transition border ${
                authStatus.connected
                  ? 'bg-neutral-900 text-emerald-400 border-emerald-500/40'
                  : 'bg-neutral-900 hover:bg-neutral-800 text-neutral-300 border-neutral-700'
              }`}
            >
              {authStatus.connected ? (
                <>
                  <UserCheck size={14} className="text-emerald-400" />
                  <span>{authStatus.accountName || 'YouTube Connected'}</span>
                </>
              ) : (
                <>
                  <LogIn size={14} className="text-red-500" />
                  <span>Connect YouTube</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* View Switcher Subtabs */}
        <div className="flex items-center gap-2 mt-3 pt-2 border-t border-neutral-900 overflow-x-auto no-scrollbar">
          {[
            { id: 'home', label: 'Home & Explore', icon: Film },
            { id: 'search', label: 'Search Results', icon: Search },
            { id: 'subscriptions', label: `Subscriptions (${subscriptions.length})`, icon: Radio },
            { id: 'queue', label: `Queue (${downloadQueue.filter((q) => q.status === 'downloading' || q.status === 'queued').length})`, icon: Download },
            { id: 'archive', label: `Saved NAS Archive (${archiveItems.length})`, icon: HardDrive },
          ].map((tab) => {
            const Icon = tab.icon;
            const isSelected = currentView === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setCurrentView(tab.id as any)}
                className={`flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition ${
                  isSelected
                    ? 'bg-white text-black shadow-md'
                    : 'bg-neutral-900/80 hover:bg-neutral-800 text-neutral-400 hover:text-white'
                }`}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content Area */}
      {currentView === 'home' ? (
        <div>
          {/* Full-bleed Edge-to-Edge Hero Banner matching Movies & TV Shows layout */}
          {heroVideo && (
            <div className="relative w-full h-[65vh] md:h-[80vh] select-none overflow-hidden group/hero">
              <div
                className="absolute inset-0 bg-cover bg-center transition-all duration-1000 scale-105"
                style={{ backgroundImage: `url(${heroVideo.thumbnailUrl})` }}
              />
              {showHeroPreview && heroVideo.id && (
                <video
                  key={heroVideo.id}
                  ref={heroPreviewVideoRef}
                  src={`/api/v1/youtube/stream-video?videoId=${encodeURIComponent(heroVideo.id)}`}
                  autoPlay
                  muted={isHeroMuted}
                  loop
                  playsInline
                  onError={() => setShowHeroPreview(false)}
                  className="absolute inset-0 w-full h-full object-cover scale-105 transition-opacity duration-700 pointer-events-none"
                />
              )}
              {/* Cinematic Scrims matching HeroBanner */}
              <div className="absolute inset-0 bg-gradient-to-t from-black via-[#141414]/50 to-transparent pointer-events-none" />
              <div className="absolute inset-0 bg-gradient-to-r from-black via-black/80 to-transparent w-full md:w-3/4 pointer-events-none" />

              {/* Content Container */}
              <div className="relative z-30 h-full flex flex-col justify-end px-4 md:px-12 pb-20 md:pb-28 max-w-3xl space-y-3 pointer-events-none">
                <div className="flex items-center space-x-2 text-xs font-bold tracking-widest text-red-500 uppercase pointer-events-auto">
                  <span className="bg-red-600 text-white px-2 py-0.5 rounded text-[10px] font-black">
                    YOUTUBE
                  </span>
                  <span className="text-neutral-300 font-semibold">• {heroVideo.channelTitle}</span>
                  {heroVideo.durationFormatted && (
                    <span className="text-neutral-400 font-normal">• {heroVideo.durationFormatted}</span>
                  )}
                </div>

                <h1 className="text-3xl sm:text-5xl md:text-6xl font-black text-white drop-shadow-md tracking-tight leading-tight line-clamp-2 pointer-events-auto">
                  {heroVideo.title}
                </h1>

                {heroVideo.description && (
                  <p className="text-sm md:text-base text-gray-200 line-clamp-3 leading-relaxed drop-shadow max-w-xl pointer-events-auto">
                    {heroVideo.description}
                  </p>
                )}

                <div className="flex items-center gap-3 pt-2 pointer-events-auto">
                  <button
                    onClick={() => handlePlayVideo(heroVideo)}
                    className="flex items-center gap-2 bg-white text-black hover:bg-neutral-200 px-6 py-2.5 rounded-md font-bold text-sm transition shadow-lg hover:scale-105 active:scale-95"
                  >
                    <Play size={18} className="fill-black" />
                    <span>Play Now</span>
                  </button>
                  <button
                    onClick={() => handleQueueDownload(heroVideo)}
                    className="flex items-center gap-2 bg-neutral-800/80 hover:bg-neutral-700 text-white px-5 py-2.5 rounded-md font-semibold text-sm transition border border-neutral-700 backdrop-blur-md hover:scale-105 active:scale-95"
                  >
                    <Download size={16} />
                    <span>Save to NAS</span>
                  </button>
                  {showHeroPreview && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = !isHeroMuted;
                        setIsHeroMuted(next);
                        if (heroPreviewVideoRef.current) heroPreviewVideoRef.current.muted = next;
                      }}
                      className="p-2.5 rounded-full bg-neutral-800/80 hover:bg-neutral-700 text-white transition border border-neutral-700 backdrop-blur-md"
                      title={isHeroMuted ? 'Unmute preview' : 'Mute preview'}
                    >
                      {isHeroMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Media Rows overlapping or under Hero */}
          <div className={`relative z-20 ${heroVideo ? '-mt-12 md:-mt-20' : 'mt-6'} px-4 md:px-12 space-y-8 pb-16`}>
            {/* Continue Watching Row */}
            {continueWatching.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center gap-2">
                  <History size={18} className="text-red-500" />
                  <h3 className="text-lg md:text-xl font-bold tracking-tight">Continue Watching</h3>
                </div>
                <div className="flex gap-4 overflow-x-auto pb-4 no-scrollbar">
                  {continueWatching.map((item) => (
                    <div
                      key={item.videoId}
                      onClick={() => handleResumeContinueWatching(item)}
                      className="group relative flex-none w-64 md:w-72 bg-neutral-900 rounded-xl overflow-hidden border border-neutral-800 hover:border-neutral-600 cursor-pointer transition duration-200"
                    >
                      <div className="relative aspect-video w-full bg-neutral-950 overflow-hidden">
                        <img
                          src={item.thumbnailUrl}
                          alt={item.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                        />
                        <div className="absolute inset-0 bg-black/30 group-hover:bg-black/10 transition" />
                        <button
                          onClick={(e) => handleDismissContinue(e, item.videoId)}
                          className="absolute top-2 right-2 p-1.5 rounded-full bg-black/60 hover:bg-red-600 text-white opacity-0 group-hover:opacity-100 transition"
                          title="Remove from continue watching"
                        >
                          <X size={14} />
                        </button>
                        {/* Play Button Overlay */}
                        <div className="absolute inset-0 flex items-center justify-center">
                          <div className="w-10 h-10 rounded-full bg-red-600/90 text-white flex items-center justify-center shadow-lg group-hover:scale-110 transition">
                            <Play size={16} className="fill-white ml-0.5" />
                          </div>
                        </div>
                        {/* Progress Bar */}
                        <div className="absolute bottom-0 inset-x-0 h-1.5 bg-neutral-800">
                          <div
                            className="h-full bg-red-600 transition-all duration-300"
                            style={{ width: `${item.progressPercent}%` }}
                          />
                        </div>
                      </div>
                      <div className="p-3">
                        <h4 className="text-xs font-semibold text-white line-clamp-2 leading-tight">
                          {item.title}
                        </h4>
                        <div className="flex items-center justify-between mt-2 text-[11px] text-neutral-400">
                          <span className="truncate">{item.channelName || 'YouTube'}</span>
                          <span>{formatDurationSeconds(Math.max(0, (item.durationSeconds || 0) - (item.positionSeconds || 0)))} left</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Media Rows */}
            {isLoadingHome ? (
              <div className="flex items-center justify-center py-20 text-neutral-500 gap-3">
                <Loader2 size={24} className="animate-spin text-red-500" />
                <span>Loading YouTube rows...</span>
              </div>
            ) : sections.length === 0 ? (
              <div className="text-center py-20 text-neutral-400 space-y-3">
                <PlaySquare size={48} className="mx-auto text-neutral-600 mb-2" />
                <p className="text-lg font-semibold text-white">No YouTube recommendations available right now.</p>
                <p className="text-sm text-neutral-400 max-w-md mx-auto">
                  Try searching for your favorite creators above, connecting your YouTube account, or refreshing recommendations.
                </p>
                <button
                  onClick={() => loadHomeRecommendations()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-red-600 hover:bg-red-500 text-white font-bold text-xs transition"
                >
                  <RefreshCw size={14} />
                  <span>Refresh Recommendations</span>
                </button>
              </div>
            ) : (
              sections.map((section) => (
                <section key={section.id} className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg md:text-xl font-bold tracking-tight">{section.title}</h3>
                  </div>
                  <div className="flex gap-4 overflow-x-auto pb-4 no-scrollbar">
                    {section.items.map((video) => (
                      <div
                        key={video.id}
                        onClick={() => handlePlayVideo(video)}
                        onMouseEnter={() => scheduleCardPreview(video.id)}
                        onMouseLeave={clearCardPreview}
                        className="group relative flex-none w-60 md:w-68 bg-neutral-900 rounded-xl overflow-hidden border border-neutral-800/80 hover:border-neutral-600 cursor-pointer transition duration-200"
                      >
                        <div className="relative aspect-video w-full bg-neutral-950 overflow-hidden">
                          <img
                            src={video.thumbnailUrl}
                            alt={video.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                          />
                          {hoveredVideoId === video.id && (
                            <video
                              key={`preview-${video.id}`}
                              src={`/api/v1/youtube/stream-video?videoId=${encodeURIComponent(video.id)}`}
                              autoPlay
                              muted
                              loop
                              playsInline
                              onError={() => setHoveredVideoId(null)}
                              className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                            />
                          )}
                          {video.durationFormatted && (
                            <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-[11px] font-mono font-bold text-white">
                              {video.durationFormatted}
                            </span>
                          )}
                          {/* Quick Download Overlay */}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleQueueDownload(video);
                            }}
                            className="absolute top-2 right-2 p-1.5 rounded-full bg-black/60 hover:bg-neutral-800 text-white opacity-0 group-hover:opacity-100 transition"
                            title="Download to NAS"
                          >
                            <Download size={14} />
                          </button>
                        </div>
                        <div className="p-3">
                          <h4 className="text-xs font-semibold text-white line-clamp-2 leading-tight">
                            {video.title}
                          </h4>
                          <div className="flex items-center justify-between mt-2 text-[11px] text-neutral-400">
                            <span className="truncate">{video.channelTitle}</span>
                            {video.uploadDate && <span>{video.uploadDate}</span>}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ))
            )}
          </div>
        </div>
      ) : (
        <main className="px-4 md:px-12 mt-6">
          {/* VIEW: SEARCH RESULTS */}
        {currentView === 'search' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <h3 className="text-xl font-bold tracking-tight">
                Search Results for &ldquo;{searchQuery}&rdquo;
              </h3>
              <div className="flex items-center gap-2">
                {[
                  { id: 'all', label: 'All Results' },
                  { id: 'podcasts', label: 'Podcasts (≥20m)' },
                  { id: 'longform', label: 'Longform (≥60m)' },
                ].map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setSearchFilter(f.id as any)}
                    className={`px-3 py-1 rounded-full text-xs font-semibold transition ${
                      searchFilter === f.id
                        ? 'bg-white text-black'
                        : 'bg-neutral-900 text-neutral-400 hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {isSearching ? (
              <div className="flex items-center justify-center py-20 text-neutral-500 gap-3">
                <Loader2 size={24} className="animate-spin text-red-500" />
                <span>Searching YouTube with yt-dlp...</span>
              </div>
            ) : searchResults.length === 0 ? (
              <div className="text-center py-20 text-neutral-500">
                <AlertCircle size={32} className="mx-auto mb-2 opacity-50" />
                <p>No results found. Try adjusting your search query.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {searchResults
                  .filter((v) => {
                    if (searchFilter === 'podcasts') return v.durationSeconds >= 20 * 60;
                    if (searchFilter === 'longform') return v.durationSeconds >= 60 * 60;
                    return true;
                  })
                  .map((video) => (
                    <div
                      key={video.id}
                      onClick={() => handlePlayVideo(video)}
                      onMouseEnter={() => scheduleCardPreview(video.id)}
                      onMouseLeave={clearCardPreview}
                      className="group bg-neutral-900 rounded-xl overflow-hidden border border-neutral-800 hover:border-neutral-600 cursor-pointer transition flex flex-col justify-between"
                    >
                      <div className="relative aspect-video w-full bg-neutral-950 overflow-hidden">
                        <img
                          src={video.thumbnailUrl}
                          alt={video.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                        />
                        {hoveredVideoId === video.id && (
                          <video
                            key={`search-preview-${video.id}`}
                            src={`/api/v1/youtube/stream-video?videoId=${encodeURIComponent(video.id)}`}
                            autoPlay
                            muted
                            loop
                            playsInline
                            onError={() => setHoveredVideoId(null)}
                            className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                          />
                        )}
                        {video.durationFormatted && (
                          <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-[11px] font-mono font-bold text-white">
                            {video.durationFormatted}
                          </span>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleQueueDownload(video);
                          }}
                          className="absolute top-2 right-2 p-2 rounded-full bg-black/70 hover:bg-red-600 text-white opacity-0 group-hover:opacity-100 transition shadow-lg"
                          title="Save to NAS"
                        >
                          <Download size={14} />
                        </button>
                      </div>
                      <div className="p-3">
                        <h4 className="text-xs font-semibold text-white line-clamp-2 leading-tight">
                          {video.title}
                        </h4>
                        <p className="text-[11px] text-neutral-400 mt-1 truncate">{video.channelTitle}</p>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}

        {/* VIEW: SUBSCRIPTIONS */}
        {currentView === 'subscriptions' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-xl font-bold tracking-tight">Channel Subscriptions</h3>
                <p className="text-xs text-neutral-400 mt-1">
                  Channels automatically checked for new podcast episodes.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {subscriptions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleCheckSubscriptions()}
                    disabled={checkingChannelId !== null}
                    className="flex items-center gap-2 bg-neutral-800 hover:bg-neutral-700 text-white px-4 py-2 rounded-full text-xs font-bold transition disabled:opacity-50"
                  >
                    <RefreshCw size={14} className={checkingChannelId === 'all' ? 'animate-spin' : ''} />
                    <span>Check All</span>
                  </button>
                )}
                <button
                  onClick={() => setIsAddSubModalOpen(true)}
                  className="flex items-center gap-2 bg-red-600 hover:bg-red-500 text-white px-4 py-2 rounded-full text-xs font-bold transition shadow-lg shadow-red-900/30"
                >
                  <Plus size={16} />
                  <span>Add Channel</span>
                </button>
              </div>
            </div>

            {subscriptions.length === 0 ? (
              <div className="text-center py-20 text-neutral-500">
                <Radio size={32} className="mx-auto mb-2 opacity-50" />
                <p>No channels subscribed yet.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {subscriptions.map((sub) => {
                  const isEditing = editingSubId === sub.id;
                  return (
                    <div
                      key={sub.id}
                      className="p-4 rounded-xl bg-neutral-900 border border-neutral-800 space-y-3"
                    >
                      <div className="flex items-start gap-4">
                        <div className="w-12 h-12 rounded-full bg-neutral-800 overflow-hidden flex-shrink-0">
                          {sub.avatarUrl ? (
                            <img src={sub.avatarUrl} alt={sub.title} className="w-full h-full object-cover" />
                          ) : (
                            <Radio size={24} className="m-3 text-neutral-600" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <h4 className="text-sm font-bold text-white truncate">{sub.title}</h4>
                          <p className="text-xs text-neutral-400 truncate">{sub.handle || sub.id}</p>
                          <div className="flex items-center gap-2 mt-2 text-[11px] text-neutral-500">
                            <span>Min {Math.round(sub.minDurationSeconds / 60)}m</span>
                            <span>•</span>
                            <span>{sub.autoDownload ? 'Auto-Download' : 'Manual'}</span>
                          </div>
                        </div>
                      </div>

                      {isEditing ? (
                        <div className="pt-2 border-t border-neutral-800 space-y-2.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-neutral-300" htmlFor={`min-dur-${sub.id}`}>
                              Min duration (min)
                            </label>
                            <input
                              id={`min-dur-${sub.id}`}
                              type="number"
                              min={0}
                              value={editSubMinDuration}
                              onChange={(e) => setEditSubMinDuration(Math.max(0, parseInt(e.target.value, 10) || 0))}
                              className="w-20 bg-neutral-950 border border-neutral-700 rounded px-2 py-1 text-xs text-white"
                            />
                          </div>
                          <label className="flex items-center gap-2 text-neutral-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={editSubAutoDownload}
                              onChange={(e) => setEditSubAutoDownload(e.target.checked)}
                              className="rounded bg-neutral-950 border-neutral-700 text-red-600 focus:ring-0"
                            />
                            <span>Auto-Download new episodes</span>
                          </label>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingSubId(null)}
                              className="px-2.5 py-1 rounded text-neutral-400 hover:text-white"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleUpdateSubscription(sub, {
                                  autoDownload: editSubAutoDownload,
                                  minDurationSeconds: editSubMinDuration * 60,
                                })
                              }
                              className="px-3 py-1 rounded bg-red-600 hover:bg-red-500 text-white font-semibold"
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-neutral-800/80 text-xs">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleCheckSubscriptions(sub.id)}
                              disabled={checkingChannelId !== null}
                              title="Check for new uploads"
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-200 transition disabled:opacity-50"
                            >
                              <RefreshCw size={12} className={checkingChannelId === sub.id ? 'animate-spin' : ''} />
                              <span>Check</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleUpdateSubscription(sub, { autoDownload: !sub.autoDownload })
                              }
                              title="Toggle auto-download"
                              className="px-2.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-200 transition"
                            >
                              {sub.autoDownload ? 'Auto' : 'Manual'}
                            </button>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingSubId(sub.id);
                                setEditSubMinDuration(Math.round((sub.minDurationSeconds || 0) / 60));
                                setEditSubAutoDownload(sub.autoDownload);
                              }}
                              title="Edit subscription rules"
                              aria-label={`Edit ${sub.title}`}
                              className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition"
                            >
                              <Sliders size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteSubscription(sub)}
                              title="Unsubscribe"
                              aria-label={`Unsubscribe from ${sub.title}`}
                              className="p-1.5 rounded-lg text-neutral-400 hover:text-red-400 hover:bg-neutral-800 transition"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* VIEW: DOWNLOAD QUEUE */}
        {currentView === 'queue' && (
          <div className="space-y-6">
            <h3 className="text-xl font-bold tracking-tight">NAS Download Queue</h3>
            {downloadQueue.length === 0 ? (
              <div className="text-center py-20 text-neutral-500">
                <Download size={32} className="mx-auto mb-2 opacity-50" />
                <p>No active or recent downloads.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {downloadQueue.map((item) => (
                  <div
                    key={item.videoId}
                    className="p-4 rounded-xl bg-neutral-900 border border-neutral-800 flex items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-4 min-w-0 flex-1">
                      <div className="w-20 aspect-video rounded-lg bg-neutral-950 overflow-hidden flex-shrink-0">
                        {item.thumbnailUrl && (
                          <img src={item.thumbnailUrl} alt={item.title} className="w-full h-full object-cover" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h4 className="text-xs md:text-sm font-semibold text-white truncate">{item.title}</h4>
                        <div className="flex items-center gap-3 text-[11px] text-neutral-400 mt-1">
                          <span className="capitalize text-red-400 font-semibold">{item.status}</span>
                          {item.status === 'downloading' && (
                            <>
                              <span>•</span>
                              <span>{item.progressPercent.toFixed(0)}%</span>
                              <span>•</span>
                              <span>{formatBytes(item.speedBytes)}/s</span>
                            </>
                          )}
                        </div>
                        {item.status === 'downloading' && (
                          <div className="w-full h-1.5 bg-neutral-800 rounded-full mt-2 overflow-hidden">
                            <div
                              className="h-full bg-red-600 transition-all duration-300"
                              style={{ width: `${item.progressPercent}%` }}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCancelQueueItem(item.videoId)}
                      title="Cancel or remove download"
                      aria-label={`Remove ${item.title} from queue`}
                      className="p-2 rounded-lg text-neutral-400 hover:text-red-400 hover:bg-neutral-800 transition flex-shrink-0"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* VIEW: SAVED ARCHIVE */}
        {currentView === 'archive' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xl font-bold tracking-tight">Saved NAS Archive</h3>
                <p className="text-xs text-neutral-400 mt-1">
                  Stored directly in your configured YouTube archive folder for instant local playback.
                </p>
              </div>
            </div>

            {archiveItems.length === 0 ? (
              <div className="text-center py-20 text-neutral-500">
                <HardDrive size={32} className="mx-auto mb-2 opacity-50" />
                <p>No saved videos found in /youtube NAS storage.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {archiveItems.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => handlePlayArchiveItem(item)}
                    className="group bg-neutral-900 rounded-xl overflow-hidden border border-neutral-800 hover:border-neutral-600 cursor-pointer transition flex flex-col justify-between"
                  >
                    <div className="relative aspect-video w-full bg-neutral-950 overflow-hidden">
                      <img
                        src={item.thumbnailUrl}
                        alt={item.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                      />
                      <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-emerald-600/90 text-[10px] font-bold text-white uppercase tracking-wider">
                        NAS Archive
                      </div>
                      <div className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-[11px] font-mono text-neutral-300">
                        {formatBytes(item.fileSize)}
                      </div>
                    </div>
                    <div className="p-3 space-y-1.5">
                      <h4 className="text-xs font-semibold text-white line-clamp-2 leading-tight">
                        {item.title}
                      </h4>
                      <p className="text-[11px] text-neutral-400 truncate">{item.channelName}</p>
                      {item.aiOneLiner ? (
                        <div className="pt-1 border-t border-neutral-800/80 space-y-1">
                          <p className="text-[11px] text-emerald-300 leading-snug">{item.aiOneLiner}</p>
                          {item.aiSummary && item.aiSummary.length > 0 && (
                            <ul className="list-disc pl-3.5 text-[10px] text-neutral-400 space-y-0.5">
                              {item.aiSummary.slice(0, 3).map((b, idx) => (
                                <li key={idx}>{b}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={summarizingId === item.id}
                          onClick={async (e) => {
                            e.stopPropagation();
                            setSummarizingId(item.id);
                            try {
                              const res = await apiFetch('/api/youtube/summary', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                  videoId: item.id,
                                  title: item.title,
                                  channelName: item.channelName,
                                  filePath: item.filePath,
                                }),
                              });
                              if (res.ok) {
                                const d = await res.json();
                                setArchiveItems(prev => prev.map(a => a.id === item.id ? { ...a, aiOneLiner: d.oneLiner, aiSummary: d.bullets } : a));
                              }
                            } finally {
                              setSummarizingId(null);
                            }
                          }}
                          className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-[10px] font-semibold text-neutral-200 disabled:opacity-50"
                        >
                          <Sparkles size={10} className="text-amber-400" />
                          <span>{summarizingId === item.id ? 'Summarizing…' : 'TL;DR'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
      )}

      {/* YouTube Account Auth Modal */}
      {isAuthModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-6 max-w-lg w-full space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-red-600 flex items-center justify-center">
                  <Key size={16} className="text-white" />
                </div>
                <h3 className="text-lg font-bold">Connect YouTube Account</h3>
              </div>
              <button onClick={() => setIsAuthModalOpen(false)} className="text-neutral-400 hover:text-white">
                <X size={20} />
              </button>
            </div>

            <p className="text-xs text-neutral-400">
              Connect your YouTube session cookies to receive your personalized subscriptions, recommended feed, and continue watching history.
            </p>

            {authStatus.connected ? (
              <div className="p-4 rounded-xl bg-emerald-950/40 border border-emerald-800/60 space-y-3">
                <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm">
                  <Check size={18} />
                  <span>Connected as {authStatus.accountName || 'YouTube User'}</span>
                </div>
                <p className="text-xs text-neutral-400">
                  Your YouTube session is active for this profile.
                </p>
                <button
                  type="button"
                  onClick={handleDisconnectAuth}
                  className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-bold transition"
                >
                  Disconnect YouTube Account
                </button>
              </div>
            ) : (
              <form onSubmit={handleSaveAuth} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-neutral-300 mb-1.5">
                    Account Name / Label (Optional)
                  </label>
                  <input
                    type="text"
                    value={accountNameInput}
                    onChange={(e) => setAccountNameInput(e.target.value)}
                    placeholder="e.g. Personal Account"
                    className="w-full bg-neutral-950 border border-neutral-700 rounded-lg px-3.5 py-2 text-sm text-white focus:outline-none focus:border-red-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-300 mb-1.5">
                    YouTube Cookie / Session Data
                  </label>
                  <textarea
                    rows={4}
                    value={cookiesInput}
                    onChange={(e) => setCookiesInput(e.target.value)}
                    placeholder="Paste cookies (Netscape format or cookie header with SID, HSID, SSID, etc.)"
                    className="w-full bg-neutral-950 border border-neutral-700 rounded-lg p-3 text-xs font-mono text-white focus:outline-none focus:border-red-500"
                    required
                  />
                  <p className="text-[11px] text-neutral-500 mt-1">
                    Export your cookies using any browser extension (e.g. &ldquo;Get cookies.txt LOCALLY&rdquo;) and paste here.
                  </p>
                </div>

                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsAuthModalOpen(false)}
                    className="px-4 py-2 rounded-lg text-xs font-semibold text-neutral-400 hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingAuth || !cookiesInput.trim()}
                    className="flex items-center gap-2 px-5 py-2 bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition shadow-lg"
                  >
                    {isSavingAuth && <Loader2 size={14} className="animate-spin" />}
                    <span>Save &amp; Connect</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Add Subscription Modal */}
      {isAddSubModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-6 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Add Channel Subscription</h3>
              <button onClick={() => setIsAddSubModalOpen(false)} className="text-neutral-400 hover:text-white">
                <X size={20} />
              </button>
            </div>

            {subModalError && (
              <div className="p-3 rounded-lg bg-red-950/60 border border-red-800 text-red-300 text-xs">
                {subModalError}
              </div>
            )}

            <form onSubmit={handleAddSubscription} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-neutral-300 mb-1">
                  Channel Handle or URL
                </label>
                <input
                  type="text"
                  value={newSubChannelInput}
                  onChange={(e) => setNewSubChannelInput(e.target.value)}
                  placeholder="@lexfridman or https://youtube.com/@joerogan"
                  className="w-full bg-neutral-950 border border-neutral-700 rounded-lg px-3.5 py-2 text-sm text-white focus:outline-none focus:border-red-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-300 mb-1">
                  Minimum Duration (Minutes)
                </label>
                <input
                  type="number"
                  value={newSubMinDuration}
                  onChange={(e) => setNewSubMinDuration(parseInt(e.target.value, 10) || 0)}
                  className="w-full bg-neutral-950 border border-neutral-700 rounded-lg px-3.5 py-2 text-sm text-white focus:outline-none focus:border-red-500"
                />
                <p className="text-[11px] text-neutral-500 mt-1">
                  Filters out short clips and non-podcast uploads.
                </p>
              </div>

              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  id="autoDl"
                  checked={newSubAutoDownload}
                  onChange={(e) => setNewSubAutoDownload(e.target.checked)}
                  className="rounded bg-neutral-950 border-neutral-700 text-red-600 focus:ring-0"
                />
                <label htmlFor="autoDl" className="text-xs text-neutral-300 cursor-pointer">
                  Auto-download matching episodes to NAS
                </label>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddSubModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-neutral-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingSub}
                  className="flex items-center gap-2 px-5 py-2 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-bold transition shadow-lg"
                >
                  {isSubmittingSub && <Loader2 size={14} className="animate-spin" />}
                  <span>Subscribe</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
