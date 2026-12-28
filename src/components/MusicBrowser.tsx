'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { apiFetch } from '@/api/client';
import type { MusicAlbum, MusicTrack, MusicResponse, MusicAlbumResponse, Playlist, PlaylistTrack, PlaylistDetailResponse } from '@/types';
import { useProfile } from '@/context/ProfileContext';
import {
  Music2,
  Play,
  Download,
  Loader2,
  X,
  Search,
  Check,
  Plus,
  Trash2,
  ArrowLeft,
  Clock,
  Shuffle,
  RefreshCw,
  Upload,
  FileSpreadsheet,
} from 'lucide-react';

const musicDownloadButton = "inline-flex items-center gap-2 rounded-full border border-neutral-600 px-4 py-2 text-xs font-bold text-neutral-300 transition hover:border-neutral-400 hover:text-white";

const importLabels = {
  queued: 'queued', searching: 'searching', downloading: 'downloading',
  importing: 'importing', ready: 'ready', failed: 'failed',
} as const;
type ImportStatus = Record<keyof typeof importLabels, number>;

interface MusicBrowserProps {
  onPlay: (tracks: MusicTrack[], index: number) => void;
  onAdmin?: () => void;
  activeProfileId?: string;
  onBackToHome?: () => void;
  activeTab?: 'albums' | 'artists' | 'songs' | 'playlists';
  onTabChange?: (tab: 'albums' | 'artists' | 'songs' | 'playlists') => void;
}

