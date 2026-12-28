import { subtitleOptionLabel } from '@/player/subtitle-options';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { isIP } from 'node:net';
import { MediaItem } from '@/types';

export function getBackendUrl(): string {
  return process.env.HOMESTREAM_BACKEND_URL || 'http://127.0.0.1:3001';
}

function sanitizeForwardedFor(raw: string | null): string {
  if (!raw) return '0.0.0.0';
  const parts = raw.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0 || parts.some((p) => !isIP(p.replace(/^::ffff:/i, '')))) {
    return '0.0.0.0';
  }
  return parts.join(', ');
}

export async function getForwardedHeaders(): Promise<Record<string, string>> {
  const hdrs: Record<string, string> = {
    Accept: 'application/json',
    'x-forwarded-for': '0.0.0.0',
  };
  try {
    const headerList = await headers();
    // Always send x-forwarded-for so loopback calls to the backend never elevate to local admin.
    hdrs['x-forwarded-for'] = sanitizeForwardedFor(headerList.get('x-forwarded-for'));
    const proto = headerList.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
    if (proto === 'http' || proto === 'https') hdrs['x-forwarded-proto'] = proto;
    const origin = headerList.get('origin');
    if (origin) hdrs.origin = origin;
  } catch {}
  try {
    const cookieStore = await cookies();
    const cookieHeader = cookieStore.toString();
    if (cookieHeader) hdrs.Cookie = cookieHeader;
  } catch {}
  return hdrs;
}

export async function fetchTvAuth(): Promise<{
  requiresAuth: boolean;
  isLocalOrTailscale: boolean;
  isAuthenticated: boolean;
  user?: { id: string; name: string };
  canManageIntegrations?: boolean;
}> {
  try {
    const hdrs = await getForwardedHeaders();
    const res = await fetch(`${getBackendUrl()}/api/v1/auth`, {
      cache: 'no-store',
      headers: hdrs,
    });
    if (res.ok) {
      const data = await res.json();
      const isAuthenticated = Boolean(data.isAuthenticated);
      return {
        requiresAuth: Boolean(data.requiresAuth ?? !isAuthenticated),
        isLocalOrTailscale: Boolean(data.isLocalOrTailscale),
        isAuthenticated,
        user: data.user,
        canManageIntegrations: Boolean(data.canManageIntegrations),
      };
    }
    return {
      requiresAuth: true,
      isLocalOrTailscale: false,
      isAuthenticated: false,
      canManageIntegrations: false,
    };
  } catch {
    return {
      requiresAuth: true,
      isLocalOrTailscale: false,
      isAuthenticated: false,
      canManageIntegrations: false,
    };
  }
}

export async function requireTvAuth() {
  const auth = await fetchTvAuth();
  if (auth.requiresAuth && !auth.isAuthenticated) {
    redirect('/tv/login');
  }
  return auth;
}

export async function fetchTvProfiles(): Promise<{
  profiles: Array<{ id: string; name: string; avatarColor?: string; avatarBg?: string; initials?: string }>;
  activeProfileId?: string;
  needsSetup?: boolean;
  canSwitchProfile: boolean;
  isExternal: boolean;
}> {
  try {
    const hdrs = await getForwardedHeaders();
    const res = await fetch(`${getBackendUrl()}/api/v1/profiles`, {
      cache: 'no-store',
      headers: hdrs,
    });
    if (!res.ok) return { profiles: [], needsSetup: false, canSwitchProfile: false, isExternal: false };
    return await res.json();
  } catch {
    return { profiles: [], needsSetup: false, canSwitchProfile: false, isExternal: false };
  }
}

