'use client';
import { useEffect, useState, type RefObject } from 'react';
import { apiFetch } from '@/api/client';
import { browserSubtitleSource } from './subtitle-source';
import { parseSubtitleCues, subtitleLinesAt, type SubtitleCue } from './subtitle-cues';

/** Caption URLs already use the current stream's offset; match them to the same video clock. */
export function useSubtitleCues(videoRef: RefObject<HTMLVideoElement | null>, src?: string) {
  const [lines, setLines] = useState<string[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    const video = videoRef.current;
    setLines([]); setError(false);
    if (!video || !src) return;
    const controller = new AbortController();
    let cues: SubtitleCue[] = [];
    const sync = () => {
      const next = subtitleLinesAt(cues, video.currentTime);
      setLines(previous => previous.length === next.length && previous.every((line, index) => line === next[index]) ? previous : next);
    };
    const events = ['timeupdate', 'seeking', 'seeked', 'loadedmetadata', 'emptied'] as const;
    for (const event of events) video.addEventListener(event, sync);
    void apiFetch(browserSubtitleSource(src), { signal: controller.signal })
      .then(response => { if (!response.ok) throw new Error('Subtitle request failed'); return response.text(); })
      .then(vtt => {
        if (controller.signal.aborted) return;
        if (!/^\uFEFF?WEBVTT(?:\s|$)/.test(vtt)) throw new Error('Invalid subtitle response');
        cues = parseSubtitleCues(vtt); sync();
      })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => {
      controller.abort();
      for (const event of events) video.removeEventListener(event, sync);
    };
  }, [src, videoRef]);
  return { lines, error };
}
