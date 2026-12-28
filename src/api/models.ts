// Generated from backend models. Do not edit.
export type MediaType = 'Movie' | 'Series' | 'Episode';

export type AvailabilityStatus = 'available' | 'partially_available' | 'requested' | 'processing' | 'not_requested';

export interface SkipSegment {
  type: 'intro' | 'recap' | 'credits';
  startSeconds: number;
  endSeconds: number;
  title?: string;
}

export interface MediaAudioTrack {
  index: number;
  title: string;
  language?: string;
}

export interface MediaVersion {
  id: string;
  label: string;
  resolution?: string;
  videoCodec?: string;
  audioCodec?: string;
  fileSize?: number;
}

export interface SubtitleTrack {
  id: string;
  index: number;
  title: string;
  language: string;
  isDefault?: boolean;
  isForced?: boolean;
  burnIn?: boolean;
  src: string;
}

export interface Episode {
  locationType?: string;
  id: string;
  episodeNumber: number;
  seasonNumber: number;
  name: string;
  overview: string;
  durationMinutes: number;
  thumbnailUrl: string;
  playbackPositionTicks?: number;
  totalDurationTicks?: number;
  progressPercent?: number;
  played?: boolean;
  nativeId?: string;
  videoStreamUrl?: string;
  downloadStreamUrl?: string;
  airDate?: string;
  voteAverage?: number;
  tmdbId?: number;
  seriesId?: string;
  seriesName?: string;
  versions?: MediaVersion[];
  skipSegments?: SkipSegment[];
  trickplayUrl?: string;
}

export interface Season {
  id: string;
  seasonNumber: number;
  name: string;
  episodeCount: number;
  overview?: string;
  posterUrl?: string;
  airDate?: string;
  voteAverage?: number;
  episodes?: Episode[];
}

export interface CastMember {
  name: string;
  role: string;
  profileUrl?: string;
}

export interface MediaItem {
  recommendation?: { id: string; rowId: string; artwork?: string };
  playbackAvailability?: { state: 'unknown' | 'release_found' | 'playable' | 'unavailable' | 'temporary_failure'; checkedAt?: number; expiresAt?: number; reason?: string };
  id: string;
  title: string;
  originalTitle?: string;
  originalLanguage?: string;
  originCountries?: string[];
  keywords?: string[];
  overview: string;
  type: MediaType;
  posterUrl: string;
  backdropUrl: string;
  year?: number;
  releaseDate?: string;
  requestStatus?: string;
  requestedAt?: string;
  rating?: string; // e.g. "TV-MA", "PG-13"
  matchPercentage?: number; // e.g. 98
  communityRating?: number; // e.g. 8.6
  vibes?: string[];
  pacing?: string;
  mood?: string;
  cognitiveLoad?: 'light' | 'medium' | 'heavy';
  endingType?: string;
  aiHook?: string;
  aiReason?: string;
  aiRecap?: { upToLabel: string; summary: string };
  hasRecapAvailable?: boolean;
  durationMinutes?: number;
  genres: string[];
  seasonsCount?: number;
  source: 'native' | 'tmdb' | 'demo' | 'youtube';
  nativeId?: string;
  tmdbId?: number;
  playableEpisodeId?: string;
  versions?: MediaVersion[];
  skipSegments?: SkipSegment[];
  trickplayUrl?: string;
  status: AvailabilityStatus;
  played?: boolean;
  playbackPositionTicks?: number;
  totalDurationTicks?: number;
  progressPercent?: number; // 0 - 100 for Continue Watching
  cast?: CastMember[];
  director?: string;
  seriesId?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  seriesName?: string;
  seasons?: Season[];
  videoStreamUrl?: string;
  trailerKey?: string; // YouTube video key e.g. "dfeUzm6KF4g"
  trailerUrl?: string; // YouTube video URL
  resolution?: string;   // e.g. "4K UHD", "1080p HD", "720p HD", "HD", "SD"
  videoQuality?: string; // e.g. "4K", "1080p", "720p", "SD"
  audioQuality?: string; // e.g. "Dolby Atmos", "5.1 Surround", "7.1 Surround", "Stereo", "Mono"
  hasHdr?: boolean;
  isDownloading?: boolean;
  downloadProgress?: number; // 0 - 100
  downloadSpeed?: number;
  downloadEta?: number;
  downloaded?: number;
  torrentHash?: string;
  downloadStreamUrl?: string;
  mediaFiles?: DownloadingTorrentFile[];
}