export async function fetchTvHome(): Promise<{
  hero?: MediaItem;
  continueWatching: MediaItem[];
  watchlist: MediaItem[];
  movies: MediaItem[];
  series: MediaItem[];
}> {
  try {
    const hdrs = await getForwardedHeaders();
    const [res, wlRes] = await Promise.all([
      fetch(`${getBackendUrl()}/api/v1/home`, { cache: 'no-store', headers: hdrs }),
      fetch(`${getBackendUrl()}/api/v1/watchlist`, { cache: 'no-store', headers: hdrs }).catch(() => null),
    ]);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const wlData = wlRes && wlRes.ok ? await wlRes.json().catch(() => ({})) : {};
    const watchlist: MediaItem[] = Array.isArray(wlData?.items)
      ? wlData.items.map((w: { itemId: string; title: string; type?: string; posterUrl?: string; year?: number }) => ({
          id: w.itemId,
          title: w.title,
          type: w.type === 'Series' ? 'Series' : 'Movie',
          posterUrl: w.posterUrl || '',
          year: w.year,
          overview: '',
          genres: [],
          source: 'native' as const,
          status: 'available' as const,
        }))
      : [];
    const continueWatching: MediaItem[] =
      data.continueWatching ||
      data.sections?.find((s: any) => s.id === 'continue-watching')?.items ||
      [];
    let movies: MediaItem[] = (
      data.sections?.find((s: any) => s.id === 'recent-movies' || s.id === 'latest-movies')?.items || []
    ).slice(0, 18);
    let series: MediaItem[] = (
      data.sections?.find((s: any) => s.id === 'recent-series' || s.id === 'latest-series')?.items || []
    ).slice(0, 18);
    if (!movies.length && data.sections) {
      for (const sec of data.sections) {
        const found = (sec.items || []).filter((i: any) => i.type === 'Movie' || i.type === 'movie');
        if (found.length) { movies = found.slice(0, 18); break; }
      }
    }
    if (!series.length && data.sections) {
      for (const sec of data.sections) {
        const found = (sec.items || []).filter((i: any) => i.type === 'Series' || i.type === 'tv');
        if (found.length) { series = found.slice(0, 18); break; }
      }
    }
    const hero: MediaItem | undefined = data.hero || data.heroItem || movies[0] || series[0];
    return { hero, continueWatching, watchlist, movies, series };
  } catch {
    const [movies, series] = await Promise.all([
      fetchTvLibrary('movies'),
      fetchTvLibrary('tv'),
    ]);
    return {
      hero: movies[0] || series[0],
      continueWatching: [],
      watchlist: [],
      movies: movies.slice(0, 18),
      series: series.slice(0, 18),
    };
  }
}

export async function fetchTvLibrary(type: 'movies' | 'tv'): Promise<MediaItem[]> {
  try {
    const hdrs = await getForwardedHeaders();
    const res = await fetch(`${getBackendUrl()}/api/v1/library/${type}`, {
      cache: 'no-store',
      headers: hdrs,
    });
    if (!res.ok) return [];
    const data = await res.json();
    return data.items || [];
  } catch {
    return [];
  }
}

