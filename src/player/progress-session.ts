export interface Progress { playbackSessionId?: string; sessionId?: string; recommendation?: { id: string; rowId: string; artwork?: string }; itemId: string; positionTicks: number; isPaused: boolean; isStopped: boolean; recordedAt: number; }
/** Bind a progress sender to one item so episode switches cannot reuse its identity. */
export function progressSession(itemId: string, position: () => number, paused: () => boolean, send: (value: Progress) => void, observation?: Pick<Progress, 'sessionId' | 'recommendation' | 'playbackSessionId'>) {
  let stopped = false;
  return {
    report(isStopped = false, ticks?: number) {
      if (stopped) return;
      const value = ticks ?? Math.round(position() * 10000000);
      if (!Number.isSafeInteger(value) || value < 0) return;
      send({ ...observation, itemId, positionTicks: value, isPaused: paused(), isStopped, recordedAt: Date.now() });
      if (isStopped) stopped = true;
    },
  };
}
