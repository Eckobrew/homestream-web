'use client';
import { trackRecommendation, playbackRecommendation } from '@/lib/recommendation-client';
import { setRecommendationProfile } from '@/lib/recommendation-client';
import { apiFetch } from '@/api/client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { DiscoverHub } from '@/components/DiscoverHub';
import { RequestedPanel } from '@/components/RequestedPanel';
import { AdminIntegrations } from '@/components/AdminIntegrations';
import { MusicPlayer } from '@/components/MusicPlayer';
import { MusicBrowser } from '@/components/MusicBrowser';
import { BooksBrowser } from '@/components/BooksBrowser';
import { Navbar, NavHub } from '@/components/Navbar';
import { HeroBanner } from '@/components/HeroBanner';
import { MediaRow } from '@/components/MediaRow';
import { MediaModal } from '@/components/MediaModal';
import { BuiltinPlayer } from '@/components/BuiltinPlayer';
import { RequestDialog } from '@/components/RequestDialog';
import { SearchOverlay } from '@/components/SearchOverlay';
import { Sidebar } from '@/components/Sidebar';
import { LibraryCatalog } from '@/components/LibraryCatalog';
import { YouTubeHub } from '@/components/YouTubeHub';
import { MediaItem, MediaRowSection, Episode, MusicTrack } from '@/types';
import { Sparkles } from 'lucide-react';
import { useProfile } from '@/context/ProfileContext';
import { InitialSetupModal } from '@/components/InitialSetupModal';
import { AuthModal } from '@/components/AuthModal';
import { mediaDetailPath, mediaPlayPath, parseCleanRoute, tabToPath } from '@/lib/seo-routes';

export interface HomeAppProps {
  initialTab?: string;
  initialMediaId?: string;
  initialWatchId?: string;
}

