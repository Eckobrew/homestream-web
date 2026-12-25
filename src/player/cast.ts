import { createClientId } from '@/lib/client-id';
/** Cast SDK interaction is kept behind this narrow adapter for testable subtitle selection. */
export function selectCastSubtitles(sdk: { createRequest(ids: number[]): unknown; editTracks(request: unknown, success: () => void, failure: () => void): void }, index: number) {
  sdk.editTracks(sdk.createRequest(index < 0 ? [] : [index + 1]), () => {}, () => {});
}

/** Keep IDs stable when bitmap tracks are omitted from the receiver's text list. */
export function castTextTracks<T extends { id: string; src: string; burnIn?: boolean }>(tracks: T[]) {
  return tracks.flatMap((track, index) => track.burnIn || !track.src ? [] : [{ ...track, castTrackId: index + 1 }]);
}

export function activeCastSubtitleIds(tracks: Array<{ id: string; src: string; burnIn?: boolean }>, selectedId: string | null): number[] {
  return castTextTracks(tracks).filter(track => track.id === selectedId).map(track => track.castTrackId);
}

export const CAST_NAMESPACE = 'urn:x-cast:uk.eckonet.homestream';
export const DEFAULT_RECEIVER_ID = 'CC1AD845';

export function castReceiverId(configured = process.env.NEXT_PUBLIC_CAST_RECEIVER_APP_ID) {
  return configured && /^[a-f\d]{8}$/i.test(configured) ? configured.toUpperCase() : DEFAULT_RECEIVER_ID;
}

type CapabilitySession = {
  addMessageListener(namespace: string, listener: (namespace: string, message: string) => void): void;
  removeMessageListener(namespace: string, listener: (namespace: string, message: string) => void): void;
  sendMessage(namespace: string, message: object): Promise<unknown>;
};

export function requestCastCapabilities(session: CapabilitySession): Promise<{ video: string; audioCodecs?: string } | undefined> {
  return new Promise(resolve => {
    const requestId = createClientId();
    const finish = (capabilities?: { video: string; audioCodecs?: string }) => {
      clearTimeout(timer);
      try { session.removeMessageListener(CAST_NAMESPACE, receive); } catch { /* Session already ended. */ }
      resolve(capabilities);
    };
    function receive(_namespace: string, message: string) {
      try {
        const data = JSON.parse(message);
        if (data.type === 'capabilities' && data.requestId === requestId && Array.isArray(data.video)) {
          finish(data.video.length > 0 && data.video.length <= 5 ? {
            video: JSON.stringify(data.video),
            audioCodecs: Array.isArray(data.audio) && data.audio.length <= 8
              ? data.audio.filter((codec: unknown) => ['aac', 'mp3', 'opus', 'vorbis', 'flac', 'ac3', 'eac3'].includes(String(codec))).join(',') : undefined,
          } : undefined);
        }
      } catch { /* Ignore unrelated receiver messages. */ }
    }
    const timer = setTimeout(finish, 1200);
    try {
      session.addMessageListener(CAST_NAMESPACE, receive);
      void session.sendMessage(CAST_NAMESPACE, { type: 'capabilities-request', requestId }).catch(() => finish());
    } catch {
      finish();
    }
  });
}


export function castStartupState(pending: { attempt: number; deadline: number }, media: unknown, now = Date.now()) {
  const status = media as { media?: { customData?: { attempt?: number } }; playerState?: string; idleReason?: string } | null;
  const matches = status?.media?.customData?.attempt === pending.attempt;
  if (matches && (status.playerState === 'PLAYING' || status.playerState === 'PAUSED')) return 'ready';
  if (now >= pending.deadline || (matches && status.playerState === 'IDLE' && status.idleReason === 'ERROR')) return 'failed';
  return 'pending';
}

type CastMessageSession = {
  sendMessage?(namespace: string, message: object): Promise<unknown>;
};

export function sendCastIdle(session: CastMessageSession | null | undefined, items: Array<{ title: string; backdropUrl?: string; posterUrl?: string }>) {
  if (castReceiverId() === DEFAULT_RECEIVER_ID) return;
  try {
    const slides = items
      .filter((item) => item.backdropUrl || item.posterUrl)
      .slice(0, 5)
      .map((item) => ({
        title: item.title || '',
        artwork: new URL(item.backdropUrl || item.posterUrl || '', window.location.href).href,
      }));
    if (slides.length > 0 && session?.sendMessage) {
      void session.sendMessage(CAST_NAMESPACE, { type: 'idle', items: slides }).catch(() => {});
    }
  } catch {
    /* Ignore cast session idle message errors */
  }
}

export function clearCastIdle(session: CastMessageSession | null | undefined) {
  if (castReceiverId() === DEFAULT_RECEIVER_ID) return;
  try {
    if (session?.sendMessage) {
      void session.sendMessage(CAST_NAMESPACE, { type: 'idle', items: [] }).catch(() => {});
    }
  } catch {
    /* Ignore cast session idle message errors */
  }
}