export interface MediaRowSection {
  id: string;
  title: string;
  items: MediaItem[];
  isTop10?: boolean;
}



export interface DownloadingTorrentFile {
  index: number;
  name: string;
  size: number;
  progress: number;
  isMedia: boolean;
}

export interface DownloadingTorrentItem {
  hash: string;
  name: string;
  progress: number; // 0 to 1
  progressPercent: number; // 0 to 100
  downloadSpeed: number; // bytes/sec
  eta: number; // seconds
  state: string;
  size: number;
  downloaded: number;
  seqDl: boolean;
  fLPiecePrio: boolean;
  category?: string;
  tags?: string;
  streamable: boolean;
  streamUrl?: string;
  videoFile?: DownloadingTorrentFile;
  mediaFiles?: DownloadingTorrentFile[];
}

export interface UserProfile {
  isKids?: boolean;
  kidsDateOfBirth?: string;
  kidsRating?: 'U' | 'PG' | '12' | '15' | '18';
  avatarId?: string;
  id: string;
  name: string;
  avatarColor: string; // Tailwind gradient e.g. "from-red-600 to-red-800"
  avatarBg: string;    // Tailwind bg color e.g. "bg-red-600"
  initials: string;    // e.g. "NA"
  avatarUrl?: string;  // Profile avatar image URL if available
  isAdministrator?: boolean;
  historyUserId?: string;
  accountId?: string;
}

export interface RequestMediaPayload {
  mediaType: 'movie' | 'tv';
  mediaId: number; // TMDB ID
  seasons?: number[] | 'all'; // [1, 2, 3] or all
  is4k?: boolean;
  profileId?: number;
  serverId?: number;
}

export interface BookItem {
  id: string;
  foreignBookId: string;
  title: string;
  author: string;
  year?: number;
  overview: string;
  series: string;
  pageCount: number;
  rating: number;
  coverUrl: string;
  inLibrary: boolean;
  onShelf: boolean;
  formats: string[];
  readable: boolean;
  requestStatus?: string;
  moods?: string[];
  pacing?: string;
  moodMatchReason?: string;
}
export interface BookRequestItem {
  foreignBookId: string;
  bookId?: string;
  title: string;
  author: string;
  coverUrl: string;
  status: string;
  error?: string;
  createdAt: string;
}
export interface BookProgress {
  location: string;
  percent: number;
  updatedAt: string;
  format?: string;
  spineIndex?: number;
  spinePct?: number;
}

export interface MusicAlbum {
  id: string;
  title: string;
  artist: string;
  year?: number;
  releaseDate?: string;
  coverUrl?: string;
  inLibrary: boolean;
  isDownloaded?: boolean;
  requested: boolean;
  trackCount?: number;
  moods?: string[];
  energy?: string;
}
export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  trackNumber: number;
  discNumber: number;
  durationSeconds?: number;
  streamUrl: string;
  coverUrl?: string;
}
export interface BooksResponse { configured: boolean; books: BookItem[]; total: number; requests: BookRequestItem[]; moodRecommendations?: BookItem[]; }
export interface BookSearchResponse { books: BookItem[]; }
export interface BookDetailResponse { book: BookItem; progress: BookProgress | null; }
export interface BookQueueItem { id: string; bookId?: string; title: string; status: string; progress: number; timeLeft?: string; error?: string; }
export interface BookQueueResponse { queue: BookQueueItem[]; }
export interface MusicResponse { configured: boolean; albums: MusicAlbum[]; total: number; availableMoods?: string[]; }
export interface MusicAlbumResponse { album: MusicAlbum; tracks: MusicTrack[]; }

export interface PlaylistTrack {
  id: string;
  playlistId: string;
  trackId?: string;
  title: string;
  artist: string;
  album: string;
  durationSeconds: number;
  coverUrl?: string;
  spotifyTrackId?: string;
  position: number;
  status: 'pending' | 'searching' | 'downloading' | 'importing' | 'completed' | 'failed';
  errorMessage?: string;
  streamUrl?: string;
  createdAt: string;
}