export function MusicBrowser({
  onPlay,
  onAdmin,
  activeProfileId,
  onBackToHome,
  activeTab,
  onTabChange,
}: MusicBrowserProps) {
  const { activeProfile } = useProfile();
  const currentProfileId = activeProfileId || activeProfile?.id;
  const kids = Boolean(activeProfile?.isKids);

  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [albums, setAlbums] = useState<MusicAlbum[]>([]);
  const [selected, setSelected] = useState<MusicAlbumResponse | null>(null);
  const [selectedSource, setSelectedSource] = useState<'quick' | 'grid'>('grid');
  const [selectedArtist, setSelectedArtist] = useState<string | null>(null);
  const [category, setCategory] = useState<'albums' | 'artists' | 'songs' | 'playlists'>(activeTab || 'albums');

  useEffect(() => {
    if (activeTab && activeTab !== category) {
      setCategory(activeTab);
    }
  }, [activeTab]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sec = new URLSearchParams(window.location.search).get('section');
    if (sec && ['albums', 'artists', 'songs', 'playlists'].includes(sec)) {
      setCategory(sec as 'albums' | 'artists' | 'songs' | 'playlists');
    }
  }, []);

  useEffect(() => {
    onTabChange?.(category);
    if (typeof window !== 'undefined' && window.location.pathname === '/music') {
      const url = new URL(window.location.href);
      if (url.searchParams.get('section') !== category) {
        url.searchParams.set('section', category);
        window.history.replaceState(null, '', url.toString());
      }
    }
  }, [category, onTabChange]);
  const [librarySongs, setLibrarySongs] = useState<MusicTrack[]>([]);
  const [songsLoading, setSongsLoading] = useState(false);
  const [songSort, setSongSort] = useState<'title' | 'artist' | 'album' | 'recent'>('title');
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [selectedPlaylist, setSelectedPlaylist] = useState<PlaylistDetailResponse | null>(null);
  const [showNewPlaylistForm, setShowNewPlaylistForm] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [newPlaylistMoodPrompt, setNewPlaylistMoodPrompt] = useState('');
  const [availableMoods, setAvailableMoods] = useState<string[]>([]);
  const [activeMood, setActiveMood] = useState('');
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [trackToPlaylist, setTrackToPlaylist] = useState<{ id: string; title: string; artist?: string } | null>(null);
  const [addingToPlaylistId, setAddingToPlaylistId] = useState('');
  const [showImportModal, setShowImportModal] = useState(false);
  const [importMode, setImportMode] = useState<'spotify' | 'exportify'>('spotify');
  const [selectedFile, setSelectedFile] = useState<{ name: string; isZip: boolean; data: string } | null>(null);
  const [importUrls, setImportUrls] = useState('');
  const [importing, setImporting] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [reload, setReload] = useState(0);

  const [importStatus, setImportStatus] = useState<ImportStatus | null>(null);
  const albumPanelRef = useRef<HTMLElement>(null);
  const artistPanelRef = useRef<HTMLDivElement>(null);
  const playlistPanelRef = useRef<HTMLElement>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playlistsAbortRef = useRef<AbortController | null>(null);
  const flashNotice = useCallback((msg: string, ms = 3000) => {
    setNotice(msg);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => {
      noticeTimerRef.current = null;
      setNotice('');
    }, ms);
  }, []);
  useEffect(() => () => {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    playlistsAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (!selected?.album.id) return;
    const frame = requestAnimationFrame(() => {
      albumPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [selected?.album.id]);

  useEffect(() => {
    if (!selectedArtist) return;
    const frame = requestAnimationFrame(() => {
      artistPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedArtist]);

  useEffect(() => {
    if (!selectedPlaylist?.playlist.id) return;
    const frame = requestAnimationFrame(() => {
      playlistPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedPlaylist?.playlist.id]);
  useEffect(() => {
    setImportStatus(null);
    if (kids) return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (currentProfileId) params.set('userId', currentProfileId);
    let next: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const response = await apiFetch(`/api/music/import-status?${params}`, { signal: controller.signal });
        if (response.ok) setImportStatus(await response.json());
      } catch {
        // Try again on the next poll.
      } finally {
        if (!controller.signal.aborted) next = setTimeout(refresh, 8000);
      }
    };
    void refresh();
    return () => { controller.abort(); clearTimeout(next); };
  }, [currentProfileId, kids, reload]);

  function downloadUrl(scope: Record<string, string> = {}) {
    const params = new URLSearchParams(scope);
    if (currentProfileId) params.set('userId', currentProfileId);
    return `/api/v1/music/download?${params}`;
  }

  // Greeting based on current time
  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 18) return 'Good afternoon';
    return 'Good evening';
  }, []);

  useEffect(() => {
    if (kids) {
      setAlbums([]);
      return;
    }
    const c = new AbortController();
    setLoading(true);
    setError('');

    const params = new URLSearchParams({
      offset: String(offset),
    });
    if (q.trim()) params.set('q', q.trim());
    if (activeMood) params.set('mood', activeMood);
    if (currentProfileId) params.set('userId', currentProfileId);

    const timer = setTimeout(
      () => {
        apiFetch(`/api/music?${params.toString()}`, { signal: c.signal })
          .then(async (r) => {
            if (!r.ok) {
              const data = await r.json().catch(() => ({}));
              throw new Error(data.error || 'Music is unavailable');
            }
            return r.json() as Promise<MusicResponse>;
          })
          .then((d) => {
            setAlbums((previous) =>
              offset ? Array.from(new Map([...previous, ...d.albums].map((a) => [a.id, a])).values()) : d.albums
            );
            setTotal(d.total);
            setConfigured(d.configured);
            if (Array.isArray(d.availableMoods)) setAvailableMoods(d.availableMoods);
          })
          .catch((e) => {
            if (!c.signal.aborted) setError(e.message);
          })
          .finally(() => {
            if (!c.signal.aborted) setLoading(false);
          });
      },
      q ? 350 : 0
    );

    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [q, activeMood, reload, kids, offset, currentProfileId]);

  useEffect(() => {
    setSelected(null);
    setSelectedPlaylist(null);
    setNotice('');
  }, [currentProfileId]);

  const fetchPlaylists = useCallback(async () => {
    playlistsAbortRef.current?.abort();
    if (kids) return;
    const controller = new AbortController();
    playlistsAbortRef.current = controller;
    try {
      const params = new URLSearchParams();
      if (currentProfileId) params.set('userId', currentProfileId);
      const r = await apiFetch(`/api/music/playlists?${params.toString()}`, { signal: controller.signal });
      if (!r.ok || controller.signal.aborted) return;
      const data = await r.json().catch(() => null);
      if (data && !controller.signal.aborted) setPlaylists(data.playlists || []);
    } catch {}
  }, [kids, currentProfileId]);

  useEffect(() => {
    fetchPlaylists();
  }, [fetchPlaylists, reload]);

  function openPlaylistPicker(e: React.MouseEvent, track: { id: string; title: string; artist?: string }) {
    e.stopPropagation();
    if (!playlists.length) void fetchPlaylists();
    setTrackToPlaylist(track);
  }

  function renderAddToPlaylistButton(track: { id: string; title: string; artist?: string }) {
    return (
      <button
        type="button"
        onClick={(e) => openPlaylistPicker(e, track)}
        aria-label="Add to playlist"
        title="Add to playlist"
        className="p-3 text-neutral-400 hover:text-[#1DB954] transition"
      >
        <Plus size={16} />
      </button>
    );
  }

  async function createCustomPlaylist(name: string, moodPrompt?: string): Promise<Playlist | null> {
    const trimmed = name.trim();
    if (!trimmed) return null;
    setCreatingPlaylist(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (currentProfileId) params.set('userId', currentProfileId);
      const payload: Record<string, string> = { name: trimmed };
      if (moodPrompt?.trim()) payload.moodPrompt = moodPrompt.trim();
      const r = await apiFetch(`/api/music/playlists${params.size ? `?${params.toString()}` : ''}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || 'Failed to create playlist');
      await fetchPlaylists();
      return (data.playlist as Playlist) || null;
    } catch (e: any) {
      setError(e.message || 'Failed to create playlist');
      return null;
    } finally {
      setCreatingPlaylist(false);
    }
  }

  async function handleCreatePlaylist(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const created = await createCustomPlaylist(newPlaylistName, newPlaylistMoodPrompt);
    if (!created) return;
    setNewPlaylistName('');
    setNewPlaylistMoodPrompt('');
    setShowNewPlaylistForm(false);
    flashNotice(`Created playlist "${created.name}"`, 3000);
  }

  async function handleAddTrackToPlaylist(playlistId: string, trackId: string) {
    setAddingToPlaylistId(playlistId);
    setError('');
    try {
      const params = new URLSearchParams();
      if (currentProfileId) params.set('userId', currentProfileId);
      const r = await apiFetch(`/api/music/playlist/track${params.size ? `?${params.toString()}` : ''}`, {
        method: 'POST',
        body: JSON.stringify({ playlistId, trackId }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || data.success === false) throw new Error(data.error || 'Failed to add track to playlist');
      flashNotice('Added track to playlist', 3000);
      setTrackToPlaylist(null);
      void fetchPlaylists();
      if (selectedPlaylist?.playlist.id === playlistId) {
        void openPlaylist(playlistId);
      }
    } catch (e: any) {
      setError(e.message || 'Failed to add track to playlist');
    } finally {
      setAddingToPlaylistId('');
    }
  }

  async function handleRemoveTrackFromPlaylist(playlistId: string, playlistTrackId: string) {
    setBusy(playlistTrackId);
    setError('');
    try {
      const params = new URLSearchParams({ playlistId, trackId: playlistTrackId });
      if (currentProfileId) params.set('userId', currentProfileId);
      const r = await apiFetch(`/api/music/playlist/track?${params.toString()}`, { method: 'DELETE' });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || data.success === false) throw new Error(data.error || 'Failed to remove track');
      flashNotice('Track removed from playlist', 3000);
      await openPlaylist(playlistId);
      void fetchPlaylists();
    } catch (e: any) {
      setError(e.message || 'Failed to remove track');
    } finally {
      setBusy('');
    }
  }

  async function openPlaylist(playlistId: string) {
    setBusy(playlistId);
    setError('');
    try {
      const params = new URLSearchParams({ playlistId });
      if (currentProfileId) params.set('userId', currentProfileId);
      const r = await apiFetch(`/api/music/playlist?${params.toString()}`);
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Playlist unavailable');
      setSelectedPlaylist(d);
    } catch (e: any) {
      setError(e.message || 'Playlist unavailable');
    } finally {
      setBusy('');
    }
  }

  async function handleDeletePlaylist(playlistId: string) {
    if (!confirm('Are you sure you want to delete this playlist? Downloaded music tracks will remain in your library.')) return;
    setBusy(playlistId);
    setError('');
    try {
      const params = new URLSearchParams({ playlistId });
      if (currentProfileId) params.set('userId', currentProfileId);
      const r = await apiFetch(`/api/music/playlist?${params.toString()}`, { method: 'DELETE' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Failed to delete playlist');
      flashNotice('Playlist deleted', 3000);
      setSelectedPlaylist(null);
      fetchPlaylists();
    } catch (e: any) {
      setError(e.message || 'Failed to delete playlist');
    } finally {
      setBusy('');
    }
  }

  async function handleImportPlaylists(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (importMode === 'spotify' && !importUrls.trim()) return;
    if (importMode === 'exportify' && !selectedFile && !importUrls.trim()) return;

    setImporting(true);
    setError('');
    try {
      const params = currentProfileId ? `?userId=${encodeURIComponent(currentProfileId)}` : '';
      let payload: any = {};

      if (importMode === 'exportify') {
        if (selectedFile) {
          if (selectedFile.isZip) {
            payload = { zipBase64: selectedFile.data };
          } else {
            payload = { csv: selectedFile.data, playlistName: selectedFile.name };
          }
        } else {
          payload = { csv: importUrls.trim(), playlistName: 'Exportify Playlist' };
        }
      } else {
        payload = { urls: importUrls.trim() };
      }

      const r = await apiFetch(`/api/music/playlists/import${params}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Import failed');
      flashNotice(d.message || 'Playlists queued for download!', 5000);
      setShowImportModal(false);
      setImportUrls('');
      setSelectedFile(null);
      setCategory('playlists');
      fetchPlaylists();
    } catch (e: any) {
      setError(e.message || 'Failed importing playlists');
    } finally {
      setImporting(false);
    }
  }

  function playPlaylistTracks(tracks: PlaylistTrack[], startIndex = 0) {
    const readyTracks = tracks.filter((t) => t.status === 'completed' && t.streamUrl);
    if (!readyTracks.length) {
      setNotice('No downloaded tracks ready to play yet (slskd is searching/downloading in background)');
      setTimeout(() => setNotice(''), 4000);
      return;
    }
    const targetTrack = tracks[startIndex];
    const readyIdx = targetTrack && targetTrack.status === 'completed'
      ? Math.max(0, readyTracks.findIndex((t) => t.id === targetTrack.id))
      : 0;

    const playable: MusicTrack[] = readyTracks.map((t) => ({
      id: t.trackId || t.id,
      title: t.title,
      artist: t.artist,
      album: t.album,
      trackNumber: t.position + 1,
      discNumber: 1,
      durationSeconds: t.durationSeconds,
      streamUrl: t.streamUrl || '',
      coverUrl: t.coverUrl,
    }));

    onPlay(playable, readyIdx);
  }

  const artistGroups = useMemo(() => {
    const map = new Map<string, { artist: string; albums: MusicAlbum[]; coverUrl?: string }>();
    for (const album of albums) {
      const name = (album.artist || 'Unknown Artist').trim() || 'Unknown Artist';
      const key = name.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.albums.push(album);
        if (!existing.coverUrl && album.coverUrl) existing.coverUrl = album.coverUrl;
      } else {
        map.set(key, { artist: name, albums: [album], coverUrl: album.coverUrl });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.artist.localeCompare(b.artist));
  }, [albums]);

  useEffect(() => {
    if (category !== 'songs') return;
    const inLib = albums.filter((a) => a.inLibrary);
    if (!inLib.length) {
      setLibrarySongs([]);
      return;
    }
    const controller = new AbortController();
    setSongsLoading(true);
    (async () => {
      try {
        const collected: MusicTrack[] = [];
        for (let i = 0; i < inLib.length; i += 6) {
          if (controller.signal.aborted) return;
          const chunk = inLib.slice(i, i + 6);
          const results = await Promise.all(
            chunk.map(async (album) => {
              const params = new URLSearchParams({ albumId: album.id });
              if (currentProfileId) params.set('userId', currentProfileId);
              const r = await apiFetch(`/api/music/album?${params.toString()}`, { signal: controller.signal });
              if (!r.ok) return [] as MusicTrack[];
              const d: MusicAlbumResponse = await r.json();
              return (d.tracks || []).map((t) => ({
                ...t,
                album: t.album || album.title,
                coverUrl: t.coverUrl || album.coverUrl,
              }));
            })
          );
          collected.push(...results.flat());
        }
        if (!controller.signal.aborted) {
          setLibrarySongs(collected);
        }
      } catch {
        // Keep previously loaded tracks if transient failure
      } finally {
        if (!controller.signal.aborted) setSongsLoading(false);
      }
    })();
    return () => {
      controller.abort();
    };
  }, [category, albums, currentProfileId]);

  const sortedSongs = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const filtered = needle
      ? librarySongs.filter((t) =>
          [t.title, t.artist, t.album].some((v) => v?.toLowerCase().includes(needle))
        )
      : librarySongs.slice();
    if (songSort === 'recent') return filtered;
    return filtered.sort((a, b) => {
      if (songSort === 'artist') {
        const cmp = (a.artist || '').localeCompare(b.artist || '');
        return cmp !== 0 ? cmp : (a.title || '').localeCompare(b.title || '');
      }
      if (songSort === 'album') {
        const cmp = (a.album || '').localeCompare(b.album || '');
        if (cmp !== 0) return cmp;
        return (a.trackNumber || 0) - (b.trackNumber || 0) || (a.title || '').localeCompare(b.title || '');
      }
      return (a.title || '').localeCompare(b.title || '');
    });
  }, [librarySongs, q, songSort]);

  function handleShuffleAllSongs() {
    if (!sortedSongs.length) return;
    const copy = [...sortedSongs];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    onPlay(copy, 0);
  }

  async function openAlbum(album: MusicAlbum, source: 'quick' | 'grid' = 'grid') {
    setBusy(album.id);
    setError('');
    try {
      const params = new URLSearchParams({ albumId: album.id });
      if (currentProfileId) params.set('userId', currentProfileId);
      const r = await apiFetch(`/api/music/album?${params.toString()}`);
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Album unavailable');
      setSelectedSource(source);
      setSelected(d);
    } catch (e: any) {
      setError(e.message || 'Album unavailable');
    } finally {
      setBusy('');
    }
  }

  async function handleAddOrRequest(album: MusicAlbum) {
    setBusy(album.id);
    setError('');
    try {
      const params = currentProfileId ? `?userId=${encodeURIComponent(currentProfileId)}` : '';
      const r = await apiFetch(`/api/music/request${params}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          musicbrainzId: album.id,
          albumId: album.id,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.error || 'Operation failed');
      flashNotice(d.message || 'Album added to your library!', 4000);

      // Update local state
      setAlbums((prev) =>
        prev.map((x) =>
          x.id === album.id ? { ...x, inLibrary: true, requested: false, isDownloaded: true } : x
        )
      );
      if (selected?.album.id === album.id) {
        setSelected({
          ...selected,
          album: { ...selected.album, inLibrary: true, requested: false, isDownloaded: true },
        });
      }
      setReload((x) => x + 1);
    } catch (e: any) {
      setError(e.message || 'Failed to add album');
    } finally {
      setBusy('');
    }
  }

  async function handleRemoveFromProfile(album: MusicAlbum) {
    setBusy(album.id);
    setError('');
    try {
      const params = new URLSearchParams({ albumId: album.id });
      if (currentProfileId) params.set('userId', currentProfileId);
      const r = await apiFetch(`/api/music/album?${params.toString()}`, {
        method: 'DELETE',
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.error || 'Failed to remove album');
      flashNotice('Removed from your music library', 3000);

      setAlbums((prev) => prev.filter((x) => x.id !== album.id));
      if (selected?.album.id === album.id) {
        setSelected({
          ...selected,
          album: { ...selected.album, inLibrary: false },
        });
      }
      setReload((x) => x + 1);
    } catch (e: any) {
      setError(e.message || 'Failed to remove album');
    } finally {
      setBusy('');
    }
  }

  if (kids) {
    return (
      <section className="px-4 md:px-12 py-12 text-neutral-400">
        Music Hub is unavailable in Kids mode.
      </section>
    );
  }

  // Top 6 albums for Spotify's iconic quick-access grid
  const quickAccessAlbums = albums.slice(0, 6);

  const renderSelectedAlbumPanel = () => {
    if (!selected) return null;
    return (
      <section ref={albumPanelRef} className="scroll-mt-24 rounded-2xl bg-gradient-to-b from-[#282828] to-[#181818] p-6 border border-neutral-800 shadow-2xl relative">
        <button
          onClick={() => setSelected(null)}
          className="absolute top-4 right-4 p-2 rounded-full bg-black/40 hover:bg-neutral-700 text-neutral-400 hover:text-white transition"
          title="Close"
        >
          <X size={20} />
        </button>

        <div className="flex flex-col sm:flex-row gap-6 items-start sm:items-end">
          <div className="w-40 h-40 sm:w-52 sm:h-52 flex-shrink-0 bg-neutral-900 rounded-lg overflow-hidden shadow-2xl">
            {selected.album.coverUrl ? (
              <img
                src={selected.album.coverUrl}
                alt={selected.album.title}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <Music2 size={64} className="text-neutral-600" />
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-2">
            <span className="text-[11px] uppercase tracking-widest font-bold text-neutral-400">
              Album
            </span>
            <h2 className="text-2xl sm:text-4xl font-extrabold text-white tracking-tight">
              {selected.album.title}
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-sm text-neutral-300 font-medium">
              <span className="font-bold text-white">{selected.album.artist}</span>
              {selected.album.year && <span>• {selected.album.year}</span>}
              <span>• {selected.tracks.length} songs</span>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-3">
              {selected.tracks.length > 0 && (
                <button
                  onClick={() => onPlay(selected.tracks, 0)}
                  className="w-14 h-14 rounded-full bg-[#1DB954] hover:bg-[#1ed760] hover:scale-105 text-black shadow-xl flex items-center justify-center transition"
                  title="Play Album"
                >
                  <Play size={24} className="fill-black ml-1" />
                </button>
              )}

              {selected.album.inLibrary && selected.tracks.length > 0 && (
                <a href={downloadUrl({ albumId: selected.album.id })} download
                  className={musicDownloadButton}>
                  <Download size={16} /> Download ZIP
                </a>
              )}
              {selected.album.inLibrary ? (
                <button
                  onClick={() => handleRemoveFromProfile(selected.album)}
                  className="flex items-center gap-2 px-4 py-2 rounded-full border border-neutral-600 hover:border-red-500 hover:text-red-400 text-neutral-300 text-xs font-bold transition"
                  title="Remove from your profile library"
                >
                  <Check size={16} className="text-[#1DB954]" />
                  <span>In Library</span>
                </button>
              ) : selected.album.isDownloaded ? (
                <button
                  onClick={() => handleAddOrRequest(selected.album)}
                  className="flex items-center gap-2 px-4 py-2 rounded-full bg-[#1DB954] hover:bg-[#1ed760] text-black text-xs font-bold transition shadow"
                >
                  <Plus size={16} />
                  <span>Add to Library (Instant)</span>
                </button>
              ) : (
                <button
                  onClick={() => handleAddOrRequest(selected.album)}
                  disabled={Boolean(busy) || selected.album.requested}
                  className="flex items-center gap-2 px-4 py-2 rounded-full bg-white hover:bg-neutral-200 text-black text-xs font-bold transition disabled:opacity-50"
                >
                  <Download size={16} />
                  <span>{selected.album.requested ? 'Requested' : 'Download Album'}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Tracklist Table */}
        {selected.tracks.length > 0 ? (
          <div className="mt-8">
            <div className="grid grid-cols-[36px_1fr_60px] px-3 py-2 border-b border-neutral-800 text-xs font-bold text-neutral-400 uppercase tracking-wider">
              <span>#</span>
              <span>Title</span>
              <span className="flex justify-end">
                <Clock size={14} />
              </span>
            </div>

            <div className="divide-y divide-neutral-800/40 mt-1">
              {selected.tracks.map((track, i) => (
                <div key={track.id} className="flex items-center gap-2">
                  <button
                    onClick={() => onPlay(selected.tracks, i)}
                    className="group grid grid-cols-[36px_1fr_60px] items-center px-3 py-2.5 rounded-md hover:bg-white/10 cursor-pointer transition w-full text-left"
                  >
                    <span className="text-sm text-neutral-400 group-hover:hidden">
                      {track.trackNumber || i + 1}
                    </span>
                    <span className="hidden group-hover:flex items-center text-white">
                      <Play size={14} className="fill-white" />
                    </span>

                    <div className="min-w-0 pr-4">
                      <p className="text-sm font-semibold text-white group-hover:text-[#1DB954] truncate">
                        {track.title}
                      </p>
                      <p className="text-xs text-neutral-400 truncate">{track.artist}</p>
                    </div>

                    <span className="text-xs text-neutral-400 text-right">
                      {track.durationSeconds
                        ? `${Math.floor(track.durationSeconds / 60)}:${String(
                            Math.floor(track.durationSeconds % 60)
                          ).padStart(2, '0')}`
                        : '--:--'}
                    </span>
                  </button>
                  {selected.album.inLibrary && (
                    <>
                      {renderAddToPlaylistButton({
                        id: track.id,
                        title: track.title,
                        artist: track.artist || selected.album.artist,
                      })}
                      <a href={downloadUrl({ trackId: track.id })} download aria-label={`Download ${track.title}`}
                        title="Download track" className="p-3 text-neutral-400 hover:text-white">
                        <Download size={16} />
                      </a>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="mt-8 py-6 text-center text-neutral-400">
            <p>This album has not been downloaded to the server yet.</p>
            <button
              onClick={() => handleAddOrRequest(selected.album)}
              className="mt-3 px-5 py-2 rounded-full bg-[#1DB954] hover:bg-[#1ed760] text-black font-bold text-xs transition"
            >
              Download with slskd
            </button>
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="bg-[#121212] min-h-screen text-white pb-32">
      {/* Spotify Top Header */}
      <header className="px-4 md:px-12 pt-4 pb-6 bg-gradient-to-b from-emerald-950/40 via-[#121212]/80 to-[#121212]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            {onBackToHome && (
              <button
                onClick={onBackToHome}
                className="p-2 rounded-full bg-black/40 hover:bg-neutral-800 text-neutral-300 hover:text-white transition"
                title="Back to Home"
              >
                <ArrowLeft size={20} />
              </button>
            )}
            <div>
              <div className="flex items-center space-x-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#1DB954] animate-pulse" />
                <span className="text-[11px] font-bold uppercase tracking-widest text-[#1DB954]">
                  Music Hub
                </span>
                {activeProfile?.name && (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-neutral-800 text-neutral-300 font-medium">
                    {activeProfile.name}&apos;s Collection
                  </span>
                )}
              </div>
              <h1 className="text-2xl md:text-3xl font-extrabold mt-1">
                {q ? 'Search Music' : `${greeting}, ${activeProfile?.name || 'Listener'}`}
              </h1>
            </div>
          </div>

          {/* Search Box */}
          <div className="relative w-full sm:w-80">
            <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input
              type="text"
              aria-label="Search music"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setOffset(0);
                setSelected(null);
              }}
              placeholder="What do you want to play?"
              className="w-full bg-[#242424] hover:bg-[#2a2a2a] focus:bg-[#2a2a2a] focus:ring-2 focus:ring-[#1DB954] focus:outline-none rounded-full py-2.5 pl-10 pr-10 text-sm text-white placeholder-neutral-400 transition"
            />
            {q && (
              <button
                onClick={() => {
                  setQ('');
                  setOffset(0);
                }}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white"
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>

        {/* Notice Banner */}
        {notice && (
          <div className="mt-4 p-3 rounded-lg bg-[#1DB954]/20 border border-[#1DB954]/40 text-[#1DB954] flex items-center gap-2 text-sm font-semibold">
            <Check size={18} />
            <span>{notice}</span>
          </div>
        )}

        {/* Error Banner */}
        {error && (
          <div className="mt-4 p-3 rounded-lg bg-red-950/40 border border-red-800 text-red-300 flex items-center justify-between text-sm">
            <span>{error}</span>
            <button onClick={() => setReload((x) => x + 1)} className="underline text-white ml-2">
              Retry
            </button>
          </div>
        )}

        {/* Not Configured Alert */}
        {!configured && (
          <div className="mt-4 p-4 rounded-xl bg-neutral-900 border border-neutral-800 flex items-center justify-between">
            <p className="text-sm text-neutral-300">
              Connect slskd in Admin Integrations to discover and stream music.
            </p>
            {onAdmin && (
              <button
                onClick={onAdmin}
                className="px-4 py-1.5 rounded-full bg-[#1DB954] hover:bg-[#1ed760] text-black font-bold text-xs transition"
              >
                Connect Integrations
              </button>
            )}
          </div>
        )}

        {importStatus && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#242424] px-4 py-3 text-sm text-neutral-300">
            <p role="status">
              Import status · {Object.entries(importLabels)
                .filter(([key]) => importStatus[key as keyof ImportStatus] > 0)
                .map(([key, label]) => `${importStatus[key as keyof ImportStatus]} ${label}`)
                .join(' · ') || 'No imports yet'}
            </p>
            {(total > 0 || importStatus.ready > 0) && (
              <a href={downloadUrl()} download className={musicDownloadButton}>
                <Download size={16} /> Download collection
              </a>
            )}
          </div>
        )}

        {/* Quick Access Grid (Spotify 6-Box Hero Grid for larger collections) */}
        {!q && albums.length > 6 && quickAccessAlbums.length > 0 && (
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 mt-6">
            {quickAccessAlbums.map((album) => (
              <div
                key={album.id}
                onClick={() => openAlbum(album, 'quick')}
                className="group relative flex items-center bg-[#2a2a2a]/60 hover:bg-[#343434] rounded-md overflow-hidden cursor-pointer transition shadow-md duration-200"
              >
                <div className="w-16 h-16 sm:w-20 sm:h-20 flex-shrink-0 bg-neutral-800 relative">
                  {album.coverUrl ? (
                    <img
                      src={album.coverUrl}
                      alt={album.title}
                      className="w-full h-full object-cover shadow"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Music2 size={24} className="text-neutral-500" />
                    </div>
                  )}
                </div>
                <div className="px-3 min-w-0 flex-1">
                  <h4 className="font-bold text-sm text-white truncate">{album.title}</h4>
                  <p className="text-xs text-neutral-400 truncate">{album.artist}</p>
                </div>
                {/* Floating Spotify Green Play Button on Hover */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    openAlbum(album, 'quick');
                  }}
                  className="mr-3 w-10 h-10 rounded-full bg-[#1DB954] hover:scale-105 hover:bg-[#1ed760] text-black shadow-xl flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all duration-200"
                  title="Play"
                >
                  <Play size={18} className="fill-black ml-0.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </header>

      {/* Main Content Area */}
      <main className="px-4 md:px-12 mt-6 space-y-8">
        {/* Category Pills & Spotify Import Action */}
        <div className="flex items-center justify-between gap-3 flex-wrap pb-2 border-b border-neutral-800">
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setCategory('albums');
                setSelectedPlaylist(null);
              }}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition ${
                category === 'albums'
                  ? 'bg-white text-black'
                  : 'bg-neutral-800 text-neutral-300 hover:text-white hover:bg-neutral-700'
              }`}
            >
              Albums
            </button>
            <button
              onClick={() => {
                setCategory('artists');
                setSelectedPlaylist(null);
                setSelected(null);
              }}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition ${
                category === 'artists'
                  ? 'bg-white text-black'
                  : 'bg-neutral-800 text-neutral-300 hover:text-white hover:bg-neutral-700'
              }`}
            >
              Artists
            </button>
            <button
              onClick={() => {
                setCategory('songs');
                setSelectedPlaylist(null);
                setSelected(null);
                setSelectedArtist(null);
              }}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition ${
                category === 'songs'
                  ? 'bg-white text-black'
                  : 'bg-neutral-800 text-neutral-300 hover:text-white hover:bg-neutral-700'
              }`}
            >
              Songs
            </button>
            <button
              onClick={() => {
                setCategory('playlists');
                setSelected(null);
                setSelectedArtist(null);
              }}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition ${
                category === 'playlists'
                  ? 'bg-white text-black'
                  : 'bg-neutral-800 text-neutral-300 hover:text-white hover:bg-neutral-700'
              }`}
            >
              Playlists
            </button>
          </div>
          <button
            onClick={() => setShowImportModal(true)}
            className="px-4 py-1.5 rounded-full bg-[#1DB954] hover:bg-[#1ed760] text-black text-xs font-bold flex items-center gap-1.5 transition shadow"
          >
            <Plus size={14} />
            <span>Import Spotify Playlist</span>
          </button>
        </div>

        {/* Selected Album Detail View (Quick Access fallback when not in grid) */}
        {category === 'albums' && selected && (selectedSource === 'quick' || !albums.some((a) => a.id === selected.album.id)) && renderSelectedAlbumPanel()}

        {/* Section: Albums Grid */}
        {category === 'albums' && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xl font-bold tracking-tight">
                {q ? `Search results for "${q}"` : activeMood ? `Mood: ${activeMood} (${total})` : `Your Albums (${total})`}
              </h3>
              {availableMoods.length > 0 && !q && (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => { setActiveMood(''); setOffset(0); }}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition ${!activeMood ? 'bg-[#1DB954] text-black' : 'bg-neutral-800 text-neutral-300 hover:text-white'}`}
                  >
                    All Moods
                  </button>
                  {availableMoods.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => { setActiveMood(activeMood === m ? '' : m); setOffset(0); }}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold capitalize transition ${activeMood === m ? 'bg-[#1DB954] text-black' : 'bg-neutral-800 text-neutral-300 hover:text-white'}`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {loading ? (
              <div className="flex items-center justify-center py-24 text-neutral-500 gap-3">
                <Loader2 size={24} className="animate-spin text-[#1DB954]" />
                <span>Loading music...</span>
              </div>
            ) : albums.length === 0 ? (
              <div className="text-center py-20 text-neutral-400 space-y-2">
                <Music2 size={48} className="mx-auto text-neutral-600 mb-3" />
                <p className="text-base font-semibold">
                  {q ? 'No matching albums found.' : 'No music in your personal collection yet.'}
                </p>
                <p className="text-xs text-neutral-500">
                  {q
                    ? 'Try searching by artist or album name.'
                    : 'Search for any artist or album above to add it to your library.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                {albums.map((album) => (
                  <React.Fragment key={album.id}>
                  <article
                    onClick={() => selected?.album.id === album.id && selectedSource === 'grid' ? setSelected(null) : openAlbum(album, 'grid')}
                    className={`group relative p-3 rounded-xl transition duration-200 cursor-pointer flex flex-col justify-between ${
                      selected?.album.id === album.id && selectedSource === 'grid'
                        ? 'bg-[#282828] ring-1 ring-[#1DB954]/60'
                        : 'bg-[#181818] hover:bg-[#282828]'
                    }`}
                  >
                    <div>
                      <div className="relative aspect-square w-full rounded-lg overflow-hidden bg-neutral-900 shadow-lg">
                        {album.coverUrl ? (
                          <img
                            src={album.coverUrl}
                            alt={album.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Music2 size={40} className="text-neutral-600" />
                          </div>
                        )}

                        {/* Floating Play Button */}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            openAlbum(album);
                          }}
                          className="absolute bottom-2 right-2 w-11 h-11 rounded-full bg-[#1DB954] hover:scale-105 hover:bg-[#1ed760] text-black shadow-xl flex items-center justify-center opacity-0 group-hover:opacity-100 translate-y-2 group-hover:translate-y-0 transition-all duration-200"
                          title="Play"
                        >
                          <Play size={18} className="fill-black ml-0.5" />
                        </button>
                      </div>

                      <div className="mt-3">
                        <h4
                          className="font-bold text-sm text-white truncate group-hover:text-[#1DB954] transition"
                          title={album.title}
                        >
                          {album.title}
                        </h4>
                        <p className="text-xs text-neutral-400 truncate mt-0.5">{album.artist}</p>
                        <p className="text-[11px] text-neutral-500 mt-1">
                          {album.year || 'Album'}
                          {album.trackCount ? ` • ${album.trackCount} tracks` : ''}
                        </p>
                        {album.moods && album.moods.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {album.moods.slice(0, 2).map((m) => (
                              <span key={m} className="px-1.5 py-0.5 rounded bg-neutral-900 text-[10px] text-neutral-300 border border-neutral-800 capitalize">
                                {m}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Add / Status Footer Button */}
                    <div className="mt-3 pt-2 border-t border-neutral-800/60">
                      {album.inLibrary ? (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            openAlbum(album);
                          }}
                          className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1DB954] hover:underline"
                        >
                          <Play size={12} className="fill-[#1DB954]" />
                          <span>Tracks & playback</span>
                        </button>
                      ) : album.isDownloaded ? (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAddOrRequest(album);
                          }}
                          className="w-full py-1 rounded-md bg-[#1DB954] hover:bg-[#1ed760] text-black text-[11px] font-bold flex items-center justify-center gap-1 transition"
                        >
                          <Plus size={12} />
                          <span>Add (Instant)</span>
                        </button>
                      ) : (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAddOrRequest(album);
                          }}
                          disabled={Boolean(busy) || album.requested}
                          className="w-full py-1 rounded-md bg-neutral-800 hover:bg-neutral-700 text-white text-[11px] font-semibold flex items-center justify-center gap-1 transition disabled:opacity-50"
                        >
                          <Download size={12} />
                          <span>{album.requested ? 'Requested' : 'Request album'}</span>
                        </button>
                      )}
                    </div>
                  </article>
                  {selected?.album.id === album.id && selectedSource === 'grid' && (
                    <div className="col-span-full">{renderSelectedAlbumPanel()}</div>
                  )}
                  </React.Fragment>
                ))}
              </div>
            )}

            {!q && !loading && albums.length < total && (
              <div className="text-center pt-6">
                <button
                  onClick={() => setOffset(albums.length)}
                  className="px-6 py-2.5 rounded-full border border-neutral-700 hover:border-neutral-500 text-sm font-semibold transition"
                >
                  Load more albums ({albums.length} of {total})
                </button>
              </div>
            )}
          </section>
        )}

        {/* Section: Artists Grid */}
        {category === 'artists' && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xl font-bold tracking-tight">
                {q ? `Artists matching "${q}"` : `Your Artists (${artistGroups.length})`}
              </h3>
            </div>

            {loading ? (
              <div className="flex items-center justify-center py-24 text-neutral-500 gap-3">
                <Loader2 size={24} className="animate-spin text-[#1DB954]" />
                <span>Loading artists...</span>
              </div>
            ) : artistGroups.length === 0 ? (
              <div className="text-center py-20 text-neutral-400 space-y-2">
                <Music2 size={48} className="mx-auto text-neutral-600 mb-3" />
                <p className="text-base font-semibold">No artists found.</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                {artistGroups.map((group) => {
                  const isOpen = selectedArtist === group.artist;
                  return (
                    <React.Fragment key={group.artist}>
                      <article
                        onClick={() => {
                          setSelectedArtist(isOpen ? null : group.artist);
                          setSelected(null);
                        }}
                        className={`group relative p-3 rounded-xl transition duration-200 cursor-pointer flex flex-col justify-between ${
                          isOpen
                            ? 'bg-[#282828] ring-1 ring-[#1DB954]/60'
                            : 'bg-[#181818] hover:bg-[#282828]'
                        }`}
                      >
                        <div className="relative aspect-square w-full rounded-full overflow-hidden bg-neutral-900 shadow-lg">
                          {group.coverUrl ? (
                            <img
                              src={group.coverUrl}
                              alt={group.artist}
                              className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              <Music2 size={40} className="text-neutral-600" />
                            </div>
                          )}
                        </div>
                        <div className="mt-3 text-center">
                          <h4 className="font-bold text-sm text-white truncate group-hover:text-[#1DB954] transition">
                            {group.artist}
                          </h4>
                          <p className="text-[11px] text-neutral-400 mt-1">
                            {group.albums.length} {group.albums.length === 1 ? 'album' : 'albums'}
                          </p>
                        </div>
                      </article>
                      {isOpen && (
                        <div ref={artistPanelRef} className="col-span-full scroll-mt-24 rounded-2xl bg-[#1a1a1a] p-5 border border-neutral-800 space-y-4">
                          <div className="flex items-center justify-between">
                            <h4 className="text-lg font-bold text-white">{group.artist}</h4>
                            <button
                              onClick={() => {
                                setSelectedArtist(null);
                                setSelected(null);
                              }}
                              className="p-1.5 rounded-full bg-black/40 hover:bg-neutral-700 text-neutral-400 hover:text-white transition"
                              title="Close"
                            >
                              <X size={18} />
                            </button>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                            {group.albums.map((album) => (
                              <React.Fragment key={album.id}>
                                <article
                                  onClick={() => selected?.album.id === album.id ? setSelected(null) : openAlbum(album, 'grid')}
                                  className={`group relative p-3 rounded-xl transition duration-200 cursor-pointer flex flex-col justify-between ${
                                    selected?.album.id === album.id
                                      ? 'bg-[#282828] ring-1 ring-[#1DB954]/60'
                                      : 'bg-[#121212] hover:bg-[#242424]'
                                  }`}
                                >
                                  <div className="relative aspect-square w-full rounded-lg overflow-hidden bg-neutral-900 shadow">
                                    {album.coverUrl ? (
                                      <img src={album.coverUrl} alt={album.title} className="w-full h-full object-cover" />
                                    ) : (
                                      <div className="w-full h-full flex items-center justify-center">
                                        <Music2 size={32} className="text-neutral-600" />
                                      </div>
                                    )}
                                  </div>
                                  <div className="mt-2.5">
                                    <h5 className="font-bold text-xs text-white truncate">{album.title}</h5>
                                    <p className="text-[11px] text-neutral-400 mt-0.5">
                                      {album.year || 'Album'}
                                      {album.trackCount ? ` • ${album.trackCount} tracks` : ''}
                                    </p>
                                  </div>
                                </article>
                                {selected?.album.id === album.id && (
                                  <div className="col-span-full">{renderSelectedAlbumPanel()}</div>
                                )}
                              </React.Fragment>
                            ))}
                          </div>
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Section: Songs List */}
        {category === 'songs' && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <h3 className="text-xl font-bold tracking-tight">
                  {q ? `Songs matching "${q}" (${sortedSongs.length})` : `Your Songs (${sortedSongs.length})`}
                </h3>
                {sortedSongs.length > 0 && (
                  <button
                    onClick={handleShuffleAllSongs}
                    className="px-4 py-1.5 rounded-full bg-[#1DB954] hover:bg-[#1ed760] text-black text-xs font-bold flex items-center gap-1.5 transition shadow"
                  >
                    <Shuffle size={14} />
                    <span>Shuffle All</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs text-neutral-400 mr-1">Sort:</span>
                {([
                  ['title', 'Title'],
                  ['artist', 'Artist'],
                  ['album', 'Album'],
                  ['recent', 'Recently Added'],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    onClick={() => setSongSort(key)}
                    className={`px-3 py-1 rounded-full text-xs font-semibold transition ${
                      songSort === key
                        ? 'bg-white text-black'
                        : 'bg-neutral-800 text-neutral-300 hover:text-white hover:bg-neutral-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {songsLoading && sortedSongs.length === 0 ? (
              <div className="flex items-center justify-center py-24 text-neutral-500 gap-3">
                <Loader2 size={24} className="animate-spin text-[#1DB954]" />
                <span>Loading songs...</span>
              </div>
            ) : sortedSongs.length === 0 ? (
              <div className="text-center py-20 text-neutral-400 space-y-2">
                <Music2 size={48} className="mx-auto text-neutral-600 mb-3" />
                <p className="text-base font-semibold">
                  {q ? 'No matching songs found.' : 'No imported songs in your library yet.'}
                </p>
              </div>
            ) : (
              <div className="rounded-2xl bg-[#181818] border border-neutral-800 p-4">
                <div className="grid grid-cols-[36px_1fr_1fr_60px] px-3 py-2 border-b border-neutral-800 text-xs font-bold text-neutral-400 uppercase tracking-wider">
                  <span>#</span>
                  <span>Title</span>
                  <span className="hidden sm:block">Album</span>
                  <span className="flex justify-end">
                    <Clock size={14} />
                  </span>
                </div>
                <div className="divide-y divide-neutral-800/40 mt-1">
                  {sortedSongs.map((track, i) => (
                    <div key={`${track.id}-${i}`} className="flex items-center gap-2">
                      <button
                        onClick={() => onPlay(sortedSongs, i)}
                        className="group grid grid-cols-[36px_1fr_60px] sm:grid-cols-[36px_1fr_1fr_60px] items-center px-3 py-2.5 rounded-md hover:bg-white/10 cursor-pointer transition w-full text-left"
                      >
                        <span className="text-sm text-neutral-400 group-hover:hidden">
                          {i + 1}
                        </span>
                        <span className="hidden group-hover:flex items-center text-white">
                          <Play size={14} className="fill-white" />
                        </span>
                        <div className="min-w-0 pr-4">
                          <p className="text-sm font-semibold text-white group-hover:text-[#1DB954] truncate">
                            {track.title}
                          </p>
                          <p className="text-xs text-neutral-400 truncate">{track.artist}</p>
                        </div>
                        <span className="hidden sm:block text-xs text-neutral-400 truncate pr-4">
                          {track.album}
                        </span>
                        <span className="text-xs text-neutral-400 text-right">
                          {track.durationSeconds
                            ? `${Math.floor(track.durationSeconds / 60)}:${String(
                                Math.floor(track.durationSeconds % 60)
                              ).padStart(2, '0')}`
                            : '--:--'}
                        </span>
                      </button>
                      {renderAddToPlaylistButton({
                        id: track.id,
                        title: track.title,
                        artist: track.artist,
                      })}
                      <a
                        href={downloadUrl({ trackId: track.id })}
                        download
                        aria-label={`Download ${track.title}`}
                        title="Download track"
                        className="p-3 text-neutral-400 hover:text-white"
                      >
                        <Download size={16} />
                      </a>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Selected Playlist Detail View */}
        {category === 'playlists' && selectedPlaylist && (
          <section ref={playlistPanelRef} className="scroll-mt-24 rounded-2xl bg-gradient-to-b from-[#282828] to-[#181818] p-6 border border-neutral-800 shadow-2xl relative">
            <button
              onClick={() => setSelectedPlaylist(null)}
              className="absolute top-4 right-4 p-2 rounded-full bg-black/40 hover:bg-neutral-700 text-neutral-400 hover:text-white transition"
              title="Close"
            >
              <X size={20} />
            </button>

            <div className="flex flex-col sm:flex-row gap-6 items-start sm:items-end">
              <div className="w-40 h-40 sm:w-52 sm:h-52 flex-shrink-0 bg-neutral-900 rounded-lg overflow-hidden shadow-2xl">
                {selectedPlaylist.playlist.coverUrl ? (
                  <img
                    src={selectedPlaylist.playlist.coverUrl}
                    alt={selectedPlaylist.playlist.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Music2 size={64} className="text-neutral-600" />
                  </div>
                )}
              </div>

              <div className="flex-1 space-y-2">
                <span className="text-xs uppercase font-bold tracking-wider text-[#1DB954]">
                  Playlist • Soulseek MP3
                </span>
                <h2 className="text-3xl sm:text-4xl font-black text-white">
                  {selectedPlaylist.playlist.name}
                </h2>
                {selectedPlaylist.playlist.description && (
                  <p className="text-sm text-neutral-300 max-w-2xl line-clamp-2">
                    {selectedPlaylist.playlist.description}
                  </p>
                )}
                <div className="flex items-center gap-2 pt-1 text-xs text-neutral-400">
                  <span className="font-semibold text-white">
                    {selectedPlaylist.playlist.downloadedTracks} / {selectedPlaylist.playlist.totalTracks} downloaded
                  </span>
                  <span>•</span>
                  <span>Per-profile collection</span>
                </div>
              </div>
            </div>

            {/* Actions Bar */}
            <div className="flex items-center gap-3 mt-6 pt-4 border-t border-neutral-800/80 flex-wrap">
              <button
                onClick={() => playPlaylistTracks(selectedPlaylist.tracks, 0)}
                className="px-6 py-2.5 rounded-full bg-[#1DB954] hover:bg-[#1ed760] text-black font-extrabold text-sm flex items-center gap-2 transition shadow-lg hover:scale-105"
              >
                <Play size={18} className="fill-black" />
                <span>Play All</span>
              </button>

              <button
                onClick={() => {
                  const ready = selectedPlaylist.tracks.filter((t) => t.status === 'completed' && t.streamUrl);
                  if (!ready.length) {
                    setNotice('No downloaded tracks ready yet');
                    setTimeout(() => setNotice(''), 3000);
                    return;
                  }
                  const shuffled = [...ready].sort(() => Math.random() - 0.5);
                  playPlaylistTracks(shuffled, 0);
                }}
                className="p-2.5 rounded-full bg-neutral-800 hover:bg-neutral-700 text-neutral-200 hover:text-white transition"
                title="Shuffle Play"
              >
                <Shuffle size={18} />
              </button>

              <button
                onClick={() => openPlaylist(selectedPlaylist.playlist.id)}
                className="p-2.5 rounded-full bg-neutral-800 hover:bg-neutral-700 text-neutral-200 hover:text-white transition"
                title="Refresh Status"
              >
                <RefreshCw size={18} className={busy === selectedPlaylist.playlist.id ? 'animate-spin' : ''} />
              </button>

              <button
                onClick={() => handleDeletePlaylist(selectedPlaylist.playlist.id)}
                className="p-2.5 rounded-full bg-neutral-800 hover:bg-red-950 text-neutral-400 hover:text-red-400 transition ml-auto"
                title="Delete Playlist"
              >
                <Trash2 size={18} />
              </button>
            </div>

            {/* Tracklist */}
            <div className="mt-6 space-y-1">
              <div className="grid grid-cols-12 px-4 py-2 text-xs font-semibold text-neutral-400 uppercase tracking-wider border-b border-neutral-800">
                <span className="col-span-1">#</span>
                <span className="col-span-6 sm:col-span-7">Title</span>
                <span className="col-span-5 sm:col-span-4 text-right">Status / Duration</span>
              </div>

              {selectedPlaylist.tracks.map((track, idx) => {
                const isReady = track.status === 'completed' && track.streamUrl;
                const durMin = track.durationSeconds ? Math.floor(track.durationSeconds / 60) : 0;
                const durSec = track.durationSeconds ? track.durationSeconds % 60 : 0;
                const durStr = track.durationSeconds ? `${durMin}:${durSec.toString().padStart(2, '0')}` : '';

                return (
                  <div
                    key={track.id}
                    onClick={() => {
                      if (isReady) {
                        playPlaylistTracks(selectedPlaylist.tracks, idx);
                      } else {
                        const msg = track.status === 'importing'
                          ? 'Importing track into your library...'
                          : track.status === 'downloading'
                          ? 'Track is currently downloading via Soulseek (slskd)...'
                          : track.status === 'searching'
                          ? 'Searching Soulseek network for track...'
                          : track.status === 'failed'
                          ? `Download failed: ${track.errorMessage || 'No Soulseek match'}`
                          : 'Download queued in Soulseek...';
                        setNotice(msg);
                        setTimeout(() => setNotice(''), 4000);
                      }
                    }}
                    className={`grid grid-cols-12 items-center px-4 py-2.5 rounded-md transition group ${
                      isReady
                        ? 'hover:bg-neutral-800/80 cursor-pointer'
                        : 'hover:bg-neutral-900/60 opacity-80 cursor-default'
                    }`}
                  >
                    <div className="col-span-1 text-sm text-neutral-400 group-hover:text-white flex items-center">
                      <span className="group-hover:hidden">{idx + 1}</span>
                      {isReady ? (
                        <Play size={14} className="hidden group-hover:inline text-[#1DB954] fill-[#1DB954]" />
                      ) : (
                        <Download size={14} className="hidden group-hover:inline text-neutral-400" />
                      )}
                    </div>

                    <div className="col-span-6 sm:col-span-7 pr-3 min-w-0">
                      <p className={`text-sm font-medium truncate ${isReady ? 'text-white' : 'text-neutral-300'}`}>
                        {track.title}
                      </p>
                      <p className="text-xs text-neutral-400 truncate">
                        {track.artist} {track.album ? `• ${track.album}` : ''}
                      </p>
                    </div>

                    <div className="col-span-5 sm:col-span-4 text-right flex items-center justify-end gap-2 text-xs">
                      {isReady && track.trackId && (
                        <a href={downloadUrl({ trackId: track.trackId })} download onClick={event => event.stopPropagation()}
                          aria-label={`Download ${track.title}`} title="Download track" className="p-1 text-neutral-400 hover:text-white">
                          <Download size={16} />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleRemoveTrackFromPlaylist(selectedPlaylist.playlist.id, track.id);
                        }}
                        disabled={busy === track.id}
                        aria-label={`Remove ${track.title} from playlist`}
                        title="Remove from playlist"
                        className="p-1 text-neutral-400 hover:text-red-400 transition disabled:opacity-40"
                      >
                        <Trash2 size={15} />
                      </button>
                      {track.status === 'completed' ? (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-950/60 text-[#1DB954] border border-emerald-800/40 font-semibold text-[11px]">
                          ✓ Ready {durStr ? `• ${durStr}` : ''}
                        </span>
                      ) : track.status === 'importing' ? (
                        <span className="text-cyan-400">Importing</span>
                      ) : track.status === 'downloading' ? (
                        <span className="px-2 py-0.5 rounded-full bg-amber-950/60 text-amber-400 border border-amber-800/40 text-[11px]">
                          Downloading (slskd)
                        </span>
                      ) : track.status === 'searching' ? (
                        <span className="px-2 py-0.5 rounded-full bg-cyan-950/60 text-cyan-400 border border-cyan-800/40 text-[11px]">
                          Searching Soulseek
                        </span>
                      ) : track.status === 'failed' ? (
                        <span className="px-2 py-0.5 rounded-full bg-red-950/60 text-red-400 border border-red-800/40 text-[11px]">
                          Failed
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-neutral-800 text-neutral-400 text-[11px]">
                          Queued
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Playlists Grid */}
        {category === 'playlists' && !selectedPlaylist && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-xl font-bold text-white">Your Playlists</h3>
                <p className="text-xs text-neutral-400">
                  Custom &amp; Spotify playlists • Automatically downloaded via Soulseek (slskd)
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewPlaylistForm((prev) => !prev)}
                  className="px-4 py-2 rounded-full bg-white text-black hover:bg-neutral-200 text-xs font-bold flex items-center gap-1.5 transition"
                >
                  <Plus size={15} />
                  <span>New Playlist</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowImportModal(true)}
                  className="px-4 py-2 rounded-full bg-[#1DB954] hover:bg-[#1ed760] text-black text-xs font-bold flex items-center gap-1.5 transition"
                >
                  <Upload size={14} />
                  <span>Import Spotify / CSV</span>
                </button>
              </div>
            </div>

            {showNewPlaylistForm && (
              <form
                onSubmit={handleCreatePlaylist}
                className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-[#242424] border border-neutral-800"
              >
                <input
                  type="text"
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  placeholder="Enter new playlist name..."
                  autoFocus
                  className="flex-1 min-w-[200px] rounded-lg bg-[#121212] border border-neutral-700 px-3 py-2 text-sm text-white placeholder-neutral-500 focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
                />
                <input
                  type="text"
                  value={newPlaylistMoodPrompt}
                  onChange={(e) => setNewPlaylistMoodPrompt(e.target.value)}
                  placeholder="AI Mood Mix (optional, e.g. late-night chill focus)..."
                  className="flex-1 min-w-[220px] rounded-lg bg-[#121212] border border-neutral-700 px-3 py-2 text-sm text-white placeholder-neutral-500 focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
                />
                <button
                  type="submit"
                  disabled={creatingPlaylist || !newPlaylistName.trim()}
                  className="px-4 py-2 rounded-lg bg-[#1DB954] hover:bg-[#1ed760] text-black text-xs font-bold flex items-center gap-1.5 transition disabled:opacity-50"
                >
                  {creatingPlaylist && <Loader2 size={14} className="animate-spin" />}
                  <span>Create Playlist</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowNewPlaylistForm(false);
                    setNewPlaylistName('');
                  }}
                  className="px-3 py-2 rounded-lg text-xs font-semibold text-neutral-400 hover:text-white"
                >
                  Cancel
                </button>
              </form>
            )}

            {playlists.length === 0 ? (
              <div className="p-10 rounded-2xl bg-[#181818] border border-neutral-800 text-center space-y-4">
                <div className="w-16 h-16 rounded-full bg-[#1DB954]/10 text-[#1DB954] flex items-center justify-center mx-auto">
                  <Music2 size={32} />
                </div>
                <h4 className="text-lg font-bold text-white">No playlists in your library yet</h4>
                <p className="text-sm text-neutral-400 max-w-md mx-auto">
                  Import public Spotify playlists or a full Spotify user profile. HomeStream downloads all songs via Soulseek as high-quality MP3s directly into your profile.
                </p>
                <button
                  onClick={() => setShowImportModal(true)}
                  className="px-5 py-2.5 rounded-full bg-[#1DB954] hover:bg-[#1ed760] text-black font-bold text-xs transition"
                >
                  Import Spotify Playlist
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                {playlists
                  .filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()))
                  .map((playlist) => (
                    <article
                      key={playlist.id}
                      onClick={() => openPlaylist(playlist.id)}
                      className="group relative p-3 rounded-xl bg-[#181818] hover:bg-[#282828] transition duration-200 cursor-pointer flex flex-col justify-between"
                    >
                      <div>
                        <div className="relative aspect-square w-full rounded-lg overflow-hidden bg-neutral-900 shadow-lg">
                          {playlist.coverUrl ? (
                            <img
                              src={playlist.coverUrl}
                              alt={playlist.name}
                              className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              <Music2 size={40} className="text-neutral-600" />
                            </div>
                          )}

                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              openPlaylist(playlist.id);
                            }}
                            className="absolute bottom-2 right-2 w-11 h-11 rounded-full bg-[#1DB954] hover:scale-105 hover:bg-[#1ed760] text-black shadow-xl flex items-center justify-center opacity-0 group-hover:opacity-100 translate-y-2 group-hover:translate-y-0 transition-all duration-200"
                            title="Open playlist"
                          >
                            <Play size={18} className="fill-black ml-0.5" />
                          </button>
                        </div>

                        <div className="mt-3">
                          <h4
                            className="font-bold text-sm text-white truncate group-hover:text-[#1DB954] transition"
                            title={playlist.name}
                          >
                            {playlist.name}
                          </h4>
                          <p className="text-xs text-neutral-400 truncate mt-0.5">
                            {playlist.description || 'Spotify Playlist'}
                          </p>
                          <p className="text-[11px] text-[#1DB954] font-medium mt-1">
                            {playlist.downloadedTracks} / {playlist.totalTracks} downloaded
                          </p>
                        </div>
                      </div>
                    </article>
                  ))}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Playlists Import Modal (Spotify & Exportify) */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#1e1e1e] border border-neutral-800 rounded-2xl p-6 w-full max-w-lg shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-[#1DB954]" />
                <h3 className="text-lg font-bold text-white">Import Playlists</h3>
              </div>
              <button
                onClick={() => {
                  setShowImportModal(false);
                  setSelectedFile(null);
                  setImportUrls('');
                }}
                className="p-1 rounded-full text-neutral-400 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            {/* Sub-tabs: Spotify vs Exportify */}
            <div className="flex items-center gap-2 border-b border-neutral-800 pb-3">
              <button
                type="button"
                onClick={() => setImportMode('spotify')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  importMode === 'spotify'
                    ? 'bg-[#1DB954] text-black'
                    : 'bg-neutral-800 text-neutral-300 hover:text-white'
                }`}
              >
                Spotify URLs / Profile
              </button>
              <button
                type="button"
                onClick={() => setImportMode('exportify')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  importMode === 'exportify'
                    ? 'bg-[#1DB954] text-black'
                    : 'bg-neutral-800 text-neutral-300 hover:text-white'
                }`}
              >
                Exportify CSV / ZIP
              </button>
            </div>

            {importMode === 'spotify' ? (
              <p className="text-xs text-neutral-300">
                Paste Spotify playlist link(s) or a user profile link (one URL per line). Tracks are automatically scraped and downloaded via Soulseek (slskd) directly into your profile&apos;s library in MP3 format.
              </p>
            ) : (
              <p className="text-xs text-neutral-300">
                Import playlists exported from <a href="https://exportify.net" target="_blank" rel="noreferrer" className="text-[#1DB954] underline">Exportify</a>. Upload a single <code className="bg-neutral-900 px-1 rounded text-neutral-200">.csv</code> file, an <code className="bg-neutral-900 px-1 rounded text-neutral-200">Export All (.zip)</code> archive, or paste raw CSV text.
              </p>
            )}

            <form onSubmit={handleImportPlaylists} className="space-y-4">
              {importMode === 'spotify' ? (
                <textarea
                  value={importUrls}
                  onChange={(e) => setImportUrls(e.target.value)}
                  placeholder="https://open.spotify.com/playlist/...&#10;https://open.spotify.com/user/..."
                  rows={5}
                  className="w-full bg-[#121212] border border-neutral-700 rounded-xl p-3 text-sm text-white placeholder-neutral-500 focus:outline-none focus:ring-2 focus:ring-[#1DB954] font-mono text-xs"
                />
              ) : (
                <div className="space-y-3">
                  {/* File Upload Box */}
                  <label className="flex flex-col items-center justify-center border-2 border-dashed border-neutral-700 hover:border-[#1DB954] rounded-xl p-4 cursor-pointer bg-[#141414] hover:bg-[#181818] transition">
                    <input
                      type="file"
                      accept=".csv,.zip,text/csv,application/zip"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        if (file.name.toLowerCase().endsWith('.zip')) {
                          const reader = new FileReader();
                          reader.onload = () => {
                            const b64 = (reader.result as string).split(',')[1];
                            setSelectedFile({ name: file.name, isZip: true, data: b64 });
                          };
                          reader.readAsDataURL(file);
                        } else {
                          const reader = new FileReader();
                          reader.onload = () => {
                            const text = reader.result as string;
                            setSelectedFile({ name: file.name.replace(/\.csv$/i, ''), isZip: false, data: text });
                          };
                          reader.readAsText(file);
                        }
                      }}
                    />
                    {selectedFile ? (
                      <div className="flex items-center gap-2 text-white">
                        <FileSpreadsheet size={20} className="text-[#1DB954]" />
                        <span className="text-xs font-semibold">{selectedFile.name} {selectedFile.isZip ? '(ZIP Archive)' : '(CSV File)'}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setSelectedFile(null);
                          }}
                          className="ml-2 text-neutral-400 hover:text-white"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 text-neutral-400">
                        <Upload size={22} className="text-neutral-500" />
                        <span className="text-xs font-medium">Click or drag a .csv or .zip file</span>
                        <span className="text-[11px] text-neutral-500">Supports single playlist CSV or Export All ZIP</span>
                      </div>
                    )}
                  </label>

                  {/* Or raw CSV text input */}
                  <div>
                    <label className="block text-[11px] font-semibold text-neutral-400 mb-1">
                      Or paste raw Exportify CSV text:
                    </label>
                    <textarea
                      value={importUrls}
                      onChange={(e) => setImportUrls(e.target.value)}
                      placeholder="Track URI,Track Name,Artist Name(s),Album Name,..."
                      rows={4}
                      className="w-full bg-[#121212] border border-neutral-700 rounded-xl p-2.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:ring-2 focus:ring-[#1DB954] font-mono"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowImportModal(false);
                    setSelectedFile(null);
                    setImportUrls('');
                  }}
                  className="px-4 py-2 rounded-full text-xs font-semibold text-neutral-300 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    importing ||
                    (importMode === 'spotify' && !importUrls.trim()) ||
                    (importMode === 'exportify' && !selectedFile && !importUrls.trim())
                  }
                  className="px-5 py-2 rounded-full bg-[#1DB954] hover:bg-[#1ed760] text-black text-xs font-bold flex items-center gap-2 transition disabled:opacity-50"
                >
                  {importing && <Loader2 size={14} className="animate-spin" />}
                  <span>{importing ? 'Importing...' : 'Start Import'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Track to Playlist Modal */}
      {trackToPlaylist && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#181818] border border-neutral-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-lg font-bold text-white">Add to Playlist</h3>
                <p className="text-xs text-neutral-400 truncate">
                  {trackToPlaylist.title}{trackToPlaylist.artist ? ` • ${trackToPlaylist.artist}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTrackToPlaylist(null)}
                aria-label="Close Add to Playlist modal"
                className="text-neutral-400 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            {playlists.length > 0 ? (
              <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                {playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    disabled={addingToPlaylistId === pl.id}
                    onClick={() => void handleAddTrackToPlaylist(pl.id, trackToPlaylist.id)}
                    className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg bg-[#242424] hover:bg-[#303030] text-left transition disabled:opacity-50"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">{pl.name}</div>
                      <div className="text-xs text-neutral-400">{pl.totalTracks} tracks</div>
                    </div>
                    {addingToPlaylistId === pl.id ? (
                      <Loader2 size={16} className="animate-spin text-[#1DB954] flex-shrink-0" />
                    ) : (
                      <Plus size={16} className="text-[#1DB954] flex-shrink-0" />
                    )}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs text-neutral-400 py-2">
                No playlists yet. Create one below and this track will be added right away.
              </p>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const created = await createCustomPlaylist(newPlaylistName);
                if (created) {
                  setNewPlaylistName('');
                  await handleAddTrackToPlaylist(created.id, trackToPlaylist.id);
                }
              }}
              className="flex items-center gap-2 pt-2 border-t border-neutral-800"
            >
              <input
                type="text"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder="Or create new playlist..."
                className="flex-1 rounded-lg bg-[#121212] border border-neutral-700 px-3 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
              />
              <button
                type="submit"
                disabled={creatingPlaylist || !newPlaylistName.trim()}
                className="px-3.5 py-2 rounded-lg bg-[#1DB954] hover:bg-[#1ed760] text-black text-xs font-bold flex items-center gap-1 transition disabled:opacity-50"
              >
                {creatingPlaylist ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                <span>Create &amp; Add</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