export default function HomeApp({ initialTab, initialMediaId, initialWatchId }: HomeAppProps = {}) {
  const { appName: configuredAppName, profiles, activeProfile, refreshProfiles, isLoadingProfiles } = useProfile();
  const [profilesReady,setProfilesReady]=useState(false);
  const routeProfileId=useRef<string|undefined>(activeProfile?.id);
  routeProfileId.current=activeProfile?.id;
  useEffect(()=>{if(!isLoadingProfiles)setProfilesReady(true);},[isLoadingProfiles]);
  const [hero, setHero] = useState<MediaItem | null>(null);
  const [heroItems, setHeroItems] = useState<MediaItem[]>([]);
  const [sections, setSections] = useState<MediaRowSection[]>([]);
  const [requestSections, setRequestSections] = useState<MediaRowSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [activeTab, setActiveTab] = useState(initialTab === 'requests' ? 'discover' : initialTab || 'home');
  const [music,setMusic]=useState<{tracks:MusicTrack[];index:number}|null>(null);
  const [canManageIntegrations,setCanManageIntegrations]=useState(false);
  useEffect(()=>{setMusic(null);},[activeProfile?.id]);
  useEffect(() => {
    if (activeProfile && (activeProfile.isKids || activeProfile.isAdministrator === false)) {
      if (activeTab === 'downloads' || activeTab === 'admin') {
        setActiveTab('home');
      }
    }
  }, [activeProfile, activeTab]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isServerSetupOpen, setIsServerSetupOpen] = useState(false);

  // Dedicated Hideable Sidebar & Hub Sub-Tab States
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [activeLibrary, setActiveLibrary] = useState<'movies' | 'tv' | 'youtube' | 'music' | 'books' | null>(
    initialTab === 'music' ? 'music' : initialTab === 'books' ? 'books' : initialTab === 'youtube' ? 'youtube' : null
  );
  const [moviesSubTab, setMoviesSubTab] = useState<'featured' | 'all' | 'genres'>('featured');
  const [seriesSubTab, setSeriesSubTab] = useState<'featured' | 'all' | 'genres'>('featured');
  const [musicSubTab, setMusicSubTab] = useState<'albums' | 'artists' | 'songs' | 'playlists'>('albums');
  const [booksSubTab, setBooksSubTab] = useState<'shelf' | 'discover' | 'downloads'>('shelf');
  const [youtubeSubTab, setYoutubeSubTab] = useState<'home' | 'search' | 'subscriptions' | 'queue' | 'archive'>('home');
  const [adminSubTab, setAdminSubTab] = useState<'modules' | 'media' | 'playback' | 'maintenance' | 'downloads' | 'system' | 'diagnostics'>(
    initialTab === 'downloads' ? 'downloads' : 'modules'
  );
  const [collections, setCollections] = useState<Array<{ id: string; name: string; itemIds: string[] }>>([]);
  const [watchlistItems, setWatchlistItems] = useState<MediaItem[]>([]);
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [watchTogetherTargetId, setWatchTogetherTargetId] = useState<string | null>(null);
  const [watchTogetherRow, setWatchTogetherRow] = useState<{ title: string; items: MediaItem[]; aiCurated?: boolean } | null>(null);
  const [watchTogetherLoading, setWatchTogetherLoading] = useState(false);
  useEffect(() => { setWatchTogetherTargetId(null); setWatchTogetherRow(null); }, [activeProfile?.id]);

  const loadWatchlist = useCallback(() => {
    apiFetch('/api/watchlist')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.items)) {
          setWatchlistItems(
            d.items.map((w: { itemId: string; title: string; type?: string; posterUrl?: string; year?: number }) => ({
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
          );
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    setRecommendationProfile(activeProfile?.id);
    homeSequence.current++;
    for (const type of ['movies', 'series', 'requests'] as const) categorySequence.current[type]++;
    feedPageAbort.current?.abort(); pageLoading.current = false;
    setSections([]); setHero(null); setHeroItems([]); setRequestSections([]);
    setPlayingState(null); setModalItem(null);
    setMovieCategories([]); setTvCategories([]); setRequestCategories([]); setFeedCursor(undefined);
  }, [activeProfile?.id]);

  const loadCollections = useCallback(() => {
    apiFetch('/api/collections')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.collections)) setCollections(d.collections);
      })
      .catch(() => {});
  }, []);

  // Netflix-style Category Rows for Movies and TV Shows Pages
  const [movieCategories, setMovieCategories] = useState<MediaRowSection[]>([]);
  const [tvCategories, setTvCategories] = useState<MediaRowSection[]>([]);
  const [requestCategories, setRequestCategories] = useState<MediaRowSection[]>([]);

  // Modals & Overlays
  const [modalItem, setModalItem] = useState<MediaItem | null>(null);
  useEffect(() => {
    loadCollections();
    loadWatchlist();
  }, [activeProfile?.id, modalItem, loadCollections, loadWatchlist]);

  useEffect(() => {
    const handler = () => loadWatchlist();
    window.addEventListener('homestream-watchlist-updated', handler);
    return () => window.removeEventListener('homestream-watchlist-updated', handler);
  }, [loadWatchlist]);
  const [playingState, setPlayingState] = useState<{ item: MediaItem; episode?: Episode } | null>(null);
  const [requestItem, setRequestItem] = useState<MediaItem | null>(null);
  const [requestTarget, setRequestTarget] = useState<{
    seasons?: number[];
    episode?: Episode;
  } | undefined>(undefined);

  // Server metadata for UI
  const [serverConfig, setServerConfig] = useState<{ appName?: string; youtubeEnabled?: boolean }>({
    appName: '',
  });

  useEffect(() => { setServerConfig(previous => ({...previous,appName:configuredAppName})); },[configuredAppName]);

  useEffect(() => {
    if (serverConfig.youtubeEnabled === false && (activeLibrary === 'youtube' || activeTab === 'youtube')) {
      setActiveTab('home'); setActiveLibrary(null);
    }
  }, [serverConfig.youtubeEnabled, activeLibrary, activeTab]);

  // Local/Tailscale vs External Internet Authentication State
  const [authStatus, setAuthStatus] = useState<{
    requiresAuth: boolean;
    isLocalOrTailscale: boolean;
    isAuthenticated: boolean;
  }>({
    requiresAuth: false,
    isLocalOrTailscale: true,
    isAuthenticated: true,
  });

  const checkAuth = useCallback(async () => {
    try {
      const res = await apiFetch('/api/auth');
      if (res.ok) {
        const data = await res.json();
        setCanManageIntegrations(Boolean(data.canManageIntegrations));
        setAuthStatus({
          requiresAuth: Boolean(data.requiresAuth),
          isLocalOrTailscale: Boolean(data.isLocalOrTailscale),
          isAuthenticated: Boolean(data.isAuthenticated),
        });
        const acctRes = await apiFetch('/api/accounts?status=1');
        if (acctRes.ok) {
          const acctData = await acctRes.json();
          if (acctData.needsFirstStart && typeof window !== 'undefined' && window.location.pathname !== '/first-start') {
            window.location.href = '/first-start';
          }
        }
      }
    } catch (e) {
      console.error('Failed to check auth status:', e);
    }
  }, []);

  const handleLogout = async () => {
    try {
      const res = await apiFetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout' }),
      });
      if (!res.ok) {
        setLoadError('Sign out failed. Please try again.');
        return;
      }
      await checkAuth();
      await refreshProfiles();
      loadHomeData();
    } catch (e) {
      console.error('Logout failed:', e);
      setLoadError('Sign out failed. Please try again.');
    }
  };

  const categorySequence = useRef({ movies: 0, series: 0, requests: 0 });
  const homeSequence = useRef(0);
  const fetchCategories = useCallback(async (type: 'movies' | 'series' | 'requests') => {
    const sequence = ++categorySequence.current[type];
    try {
      const profileQuery = activeProfile?.id ? `?userId=${encodeURIComponent(activeProfile.id)}` : '';
      const res = await apiFetch(`/api/categories/${type}${profileQuery}`);
      if (res.ok) {
        const data = await res.json();
        if (sequence !== categorySequence.current[type]) return;
        if (type === 'movies') {
          setMovieCategories(data.sections || []);
        } else if (type === 'series') {
          setTvCategories(data.sections || []);
        } else if (type === 'requests') {
          setRequestCategories(data.sections || []);
        }
      }
    } catch (e) {
      console.warn(`Failed to fetch ${type} categories:`, e);
    }
  }, [activeProfile?.id]);

  const [loadError, setLoadError] = useState('');
  const [feedCursor, setFeedCursor] = useState<string>();
  const [feedPending, setFeedPending] = useState(false);
  const [feedPageError, setFeedPageError] = useState(false);
  const feedSentinel = useRef<HTMLDivElement>(null);
  const pageLoading = useRef(false);
  const feedPageAbort = useRef<AbortController | null>(null);
  const requestRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    feedPageAbort.current?.abort();
    if (requestRefreshTimerRef.current) clearTimeout(requestRefreshTimerRef.current);
  }, []);
  const feedId = useRef<string | undefined>(undefined);
  const [feedVersion, setFeedVersion] = useState(0);
  const loadHomeData = useCallback(async (userId?: string, background = false) => {
    const sequence = background ? homeSequence.current : ++homeSequence.current;
    try {
      if (!background) setLoading(true);
      setLoadError('');
      const targetUserId = userId || activeProfile?.id;
      const homeUrl = `/api/home?pageSize=6${background ? '&utilityOnly=1' : ''}${targetUserId ? `&userId=${encodeURIComponent(targetUserId)}` : ''}`;
      const [homeRes, configRes] = await Promise.all([
        apiFetch(homeUrl),
        apiFetch('/api/config'),
      ]);

      if (sequence !== homeSequence.current) return;
      // Configuration is independent of the frozen feed, including utility-only refreshes.
      if (configRes.ok) {
        const cfg=await configRes.json();
        if(sequence!==homeSequence.current)return;
        setServerConfig(cfg);
        if(cfg.isSetupNeeded)setIsServerSetupOpen(true);
      }
      if (!homeRes.ok) {
        const error = await homeRes.json().catch(() => ({}));
        setLoadError(error.error || 'Your media server is unavailable. Please try again.');
        setSections([]);
        setHero(null);
        setHeroItems([]);
        setRequestSections([]);
      }
      if (homeRes.ok) {
        const homeData = await homeRes.json();
        if (sequence !== homeSequence.current) return;
        if (background) {
          const utility = new Set(['continue-watching', 'watchlist', 'my-list']);
          setSections(current => {
            const live = (homeData.sections || []).filter((row: MediaRowSection) => utility.has(row.id));
            return [...live, ...current.filter(row => !utility.has(row.id))];
          });
          return;
        }
        feedId.current = homeData.feedId;
        setFeedCursor(homeData.nextCursor); setFeedPending(Boolean(homeData.recommendationsPending));
        setFeedPageError(false);
        setHero(homeData.hero || null);
        setHeroItems(homeData.heroItems || (homeData.hero ? [homeData.hero] : []));
        setSections(homeData.sections || []);
        setRequestSections([...(homeData.sections || []).filter((row: MediaRowSection) => row.id.startsWith('recommended')), ...(homeData.requestSections || [])]);
        setIsDemoMode(Boolean(homeData.isDemoMode));
      }

    } catch (err) {
      console.error('Failed to load home data:', err);
      if (!background && sequence === homeSequence.current) {
        setLoadError('Unable to reach your media server. Please try again.');
      }
    } finally {
      if (sequence === homeSequence.current) setLoading(false);
    }
  }, [activeProfile?.id]);

  const loadFeedPage = useCallback(async () => {
    if (!feedCursor || pageLoading.current) return;
    const sequence = homeSequence.current, expectedFeed = feedId.current;
    pageLoading.current = true; setFeedPageError(false);
    const controller = new AbortController(); feedPageAbort.current = controller;
    try {
      const response = await apiFetch(`/api/home?pageSize=6&cursor=${encodeURIComponent(feedCursor)}${activeProfile?.id ? `&userId=${encodeURIComponent(activeProfile.id)}` : ''}`, { signal: controller.signal });
      if (response.status === 409) {
        const fresh = await apiFetch(`/api/home?pageSize=6${activeProfile?.id ? `&userId=${encodeURIComponent(activeProfile.id)}` : ''}`, { signal: controller.signal });
        if (!fresh.ok) throw new Error('Feed unavailable');
        const restart = await fresh.json();
        if (sequence === homeSequence.current && expectedFeed === feedId.current) {
          setSections(current => { const rows = new Map(current.map(row => [row.id, row])); (restart.sections || []).forEach((row: MediaRowSection) => { if (!rows.has(row.id)) rows.set(row.id, row); }); return [...rows.values()]; });
          feedId.current = restart.feedId;
          setFeedCursor(restart.nextCursor); setFeedPending(Boolean(restart.recommendationsPending));
          setFeedVersion(version => version + 1);
        }
        return;
      }
      if (!response.ok) throw new Error('Feed unavailable');
      const data = await response.json();
      if (sequence !== homeSequence.current || expectedFeed !== feedId.current) return;
      setSections(current => {
        const incoming = data.sections || [];
        const existing = current;
        const rows = new Map(existing.map(row => [row.id, row]));
        incoming.forEach((row: MediaRowSection) => !rows.has(row.id) && rows.set(row.id, row));
        return [...rows.values()];
      });
      setRequestSections(current => [...new Map([...current, ...(data.sections || []).filter((row: MediaRowSection) => row.id.startsWith('recommended')), ...(data.requestSections || [])].map(row => [row.id, row])).values()]);
      if (feedPending && data.hero !== undefined) setHero(current => current || data.hero);
      if (feedPending && data.heroItems) setHeroItems(current => current.length ? current : data.heroItems);
      setFeedCursor(data.nextCursor); setFeedPending(Boolean(data.recommendationsPending)); setFeedVersion(version => version + 1);
    } catch { if (!controller.signal.aborted && sequence === homeSequence.current) setFeedPageError(true); }
    finally { if (feedPageAbort.current === controller) { pageLoading.current = false; feedPageAbort.current = null; } }
  }, [feedCursor, activeProfile?.id, feedPending, loadHomeData]);

  useEffect(() => {
    if (!feedCursor || loading || activeTab === 'discover') return;
    if (feedPageError) { const timer = setTimeout(() => void loadFeedPage(), 8000); return () => clearTimeout(timer); }
    if (feedPending) { const timer = setTimeout(() => void loadFeedPage(), 2000); return () => clearTimeout(timer); }
    const sentinel = feedSentinel.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) void loadFeedPage(); }, { rootMargin: '800px' });
    observer.observe(sentinel); return () => observer.disconnect();
  }, [feedCursor, feedPending, feedPageError, loadFeedPage, feedVersion, loading, activeTab]);

  useEffect(() => {
    const saved = () => {
      void loadHomeData(activeProfile?.id, true);
      void fetchCategories('movies');
      void fetchCategories('series');
    };
    window.addEventListener('homestream-progress-saved', saved);
    window.addEventListener('homestream-watchlist-updated', saved);
    window.addEventListener('homestream-taste-updated', saved);
    return () => {
      window.removeEventListener('homestream-progress-saved', saved);
      window.removeEventListener('homestream-watchlist-updated', saved);
      window.removeEventListener('homestream-taste-updated', saved);
    };
  }, [loadHomeData, activeProfile?.id, fetchCategories]);

  useEffect(() => {
    if(!profilesReady)return;
    checkAuth();
    loadHomeData(activeProfile?.id);
  }, [checkAuth, loadHomeData, activeProfile?.id,profilesReady]);

  useEffect(() => {
    const handleProfileChanged = (event: any) => {
      const newProfile = event.detail?.profile;
      if (newProfile?.id) {
        loadHomeData(newProfile.id);
      }
    };

    window.addEventListener('homeflix-profile-changed', handleProfileChanged);
    return () => window.removeEventListener('homeflix-profile-changed', handleProfileChanged);
  }, [loadHomeData]);

  useEffect(()=>{const changed=()=>{void loadHomeData(undefined, true);void refreshProfiles();};window.addEventListener('homestream-integrations-updated',changed);return()=>window.removeEventListener('homestream-integrations-updated',changed);},[loadHomeData,refreshProfiles]);

  // Deep linking and clean SEO routing on initial URL mount & browser navigation
  useEffect(() => {
    if (typeof window === 'undefined' || !profilesReady) return;
    let cancelled=false,sequence=0;
    const syncFromLocation = (initial=false) => {
      const navigation=++sequence;
      const profileId=routeProfileId.current;
      const isCurrent=()=>!cancelled&&navigation===sequence&&profileId===routeProfileId.current;
      const searchParams = new URLSearchParams(window.location.search);
      const clean = parseCleanRoute(window.location.pathname);

      const tabParam = searchParams.get('tab') || clean.tab || initialTab;
      if (tabParam && ['home', 'series', 'movies', 'requests', 'discover', 'requested', 'downloads', 'admin', 'music', 'youtube', 'books'].includes(tabParam)) {
        if (tabParam === 'music') {
          setActiveTab('music');
          setActiveLibrary('music');
        } else if (tabParam === 'books') {
          setActiveTab('books');
          setActiveLibrary('books');
        } else if (tabParam === 'youtube') {
          setActiveTab('youtube');
          setActiveLibrary('youtube');
        } else {
          setActiveLibrary(null);
          setActiveTab(tabParam === 'requests' ? 'discover' : tabParam);
        }
      }

      const mediaParam = searchParams.get('media') || clean.mediaId || (initial?initialMediaId:undefined);
      if (mediaParam) {
        apiFetch(`/api/media/${encodeURIComponent(mediaParam)}`)
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => {
            if (data?.item && isCurrent()) setModalItem(data.item);
          })
          .catch(console.error);
      } else {
        setModalItem(null);
      }

      const watchParam = searchParams.get('watch') || clean.watchId || (initial?initialWatchId:undefined);
      if (watchParam) {
        apiFetch(`/api/media/${encodeURIComponent(watchParam)}`)
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => {
            if (data?.item && isCurrent()) setPlayingState({ item: data.item });
          })
          .catch(console.error);
      } else {
        setPlayingState(null);
      }

      if (searchParams.get('setup') === 'true') {
        setIsServerSetupOpen(true);
      }
    };

    syncFromLocation(true);
    const navigated=()=>syncFromLocation();
    window.addEventListener('popstate',navigated);
    return () => {cancelled=true;window.removeEventListener('popstate',navigated);};
  }, [initialTab, initialMediaId, initialWatchId,profilesReady]);

  // Prefetch categories and support keyboard shortcut [ for sidebar
  useEffect(() => {
    // Background prefetch
    const handleKey = (e: KeyboardEvent) => {
      const activeTag = (e.target as HTMLElement)?.tagName;
      if (['INPUT', 'TEXTAREA'].includes(activeTag)) return;
      if (e.key === '[' || e.key === ']') {
        setIsSidebarOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [fetchCategories]);

  useEffect(() => { if (activeTab === 'discover') void fetchCategories('requests'); else if (activeTab === 'movies') void fetchCategories('movies'); else if (activeTab === 'series') void fetchCategories('series'); }, [activeTab, fetchCategories]);

  // Handlers with URL synchronization
  const handleTabChange = (tab: string) => {
    setActiveTab(tab);
    setSearchQuery('');
    if (tab === 'music') setActiveLibrary('music');
    else if (tab === 'books') setActiveLibrary('books');
    else if (tab === 'youtube') setActiveLibrary('youtube');
    else setActiveLibrary(null);
    if (tab === 'movies') {
      setMoviesSubTab('featured');
      fetchCategories('movies');
    }
    if (tab === 'series') {
      setSeriesSubTab('featured');
      fetchCategories('series');
    }
    if (tab === 'downloads') setAdminSubTab('downloads');
    if (tab === 'admin') setAdminSubTab('modules');
    if (tab === 'discover') fetchCategories('requests');
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', tabToPath(tab));
    }
  };

  const currentHub: NavHub =
    activeLibrary === 'music' || activeTab === 'music'
      ? 'music'
      : activeLibrary === 'books' || activeTab === 'books'
      ? 'books'
      : activeLibrary === 'youtube' || activeTab === 'youtube'
      ? 'youtube'
      : activeTab === 'admin' || activeTab === 'downloads'
      ? 'admin'
      : activeTab === 'movies'
      ? 'movies'
      : activeTab === 'series'
      ? 'series'
      : 'home';

  const currentHubTab =
    currentHub === 'movies'
      ? moviesSubTab
      : currentHub === 'series'
      ? seriesSubTab
      : currentHub === 'music'
      ? musicSubTab
      : currentHub === 'books'
      ? booksSubTab
      : currentHub === 'youtube'
      ? youtubeSubTab
      : currentHub === 'admin'
      ? adminSubTab
      : activeTab;

  const handleHubTabChange = (subTab: string) => {
    if (currentHub === 'movies') setMoviesSubTab(subTab as 'featured' | 'all' | 'genres');
    else if (currentHub === 'series') setSeriesSubTab(subTab as 'featured' | 'all' | 'genres');
    else if (currentHub === 'music') setMusicSubTab(subTab as 'albums' | 'artists' | 'songs' | 'playlists');
    else if (currentHub === 'books') setBooksSubTab(subTab as 'shelf' | 'discover' | 'downloads');
    else if (currentHub === 'youtube') setYoutubeSubTab(subTab as 'home' | 'search' | 'subscriptions' | 'queue' | 'archive');
    else if (currentHub === 'admin') setAdminSubTab(subTab as 'modules' | 'media' | 'playback' | 'maintenance' | 'downloads' | 'system' | 'diagnostics');
  };

  const handlePlay = useCallback((item: MediaItem, episode?: Episode) => {
    setMusic(null);
    trackRecommendation(item, 'attempt');
    setPlayingState({ item: playbackRecommendation(item), episode });
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', mediaPlayPath(item));
    }
  }, []);

  const handleClosePlayer = () => {
    setPlayingState(null);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', tabToPath(activeTab));
    }
  };

  const handleOpenModal = useCallback((item: MediaItem) => {
    setModalItem(item);
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', mediaDetailPath(item));
    }
  }, []);

  const handleCloseModal = () => {
    setModalItem(null);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', tabToPath(activeTab));
    }
  };

  const handleRequest = useCallback((item: MediaItem, seasons?: number[], episode?: Episode) => {
    setRequestItem(item);
    setRequestTarget(seasons || episode ? { seasons, episode } : undefined);
  }, []);

  const handleRequestSuccess = (requestedItem: MediaItem) => {
    const updated: MediaItem = {
      ...requestedItem,
      status: 'processing',
      isDownloading: true,
      downloadProgress: requestedItem.downloadProgress || 0,
    };

    // Update status in existing home sections (without adding my-requests to Home)
    setSections((prev) =>
      prev.map((sec) => ({
        ...sec,
        items: sec.items.map((i) => (i.id === updated.id ? updated : i)),
      }))
    );

    // Update or append to "my-requests" at the bottom of requestSections
    setRequestSections((prev) => {
      const next = prev.map((sec) => ({
        ...sec,
        items: sec.items.map((i) => (i.id === updated.id ? updated : i)),
      }));

      const myReqSec = next.find((s) => s.id === 'my-requests');
      if (myReqSec) {
        if (!myReqSec.items.some((i) => i.id === updated.id)) {
          myReqSec.items = [updated, ...myReqSec.items];
        }
      } else {
        next.push({
          id: 'my-requests',
          title: '⚡ Your Requested Media (Downloading & In-Progress)',
          items: [updated],
        });
      }
      return next;
    });

    // Refresh home data in background to pull live status from qBittorrent & requests
    if (requestRefreshTimerRef.current) clearTimeout(requestRefreshTimerRef.current);
    requestRefreshTimerRef.current = setTimeout(() => {
      requestRefreshTimerRef.current = null;
      loadHomeData();
    }, 2000);
  };

  // Filter sections and items strictly corresponding to active tab in Netflix-style order
  const displayedSections = useMemo(() => {
    const pushUnique = (list: MediaRowSection[], seen: Set<string>, sec?: MediaRowSection | null) => {
      if (!sec || sec.items.length === 0 || seen.has(sec.id)) return;
      seen.add(sec.id);
      list.push(sec);
    };

    if (activeTab === 'movies' || activeTab === 'series') {
      const movies = activeTab === 'movies';
      const type = movies ? 'Movie' : 'Series';
      const res: MediaRowSection[] = [];
      const seen = new Set<string>();
      const cw = sections.find(row => row.id === 'continue-watching');
      if (cw) pushUnique(res, seen, { ...cw, items: cw.items.filter(item => movies ? item.type === 'Movie' : item.type !== 'Movie') });
      const saved = watchlistItems.filter(item => movies ? item.type === 'Movie' : item.type !== 'Movie');
      if (saved.length) pushUnique(res, seen, { id: `my-list-${activeTab}`, title: 'My List', items: saved });
      const categories = movies ? movieCategories : tvCategories;
      const ranked = categories.some(row => row.id.startsWith('recommended'))
        ? categories : sections.filter(row => row.id.startsWith('recommended'));
      for (const row of ranked) {
        pushUnique(res, seen, { ...row, items: row.items.filter(item => item.type === type) });
      }
      if (!ranked.length) {
        for (const row of categories) pushUnique(res, seen, row);
      }
      pushUnique(res, seen, sections.find(row => row.id === (movies ? 'recent-movies' : 'recent-series')));
      return res;
    }

    if (activeTab === 'discover') {
      const res: MediaRowSection[] = [];

      // Preserve the backend's personalised row selection and ordering.
      res.push(...requestSections.filter(row => row.id.startsWith('recommended')));

      // 2. Popular Titles (including both movies and shows)
      const popular = requestSections.find((s) => s.id === 'requests-popular') ||
        sections.find((s) => s.id === 'trending-tmdb');
      if (popular && popular.items.length > 0) {
        res.push({
          ...popular,
          id: 'requests-popular',
          title: 'Popular Titles',
        });
      }

      // 3. Top Movies
      const topMovies = requestSections.find((s) => s.id === 'requests-top-movies');
      if (topMovies && topMovies.items.length > 0) {
        res.push(topMovies);
      }

      // 4. Top TV Shows
      const topTv = requestSections.find((s) => s.id === 'requests-top-tv');
      if (topTv && topTv.items.length > 0) {
        res.push(topTv);
      }

      // 5. Category rows for Request Media tab
      if (requestCategories.length > 0) {
        res.push(...requestCategories);
      }

      return res;
    }

    // Utility rows stay accessible; recommendation rows retain the backend's order.
    const res: MediaRowSection[] = [];
    const seen = new Set<string>();
    const homeSections = sections.filter((s) => s.id !== 'my-requests');

    pushUnique(res, seen, homeSections.find((s) => s.id === 'currently-downloading'));
    pushUnique(res, seen, homeSections.find((s) => s.id === 'continue-watching'));
    if (watchlistItems.length > 0) {
      pushUnique(res, seen, { id: 'my-list-home', title: 'My List', items: watchlistItems });
    }
    pushUnique(res, seen, homeSections.find((s) => s.id === 'top-10'));
    for (const sec of homeSections) {
      if (sec.id.startsWith('recommended')) {
        pushUnique(res, seen, sec);
      }
    }
    if (!homeSections.some(row => row.id === 'recommended-trending')) {
      pushUnique(res, seen, homeSections.find((s) => s.id === 'trending-tmdb'));
    }
    pushUnique(res, seen, homeSections.find((s) => s.id === 'recent-movies'));
    pushUnique(res, seen, homeSections.find((s) => s.id === 'recent-series'));
    for (const sec of homeSections) {
      if (sec.id === 'trending-tmdb' && homeSections.some(row => row.id === 'recommended-trending')) continue;
      pushUnique(res, seen, sec);
    }
    if (!homeSections.some(row => row.id.startsWith('recommended'))) {
      for (const cat of requestCategories) pushUnique(res, seen, cat);
    }
    return res;
  }, [sections, requestSections, watchlistItems, activeTab, movieCategories, tvCategories, requestCategories]);

  // Dynamic 5 rotating Hero Items for the active tab (random load + cycle)
  const displayedHeroItems = useMemo(() => {
    if (activeTab === 'discover') {
      const recommendedSec = requestSections.find((s) => s.id === 'requests-recommended');
      if (recommendedSec && recommendedSec.items.length > 0) {
        const candidates = recommendedSec.items.filter((i) => i.backdropUrl && i.overview);
        if (candidates.length > 0) return candidates.slice(0, 5);
        return recommendedSec.items.slice(0, 5);
      }
      const requestCandidates = displayedSections.flatMap((s) => s.items).filter((i) => i.backdropUrl);
      if (requestCandidates.length > 0) return requestCandidates.slice(0, 5);
    }
    if (activeTab === 'movies') {
      const movieCandidates = heroItems.filter((i) => i.type === 'Movie');
      if (movieCandidates.length > 0) return movieCandidates;
      const sectionMovies = displayedSections.flatMap((s) => s.items).filter((i) => i.type === 'Movie');
      return sectionMovies.slice(0, 5);
    }
    if (activeTab === 'series') {
      const seriesCandidates = heroItems.filter((i) => i.type === 'Series' || i.type === 'Episode');
      if (seriesCandidates.length > 0) return seriesCandidates;
      const sectionSeries = displayedSections.flatMap((s) => s.items).filter((i) => i.type === 'Series');
      return sectionSeries.slice(0, 5);
    }
    return heroItems.length > 0 ? heroItems : (hero ? [hero] : []);
  }, [heroItems, hero, displayedSections, requestSections, activeTab]);

  if (playingState) {
    return (
      <main className="min-h-screen bg-black text-white overflow-hidden">
        <BuiltinPlayer
          key={playingState.item.id}
          item={playingState.item}
          episode={playingState.episode}
          onClose={handleClosePlayer}
        />
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#141414] text-white selection:bg-red-600 selection:text-white">
      {/* Navigation Header */}
      <Navbar
        appName={configuredAppName}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        isDemoMode={isDemoMode}
        canManageIntegrations={canManageIntegrations && !activeProfile?.isKids && activeProfile?.isAdministrator !== false}
        activeTab={activeTab}
        currentHub={currentHub}
        hubTab={currentHubTab}
        onHubTabChange={handleHubTabChange}
        onTabChange={handleTabChange}
        onOpenServerSetup={canManageIntegrations && !activeProfile?.isKids && activeProfile?.isAdministrator !== false ? ()=>handleTabChange('admin') : undefined}
        isExternal={!authStatus.isLocalOrTailscale}
        onLogout={handleLogout}
        onToggleSidebar={() => setIsSidebarOpen((prev) => !prev)}
      />

      {/* Hideable Hub Sidebar */}
      <Sidebar
        youtubeEnabled={serverConfig.youtubeEnabled !== false}
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        activeLibrary={
          currentHub === 'movies'
            ? 'movies'
            : currentHub === 'series'
            ? 'tv'
            : currentHub === 'music' || currentHub === 'books' || currentHub === 'youtube'
            ? currentHub
            : null
        }
        onSelectLibrary={(lib) => {
          if (lib === null) handleTabChange('home');
          else if (lib === 'movies') handleTabChange('movies');
          else if (lib === 'tv') handleTabChange('series');
          else handleTabChange(lib);
          setIsSidebarOpen(false);
        }}
        canManageIntegrations={canManageIntegrations}
        isAdminActive={currentHub === 'admin'}
        onSelectAdmin={() => {
          handleTabChange('admin');
          setIsSidebarOpen(false);
        }}
        appName={configuredAppName}
      />

      {/* Main Content Area */}
      {searchQuery.trim() ? (
        /* Search View when user types in search bar */
        <SearchOverlay
          query={searchQuery}
          onClose={() => setSearchQuery('')}
          onPlay={handlePlay}
          onOpenModal={handleOpenModal}
          onRequest={handleRequest}
        />
      ) : serverConfig.youtubeEnabled !== false && (activeLibrary === 'youtube' || activeTab === 'youtube') ? (
        /* Dedicated YouTube Hub with Search, Stream, Subscriptions, Queue, and Archive */
        <YouTubeHub
          onPlay={handlePlay}
          onBackToHome={() => handleTabChange('home')}
          activeTab={youtubeSubTab}
          onTabChange={setYoutubeSubTab}
        />
      ) : activeLibrary === 'books' || activeTab === 'books' ? (
        /* Dedicated Red-Themed Bookshelf Hub */
        <div className="pt-24 min-h-screen">
          <BooksBrowser
            onAdmin={canManageIntegrations && !activeProfile?.isKids ? () => handleTabChange('admin') : undefined}
            activeProfileId={activeProfile?.id}
            onBackToHome={() => handleTabChange('home')}
            activeTab={booksSubTab}
            onTabChange={setBooksSubTab}
          />
        </div>
      ) : activeLibrary === 'music' || activeTab === 'music' ? (
        /* Dedicated Spotify-Styled Music Hub */
        <div className="pt-24 min-h-screen">
          <MusicBrowser
            onPlay={(t, i) => setMusic({ tracks: t, index: i })}
            onAdmin={() => setIsServerSetupOpen(true)}
            activeProfileId={activeProfile?.id}
            onBackToHome={() => handleTabChange('home')}
            activeTab={musicSubTab}
            onTabChange={setMusicSubTab}
          />
        </div>
      ) : (activeTab === 'movies' && moviesSubTab !== 'featured') ? (
        <LibraryCatalog
          libraryType="movies"
          viewMode={moviesSubTab}
          onPlay={handlePlay}
          onOpenModal={handleOpenModal}
          onBackToHome={() => setMoviesSubTab('featured')}
          onRequest={handleRequest}
        />
      ) : (activeTab === 'series' && seriesSubTab !== 'featured') ? (
        <LibraryCatalog
          libraryType="tv"
          viewMode={seriesSubTab}
          onPlay={handlePlay}
          onOpenModal={handleOpenModal}
          onBackToHome={() => setSeriesSubTab('featured')}
          onRequest={handleRequest}
        />
      ) : activeTab==='requested' ? (
        <RequestedPanel key={activeProfile?.id || 'default'} onDiscover={()=>handleTabChange('discover')} onOpenMedia={handleOpenModal}/>
      ) : activeTab === 'downloads' || activeTab === 'admin' ? (
        <AdminIntegrations
          key={`${activeProfile?.id || 'default'}-${activeTab}`}
          initialTab={activeTab === 'downloads' ? 'downloads' : 'modules'}
          activeTab={adminSubTab}
          onTabChange={setAdminSubTab}
        />
      ) : activeTab==='discover' ? (
        <DiscoverHub key={activeProfile?.id || 'default'} sections={displayedSections} onPlay={handlePlay} onOpenModal={handleOpenModal} onRequest={handleRequest} onMusic={(tracks,index)=>{setPlayingState(null);setMusic({tracks,index});}} onAdmin={()=>handleTabChange('admin')}/>
      ) : loading ? (
        <div aria-busy="true" aria-label="Loading your recommendations" className="pt-28 px-4 md:px-12 space-y-8 min-h-screen">
          <div className="h-[35vh] rounded bg-neutral-900 motion-safe:animate-pulse" />
          {[0, 1, 2].map(row => <div key={row} className="space-y-3 overflow-hidden" aria-hidden="true">
            <div className="h-6 w-48 rounded bg-neutral-800" />
            <div className="flex gap-3">{[0, 1, 2, 3, 4].map(card => <div key={card} className="shrink-0 w-48 sm:w-56 md:w-64 aspect-video rounded bg-neutral-900 motion-safe:animate-pulse" />)}</div>
          </div>)}
        </div>
      ) : (
        /* Main Home Content */
        <div>
          {/* Demo Mode Notice Banner (Discreet) */}
          {isDemoMode && (
            <div className="fixed bottom-4 left-4 z-40 bg-neutral-900/90 border border-neutral-700/80 rounded-lg p-3 text-xs text-neutral-300 flex items-center space-x-3 shadow-2xl backdrop-blur-md">
              <Sparkles size={16} className="text-amber-400 shrink-0" />
              <div>
                <span className="font-bold text-white">Running in Demo Mode: </span>
                <span>Add your media libraries or connect TMDB and qBittorrent in Admin Settings to get started.</span>
              </div>
            </div>
          )}

          {/* Dynamic Rotating Billboard / Hero Banner */}
          {displayedHeroItems.length > 0 && (
            <HeroBanner
              items={displayedHeroItems}
              onPlay={handlePlay}
              onOpenModal={handleOpenModal}
              onRequest={handleRequest}
            />
          )}

          {/* Horizontal Scrolling Media Rows */}
          <div className={`relative z-20 ${displayedHeroItems.length > 0 ? '-mt-16 md:-mt-24' : 'pt-20 md:pt-24'} space-y-2 md:space-y-4 pb-20`}>
            {displayedSections.map((section) => (
              <MediaRow
                key={`${activeProfile?.id || 'default'}:${section.id}`}
                rowId={section.id}
                title={section.title}
                items={section.items}
                isTop10={section.isTop10}
                onPlay={handlePlay}
                onOpenModal={handleOpenModal}
                onRequest={handleRequest}
              />
            ))}

            {feedCursor && <div ref={feedSentinel} className="h-px" aria-hidden="true" />}
            {/* Watch Together Multi-Profile Blend */}
            {profiles.filter((p) => p.id !== activeProfile?.id).length > 0 && (
              <div className="relative z-20 px-4 md:px-12 pt-8 space-y-3">
                <div className="relative z-20 flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-neutral-200">Watch Together with:</span>
                  {profiles
                    .filter((p) => p.id !== activeProfile?.id)
                    .map((p) => {
                      const selected = watchTogetherTargetId === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={async () => {
                            if (selected) {
                              setWatchTogetherTargetId(null);
                              setWatchTogetherRow(null);
                              return;
                            }
                            setWatchTogetherTargetId(p.id);
                            setWatchTogetherLoading(true);
                            try {
                              const res = await apiFetch(`/api/recommendations?togetherWith=${encodeURIComponent(p.id)}`);
                              if (res.ok) {
                                const d = await res.json();
                                if (Array.isArray(d?.items)) {
                                  setWatchTogetherRow({
                                    title: d.title || `Watch Together with ${p.name}`,
                                    items: d.items,
                                    aiCurated: Boolean(d.aiCurated),
                                  });
                                }
                              }
                            } catch {
                              setWatchTogetherRow(null);
                            } finally {
                              setWatchTogetherLoading(false);
                            }
                          }}
                          className={`px-3 py-1 rounded-full text-xs font-medium border transition ${
                            selected
                              ? 'bg-emerald-600/30 border-emerald-500 text-emerald-200'
                              : 'bg-neutral-900 border-neutral-800 text-neutral-300 hover:border-neutral-600'
                          }`}
                        >
                          {p.name}
                        </button>
                      );
                    })}
                  {watchTogetherTargetId && (
                    <button
                      type="button"
                      onClick={() => { setWatchTogetherTargetId(null); setWatchTogetherRow(null); }}
                      className="text-xs text-neutral-400 hover:text-white px-2"
                    >
                      Clear
                    </button>
                  )}
                  {watchTogetherLoading && <span className="text-xs text-neutral-400">Blending…</span>}
                </div>
                {watchTogetherRow && watchTogetherRow.items.length > 0 && (
                  <div className="-mx-4 md:-mx-12">
                    <MediaRow
                      rowId="watch-together-live"
                      title={watchTogetherRow.aiCurated ? `${watchTogetherRow.title} · AI Curated` : watchTogetherRow.title}
                      items={watchTogetherRow.items}
                      onPlay={handlePlay}
                      onOpenModal={handleOpenModal}
                      onRequest={handleRequest}
                    />
                  </div>
                )}
              </div>
            )}
            {/* Custom Collections Browser */}
            <div className="relative z-20 px-4 md:px-12 pt-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-white">Collections</h2>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="New collection name"
                    value={newCollectionName}
                    onChange={(e) => setNewCollectionName(e.target.value)}
                    className="bg-neutral-900 border border-neutral-800 rounded-lg px-3 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const trimmed = newCollectionName.trim();
                      if (!trimmed) return;
                      try {
                        const res = await apiFetch('/api/collections', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ name: trimmed }),
                        });
                        const d = await res.json().catch(() => ({}));
                        if (!res.ok) {
                          setLoadError(d.error || 'Could not create collection.');
                          return;
                        }
                        if (Array.isArray(d?.collections)) setCollections(d.collections);
                        if (d?.collection?.id) setSelectedCollectionId(d.collection.id);
                        setNewCollectionName('');
                      } catch {
                        setLoadError('Could not create collection.');
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-xs font-semibold text-white"
                  >
                    + Create Collection
                  </button>
                </div>
              </div>
              {collections.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {collections.map((col) => (
                    <div key={col.id} className="flex items-center gap-1 rounded-full border border-neutral-800 bg-neutral-900/80 px-3 py-1 text-xs">
                      <button
                        type="button"
                        onClick={() => setSelectedCollectionId(selectedCollectionId === col.id ? null : col.id)}
                        className={`font-semibold ${selectedCollectionId === col.id ? 'text-red-400' : 'text-neutral-200 hover:text-white'}`}
                      >
                        {col.name} ({col.itemIds.length})
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await apiFetch(`/api/collections?id=${encodeURIComponent(col.id)}`, { method: 'DELETE' });
                            const d = await res.json().catch(() => ({}));
                            if (!res.ok) {
                              setLoadError(d.error || 'Could not delete collection.');
                              return;
                            }
                            if (Array.isArray(d?.collections)) setCollections(d.collections);
                            if (selectedCollectionId === col.id) setSelectedCollectionId(null);
                          } catch {
                            setLoadError('Could not delete collection.');
                          }
                        }}
                        className="ml-1 text-neutral-500 hover:text-red-400"
                        title={`Delete ${col.name}`}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {selectedCollectionId && (() => {
                const activeCol = collections.find((c) => c.id === selectedCollectionId);
                if (!activeCol) return null;
                const allItemsMap = new Map<string, MediaItem>();
                for (const s of displayedSections) {
                  for (const it of s.items) allItemsMap.set(it.id, it);
                }
                const colItems = activeCol.itemIds.map((id) => allItemsMap.get(id)).filter((it): it is MediaItem => Boolean(it));
                return colItems.length > 0 ? (
                  <MediaRow
                    title={activeCol.name}
                    items={colItems}
                    onPlay={handlePlay}
                    onOpenModal={handleOpenModal}
                    onRequest={handleRequest}
                  />
                ) : (
                  <p className="text-xs text-neutral-500">No items in &ldquo;{activeCol.name}&rdquo; yet. Open any title and use + Collection.</p>
                );
              })()}
            </div>
          </div>

          {/* Footer */}
          <footer className="px-4 md:px-12 py-12 pb-24 md:pb-12 border-t border-neutral-800/60 text-xs text-neutral-500 space-y-4">
            <div className="flex flex-wrap gap-6">
              <span className="hover:text-neutral-400 cursor-pointer">Audio and Subtitles</span>
              <span className="hover:text-neutral-400 cursor-pointer">Help Center</span>
              <span className="hover:text-neutral-400 cursor-pointer">Proxmox LXC Docs</span>
              <span className="hover:text-neutral-400 cursor-pointer">Native Media Engine</span>
              <span className="hover:text-neutral-400 cursor-pointer">TMDB Discovery</span>
            </div>
            <p className="text-[11px]">
              &copy; {new Date().getFullYear()} {process.env.NEXT_PUBLIC_APP_NAME || 'HomeStream'}. Built for self-hosted streaming on Proxmox LXC.
            </p>
          </footer>
        </div>
      )}

      {music && !activeProfile?.isKids && <MusicPlayer tracks={music.tracks} startIndex={music.index} onClose={()=>setMusic(null)}/>}
      {/* Media Detail Modal */}
      {modalItem && (
        <MediaModal
          item={modalItem}
          onClose={handleCloseModal}
          onPlay={handlePlay}
          onRequest={handleRequest}
        />
      )}

      {/* Request Dialog */}
      {requestItem && (
        <RequestDialog
          item={requestItem}
          target={requestTarget}
          onClose={() => {
            setRequestItem(null);
            setRequestTarget(undefined);
          }}
          onSuccess={handleRequestSuccess}
        />
      )}

      {loadError && !isServerSetupOpen && !authStatus.requiresAuth && <div role="alert" className="fixed bottom-8 left-8 right-8 z-40 rounded-lg bg-neutral-900 p-5 border border-red-800"><p>{loadError}</p><button onClick={() => loadHomeData()}>Try again</button></div>}

      {/* Initial Setup & Server Settings Modal */}
      <InitialSetupModal
        isOpen={isServerSetupOpen}
        onClose={() => setIsServerSetupOpen(false)}
        onComplete={() => loadHomeData()}
      />

      {/* External Authentication Modal */}
      {authStatus.requiresAuth && !authStatus.isAuthenticated && (
        <AuthModal
          appName={configuredAppName}
          onSuccess={() => {
            checkAuth();
            refreshProfiles();
            loadHomeData();
          }}
        />
      )}
    </main>
  );
}
