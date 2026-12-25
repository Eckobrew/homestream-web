'use client';
import { useEffect, useState, useRef, type RefObject } from 'react';
import { apiFetch } from '@/api/client';
import type { SubtitleTrack } from '@/types';
import { bindSubtitleSelection } from './subtitle-selection';
export function useSubtitles(itemId: string | undefined, video: RefObject<HTMLVideoElement | null>, versionId?: string, sourceOffset = 0) {
  const loadedSelection = useRef('');
  const [subtitles, setSubtitles] = useState<SubtitleTrack[]>([]);
  const [selectedSubtitleId, setSelectedSubtitleId] = useState<string | null>(null);
  const [isLoadingSubtitles, setIsLoadingSubtitles] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const selectionKey = `${itemId || ''}:${versionId || ''}`;
    if (loadedSelection.current !== selectionKey) { setSubtitles([]); setSelectedSubtitleId(null); }
    if (!itemId) {
      setIsLoadingSubtitles(false);
      return;
    }
    setIsLoadingSubtitles(true);
    const query = new URLSearchParams({ itemId });
    if (versionId) query.set('versionId', versionId);
    if (sourceOffset > 0) query.set('startTimeTicks', String(Math.round(sourceOffset * 10000000)));
    apiFetch(`/api/subtitles?${query}`, { signal: controller.signal })
      .then(response => { if (!response.ok) throw new Error('Subtitles unavailable'); return response.json(); })
      .then((data: { subtitles?: SubtitleTrack[]; subtitleMode?: string }) => {
        if (controller.signal.aborted) return;
        const tracks = (data.subtitles || []).filter(track => !track.burnIn && Boolean(track.src));
        setSubtitles(tracks);
        if (loadedSelection.current === selectionKey) return;
        loadedSelection.current = selectionKey;
        if (data.subtitleMode === 'none') {
          setSelectedSubtitleId(null);
        } else if (data.subtitleMode === 'forced') {
          setSelectedSubtitleId(tracks.find(track => track.isForced)?.id || null);
        } else {
          setSelectedSubtitleId(tracks.find(track => track.isForced)?.id || tracks.find(track => track.isDefault)?.id || null);
        }
      }).catch(() => {}).finally(() => { if (!controller.signal.aborted) setIsLoadingSubtitles(false); });
    return () => controller.abort();
  }, [itemId, versionId, sourceOffset]);
  useEffect(() => {
    if (!video.current) return;
    return bindSubtitleSelection(video.current, selectedSubtitleId);
  }, [selectedSubtitleId, subtitles, video]);
  return { subtitles, selectedSubtitleId, setSelectedSubtitleId, isLoadingSubtitles };
}
