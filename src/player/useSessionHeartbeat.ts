'use client';

import { useEffect, useRef } from 'react';
import { apiFetch } from '@/api/client';

export interface SessionCommand {
  type: string;
  positionMs?: number;
  deltaMs?: number;
}

export interface SessionHeartbeatOptions {
  active: boolean;
  mediaId: string;
  mediaType: 'video' | 'music';
  title: string;
  subtitle?: string;
  artworkUrl?: string;
  deviceName?: string;
  deviceType?: string;
  isPlaying: boolean;
  positionMs: number;
  getPositionMs?: () => number;
  durationMs: number;
  canSeek?: boolean;
  canSkipNext?: boolean;
  canSkipPrev?: boolean;
  onCommand?: (command: SessionCommand) => void;
}

function getWebDeviceId(): string {
  if (typeof window === 'undefined') return 'web-ssr';
  const key = 'homestream-web-device-id';
  try {
    let id = localStorage.getItem(key);
    if (!id) {
      id = `web-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2)}`;
      localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return 'web-browser';
  }
}

export function useSessionHeartbeat(options: SessionHeartbeatOptions) {
  const latestRef = useRef(options);
  latestRef.current = options;
  const sendNowRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!options.active) return;

    let offLan = false;
    let interval: ReturnType<typeof setInterval> | null = null;
    let es: EventSource | null = null;
    const stopRemote = () => {
      if (offLan) return;
      offLan = true;
      if (interval) { clearInterval(interval); interval = null; }
      es?.close();
      es = null;
    };

    const seenIds = new Set<string>();
    const dispatchCommand = (cmd: SessionCommand & { id?: string }) => {
      if (!cmd || typeof cmd.type !== 'string') return;
      if (cmd.id) {
        if (seenIds.has(cmd.id)) return;
        seenIds.add(cmd.id);
        if (seenIds.size > 100) {
          const first = seenIds.values().next().value;
          if (first) seenIds.delete(first);
        }
      }
      latestRef.current.onCommand?.(cmd);
    };

    const sendHeartbeat = (isStopped = false) => {
      const current = latestRef.current;
      if (!isStopped && (!current.title || offLan)) return;
      const livePosition = current.getPositionMs ? current.getPositionMs() : current.positionMs;
      apiFetch('/api/v1/sessions/heartbeat', {
        method: 'POST',
        keepalive: isStopped,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId: getWebDeviceId(),
          deviceName: current.deviceName || 'Web Browser',
          deviceType: current.deviceType || 'web',
          mediaId: current.mediaId,
          mediaType: current.mediaType,
          title: current.title,
          subtitle: current.subtitle || '',
          artworkUrl: current.artworkUrl || '',
          isPlaying: isStopped ? false : current.isPlaying,
          positionMs: Math.max(0, Math.floor(livePosition || 0)),
          durationMs: Math.max(0, Math.floor(current.durationMs || 0)),
          canSeek: Boolean(current.canSeek),
          canSkipNext: Boolean(current.canSkipNext),
          canSkipPrev: Boolean(current.canSkipPrev),
          isStopped,
        }),
      })
        .then(async (res) => {
          if (res.status === 403) { stopRemote(); return; }
          if (!res.ok || isStopped) return;
          const data = await res.json().catch(() => null);
          if (data?.localNetwork === false) { stopRemote(); return; }
          if (Array.isArray(data?.commands)) {
            for (const cmd of data.commands) {
              dispatchCommand(cmd);
            }
          }
        })
        .catch(() => {});
    };

    sendNowRef.current = () => sendHeartbeat(false);
    sendHeartbeat(false);
    interval = setInterval(() => sendHeartbeat(false), 1500);

    if (typeof EventSource !== 'undefined') {
      try {
        es = new EventSource(`/api/v1/sessions/commands?deviceId=${encodeURIComponent(getWebDeviceId())}`);
        const handleEvent = (ev: MessageEvent) => {
          try {
            const parsed = JSON.parse(ev.data);
            const cmd = parsed?.command || parsed;
            if (cmd && typeof cmd.type === 'string') {
              dispatchCommand(cmd);
            }
          } catch {
            // Ignore malformed or heartbeat SSE payloads.
          }
        };
        es.addEventListener('command', handleEvent);
        es.onmessage = handleEvent;
        es.onerror = () => {
          if (offLan) es?.close();
        };
      } catch {
        // Ignore EventSource errors when remote command stream is unavailable.
      }
    }

    return () => {
      sendNowRef.current = null;
      if (interval) clearInterval(interval);
      es?.close();
      sendHeartbeat(true);
    };
  }, [options.active]);

  useEffect(() => {
    if (options.active && options.title) {
      sendNowRef.current?.();
    }
  }, [options.active, options.mediaId, options.mediaType, options.title]);
}