export interface Playlist {
  id: string;
  profileId: string;
  name: string;
  description?: string;
  coverUrl?: string;
  spotifyId?: string;
  totalTracks: number;
  downloadedTracks: number;
  createdAt: string;
  updatedAt: string;
  tracks?: PlaylistTrack[];
}

export interface PlaylistsResponse {
  playlists: Playlist[];
  total: number;
}

export interface PlaylistDetailResponse {
  playlist: Playlist;
  tracks: PlaylistTrack[];
}
export interface RequestedItem {
  id: string;
  title: string;
  kind: 'movie' | 'tv' | 'music';
  source: 'tmdb' | 'qbittorrent' | 'slskd' | 'bookshelf' | 'radarr' | 'sonarr';
  status: string;
  artist?: string;
  posterUrl?: string;
  releaseDate?: string;
  requestedAt?: string;
  progress?: number;
  downloadSpeed?: number;
  etaSeconds?: number;
  media?: MediaItem;
}
export interface RequestedResponse { items: RequestedItem[]; warnings: string[]; updatedAt: string; }
export interface IntegrationSummary {
  id: 'qbittorrent' | 'slskd' | 'bookshelf' | 'radarr' | 'sonarr' | 'tmdb' | 'spotify' | 'trakt';
  name: string;
  url: string;
  configured: boolean;
  credentialSet: boolean;
  enabled?: boolean;
  username?: string;
  qualityProfileId?: number;
  qualityProfiles?: Array<{ id: number; name: string }>;
  qualityPreference?: 'mp3-320' | 'flac' | 'any-lossless' | 'mp3-any';
}
export interface IntegrationsResponse { integrations: IntegrationSummary[]; features?: { youtubeEnabled: boolean }; downloadsPath: string; booksPath?: string; musicPath?: string; }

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
  isMix?: boolean;
  mixPlaylistId?: string;
}

export interface YouTubeSearchResponse {
  results: YouTubeSearchResult[];
}

export interface YouTubeStreamResponse {
  videoId: string;
  streamUrl: string;
  title?: string;
  durationSeconds?: number;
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
  downloadCount?: number;
}

export interface YouTubeSubscriptionsResponse {
  subscriptions: YouTubeSubscription[];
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
  aiOneLiner?: string;
  aiSummary?: string[];
}

export interface YouTubeQueueResponse {
  queue: YouTubeDownloadItem[];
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

export interface YouTubeArchiveResponse {
  items: YouTubeArchiveItem[];
}

export interface AdminTorrentFile {
  index: number;
  name: string;
  size: number;
  progress: number;
  priority: number;
}

export interface AdminTorrentItem {
  hash: string;
  name: string;
  progress: number;
  progressPercent: number;
  downloadSpeed: number;
  uploadSpeed: number;
  eta: number;
  state: string;
  size: number;
  downloaded: number;
  uploaded: number;
  ratio: number;
  seeds: number;
  leechers: number;
  category: string;
  tags: string;
  seqDl: boolean;
  fLPiecePrio: boolean;
  addedOn?: number;
  savePath?: string;
  contentPath?: string;
  aiExplanation?: string;
  aiSuggestion?: string;
}

export interface AdminSystemDownloadItem {
  id: string;
  source: 'music' | 'books' | 'youtube' | 'slskd';
  kind: 'album' | 'playlist_track' | 'book' | 'youtube' | 'slskd_transfer';
  title: string;
  subtitle?: string;
  status: string;
  progressPercent: number;
  downloadSpeed?: number;
  etaSeconds?: number;
  size?: number;
  error?: string;
  requestedBy?: string;
  createdAt?: string;
  meta?: Record<string, string | number | undefined>;
  aiExplanation?: string;
  aiSuggestion?: string;
}

export interface AdminDownloadManagerResponse {
  qbittorrentConfigured: boolean;
  torrents: AdminTorrentItem[];
  systemDownloads: AdminSystemDownloadItem[];
  updatedAt: string;
}