export async function fetchTvMedia(id: string): Promise<any | null> {
  try {
    const hdrs = await getForwardedHeaders();
    const res = await fetch(`${getBackendUrl()}/api/v1/media/${encodeURIComponent(id)}`, {
      cache: 'no-store',
      headers: hdrs,
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data.item) {
      return {
        ...data.item,
        seasons: data.seasons || data.item.seasons,
        episodes: data.episodes || data.item.episodes || (data.seasons ? data.seasons.flatMap((s: any) => s.episodes || []) : []),
      };
    }
    return data;
  } catch {
    return null;
  }
}

export async function fetchTvSubtitles(itemId: string): Promise<Array<{ id: string; label: string; language: string; src: string; burnIn?: boolean }>> {
  try {
    const hdrs = await getForwardedHeaders();
    const res = await fetch(`${getBackendUrl()}/api/v1/subtitles?itemId=${encodeURIComponent(itemId)}`, {
      cache: 'no-store',
      headers: hdrs,
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.subtitles || []).filter((sub: any) => !sub.burnIn).map((sub: any, idx: number) => ({
      id: sub.id || String(idx),
      label: subtitleOptionLabel({ title: sub.title || sub.language || `Subtitle ${idx + 1}`, language: sub.language, isForced: sub.isForced }),
      language: sub.language || 'und',
      src: sub.src || `/api/v1/subtitles?itemId=${encodeURIComponent(itemId)}&index=${sub.index ?? idx}`,
    }));
  } catch {
    return [];
  }
}

export async function fetchTvMusic(q?: string): Promise<{
  albums: any[];
  total: number;
  configured: boolean;
}> {
  try {
    const hdrs = await getForwardedHeaders();
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    const res = await fetch(`${getBackendUrl()}/api/v1/music?${params.toString()}`, {
      cache: 'no-store',
      headers: hdrs,
    });
    if (!res.ok) return { albums: [], total: 0, configured: false };
    return await res.json();
  } catch {
    return { albums: [], total: 0, configured: false };
  }
}

export async function fetchTvMusicAlbum(albumId: string): Promise<{ album: any; tracks: any[] } | null> {
  try {
    const hdrs = await getForwardedHeaders();
    const res = await fetch(`${getBackendUrl()}/api/v1/music/album?albumId=${encodeURIComponent(albumId)}`, {
      cache: 'no-store',
      headers: hdrs,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchTvMusicPlaylists(): Promise<any[]> {
  try {
    const hdrs = await getForwardedHeaders();
    const res = await fetch(`${getBackendUrl()}/api/v1/music/playlists`, {
      cache: 'no-store',
      headers: hdrs,
    });
    if (!res.ok) return [];
    const data = await res.json();
    return data.playlists || [];
  } catch {
    return [];
  }
}

export async function fetchTvMusicPlaylist(playlistId: string): Promise<{ playlist: any; tracks: any[] } | null> {
  try {
    const hdrs = await getForwardedHeaders();
    const res = await fetch(`${getBackendUrl()}/api/v1/music/playlist?playlistId=${encodeURIComponent(playlistId)}`, {
      cache: 'no-store',
      headers: hdrs,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchTvDiscover(q?: string): Promise<MediaItem[]> {
  try {
    const hdrs = await getForwardedHeaders();
    const url = q
      ? `${getBackendUrl()}/api/v1/search?q=${encodeURIComponent(q)}`
      : `${getBackendUrl()}/api/v1/categories/requests`;
    const res = await fetch(url, {
      cache: 'no-store',
      headers: hdrs,
    });
    if (!res.ok) return [];
    const data = await res.json();
    if (data.results) return data.results;
    if (data.items) return data.items;
    if (data.sections) {
      return data.sections.flatMap((s: any) => s.items || []);
    }
    return [];
  } catch {
    return [];
  }
}

export async function fetchTvRequested(): Promise<{ requested: any[]; downloads: any[] }> {
  try {
    const hdrs = await getForwardedHeaders();
    const [reqRes, dlRes] = await Promise.all([
      fetch(`${getBackendUrl()}/api/v1/requested`, { cache: 'no-store', headers: hdrs }).catch(() => null),
      fetch(`${getBackendUrl()}/api/v1/downloads`, { cache: 'no-store', headers: hdrs }).catch(() => null),
    ]);
    const reqData = reqRes && reqRes.ok ? await reqRes.json() : { items: [] };
    const dlData = dlRes && dlRes.ok ? await dlRes.json() : { items: [] };
    return {
      requested: reqData.items || reqData.requested || [],
      downloads: dlData.items || [],
    };
  } catch {
    return { requested: [], downloads: [] };
  }
}

export interface TvYouTubeResponse {
  hero: any | null;
  sections: Array<{ id: string; title: string; items: any[] }>;
  items: any[];
}

export async function fetchTvYouTube(tab = 'home', q = ''): Promise<TvYouTubeResponse> {
  try {
    const hdrs = await getForwardedHeaders();
    let url = `${getBackendUrl()}/api/v1/youtube/recommendations`;
    if (q) url = `${getBackendUrl()}/api/v1/youtube/search?q=${encodeURIComponent(q)}`;
    else if (tab === 'archive') url = `${getBackendUrl()}/api/v1/youtube/archive`;
    else if (tab === 'subscriptions') url = `${getBackendUrl()}/api/v1/youtube/subscriptions`;

    const res = await fetch(url, { cache: 'no-store', headers: hdrs });
    if (!res.ok) return { hero: null, sections: [], items: [] };
    const data = await res.json();

    if (Array.isArray(data.sections)) {
      const allItems: any[] = [];
      const seen = new Set<string>();
      if (data.hero?.id) {
        allItems.push(data.hero);
        seen.add(data.hero.id);
      }
      for (const s of data.sections) {
        for (const it of (s.items || [])) {
          if (!seen.has(it.id)) {
            seen.add(it.id);
            allItems.push(it);
          }
        }
      }
      return {
        hero: data.hero || null,
        sections: data.sections || [],
        items: allItems,
      };
    }

    const rawList = data.results || data.items || data.subscriptions || data.videos || [];
    return {
      hero: null,
      sections: [],
      items: Array.isArray(rawList) ? rawList : [],
    };
  } catch {
    return { hero: null, sections: [], items: [] };
  }
}
