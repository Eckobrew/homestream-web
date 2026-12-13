'use client';
import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { useProfile } from '@/context/ProfileContext';
import { apiFetch } from '@/api/client';
import type { MediaItem } from '@/types';
import { progressSession } from './progress-session';
export function useProgress(itemId: string | undefined, video: RefObject<HTMLVideoElement | null>, playing: boolean, position?: () => number, observation?: { sessionId: string; recommendation?: MediaItem['recommendation'] }) {
  const { activeProfile } = useProfile();
  const profileRef = useRef(activeProfile?.id); profileRef.current = activeProfile?.id;
  const observationRef = useRef(observation); observationRef.current = observation;
  const positionReaders = useRef(new Map<string, (() => number) | undefined>());
  if (itemId) positionReaders.current.set(itemId, position);
  const playingRef = useRef(playing); playingRef.current = playing;
  const session = useRef<ReturnType<typeof progressSession> | null>(null);
  useEffect(() => {
    if (!itemId) return;
    const element = video.current;
    const profileForSession = profileRef.current;
    const current = progressSession(itemId, () => positionReaders.current.get(itemId)?.() ?? element?.currentTime ?? 0, () => !playingRef.current, value => {
      if (profileRef.current !== profileForSession) return;
      const body = JSON.stringify(value);
      void apiFetch('/api/playback/progress', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: value.isStopped })
        .then(response => { if (value.isStopped && response.ok) window.dispatchEvent(new Event('homestream-progress-saved')); })
        .catch(() => { if (value.isStopped) navigator.sendBeacon?.('/api/v1/playback/progress', new Blob([body], { type: 'application/json' })); });
    }, observationRef.current);
    session.current = current;
    const timer = setInterval(() => { if (playingRef.current) current.report(); }, 10000);
    const stop = () => {
      const seconds = positionReaders.current.get(itemId)?.() ?? element?.currentTime ?? 0;
      if (seconds > 0 || playingRef.current) current.report(true);
    };
    window.addEventListener('pagehide', stop);
    return () => { clearInterval(timer); window.removeEventListener('pagehide', stop); stop(); if (session.current === current) session.current = null; positionReaders.current.delete(itemId); };
  }, [itemId, video]);
  return useCallback((stopped = false, ticks?: number) => session.current?.report(stopped, ticks), []);
}
