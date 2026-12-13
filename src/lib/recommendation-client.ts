import { createClientId } from '@/lib/client-id';
import { apiFetch } from '@/api/client';
import type { MediaItem } from '@/types';

export interface TasteState { ratings: Array<{ key: string; item: MediaItem; rating: number }>; setupDone: boolean; variant: string; metrics: Array<{ event: string; count: number; seconds: number }>; }
export interface Presentation { id: string; posterUrl?: string; backdropUrl?: string; posterArtwork?: string; backdropArtwork?: string; }
const attemptTimes = new Map<string, number>();
const origins = new Map<string, NonNullable<MediaItem['recommendation']>>();
let profile = '', generation = 0;
let state: TasteState | undefined;
let pendingState: Promise<TasteState> | undefined;
const impressions = new Map<string, number>();
const listeners = new Set<() => void>();
const presentationCache = new Map<string, Presentation | null>();
const presentationPending = new Map<string, Promise<Presentation | null>>();
let artworkQueue: Array<{ item: MediaItem; resolve: (value: Presentation | null) => void }> = [];
let artworkRunning = false, artworkTimer: ReturnType<typeof setTimeout> | undefined;
let events: Array<{ item: MediaItem; event: string; rowId?: string; artwork?: string; recommendation?: MediaItem['recommendation']; sessionId?: string; playableId?: string }> = [];
let eventTimer: ReturnType<typeof setTimeout> | undefined;
const url = () => `/api/recommendations${profile ? `?userId=${encodeURIComponent(profile)}` : ''}`;
export const learningItemKey = (item: MediaItem) => {
  const parsed = /^tmdb-(?:(movie|tv|ep)-)?(\d+)(?:-\d+-\d+)?$/.exec(item.id);
  return item.tmdbId || parsed ? `${item.type === 'Movie' ? 'Movie' : 'Series'}:${item.tmdbId || Number(parsed![2])}` : item.id;
};
export function setRecommendationProfile(id?: string) {
  if ((id || '') === profile) return;
  profile = id || ''; origins.clear(); attemptTimes.clear(); impressions.clear(); generation++; state = undefined; pendingState = undefined; events = [];
  artworkQueue.forEach(entry => entry.resolve(null)); artworkQueue = [];
  presentationCache.clear(); presentationPending.clear();
  listeners.forEach(listener => listener());
  if (typeof window !== 'undefined') void loadTasteState().catch(() => {});
}
export function subscribeTaste(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export async function loadTasteState(force = false): Promise<TasteState> {
  if (!force && state) return state;
  if (!force && pendingState) return pendingState;
  const version = generation;
  const task = apiFetch(url()).then(async response => {
    if (!response.ok) throw new Error('Could not load your preferences');
    const raw = await response.json();
    const value = { ...raw, ratings: Array.isArray(raw.ratings) ? raw.ratings : [], metrics: Array.isArray(raw.metrics) ? raw.metrics : [], setupDone: Boolean(raw.setupDone) } as TasteState;
    if (version === generation) { state = value; listeners.forEach(listener => listener()); }
    return value;
  }).finally(() => { if (version === generation) pendingState = undefined; });
  pendingState = task;
  return task;
}
export const currentTasteState = () => state;
export async function updateTaste(action: 'rating' | 'setupDone' | 'reset', item?: MediaItem, rating?: number, onboarding = false) {
  const version = generation;
  const response = await apiFetch(url(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, item, rating, onboarding }) });
  if (!response.ok) throw new Error('Could not save your preferences');
  if (version !== generation) return;
  await loadTasteState(true);
  window.dispatchEvent(new Event('homestream-taste-updated'));
}
export function trackRecommendation(item: MediaItem, event: 'impression' | 'click' | 'detail' | 'attempt' | 'play' | 'failure', rowId?: string, artwork?: string, sessionId?: string, playableId?: string) {
  if (event === 'impression') {
    const key = `${item.id}:${rowId || ''}:${artwork || ''}`;
    if (Date.now() - (impressions.get(key) || 0) < 30 * 60 * 1000) return;
    impressions.set(key, Date.now());
    while (impressions.size > 2000) impressions.delete(impressions.keys().next().value!);
  }
  const key = learningItemKey(item), exposureKey = `${key}:${rowId || 'direct'}`;
  let recommendation = item.recommendation || (rowId ? origins.get(exposureKey) : origins.get(key));
  if (!recommendation) recommendation = { id: createClientId(), rowId: rowId || 'direct', artwork };
  if (artwork) recommendation = { ...recommendation, artwork };
  origins.set(exposureKey, recommendation);
  if (event !== 'impression') origins.set(key, recommendation);
  while (origins.size > 400) origins.delete(origins.keys().next().value!);
  if (event === 'attempt') {
    if (Date.now() - (attemptTimes.get(recommendation.id) || 0) < 1000) return;
    attemptTimes.set(recommendation.id, Date.now());
  }
  events.push({ item: compact(item), event, rowId, artwork, recommendation, sessionId, playableId });
  if (events.length >= 24) void flushEvents();
  else if (!eventTimer) eventTimer = setTimeout(() => { eventTimer = undefined; void flushEvents(); }, 1500);
}
async function flushEvents() {
  if (!events.length) return;
  const batch = events.splice(0, 32);
  try { await apiFetch(url(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'events', events: batch }), keepalive: true }); }
  catch { /* Recommendation measurement must never interrupt browsing. */ }
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => { void flushEvents(); });
function compact(item: MediaItem): MediaItem {
  return { id: item.id, title: item.title, type: item.type, tmdbId: item.tmdbId, genres: item.genres,
    year: item.year, durationMinutes: item.durationMinutes, source: item.source } as MediaItem;
}
export function requestPresentation(item: MediaItem): Promise<Presentation | null> {
  if (!item.tmdbId || item.source === 'native' || (typeof navigator !== 'undefined' && (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData)) return Promise.resolve(null);
  const cached = presentationCache.get(item.id);
  if (presentationCache.has(item.id)) return Promise.resolve(cached || null);
  const pending = presentationPending.get(item.id);
  if (pending) return pending;
  const task = new Promise<Presentation | null>(resolve => artworkQueue.push({ item, resolve }));
  presentationPending.set(item.id, task);
  if (!artworkTimer && !artworkRunning) artworkTimer = setTimeout(() => { artworkTimer = undefined; void runArtworkQueue(); }, 250);
  return task;
}
async function runArtworkQueue() {
  if (artworkRunning || !artworkQueue.length) return;
  artworkRunning = true;
  const batch = artworkQueue.splice(0, 6), version = generation;
  try {
    const response = await apiFetch(url(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'presentation', items: batch.map(entry => compact(entry.item)) }) });
    const data = response.ok ? await response.json() : { items: [] };
    for (const entry of batch) {
      const selected = version === generation ? data.items?.find((candidate: Presentation) => candidate.id === entry.item.id) || null : null;
      if (version === generation) { presentationCache.set(entry.item.id, selected); while (presentationCache.size > 200) presentationCache.delete(presentationCache.keys().next().value!); }
      entry.resolve(selected);
    }
  } catch { batch.forEach(entry => entry.resolve(null)); }
  finally {
    if (version === generation) batch.forEach(entry => presentationPending.delete(entry.item.id));
    artworkRunning = false;
    if (artworkQueue.length) void runArtworkQueue();
  }
}

export async function saveTasteSetup(items: MediaItem[]) {
  const version = generation;
  const response = await apiFetch(url(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'setup', items: items.map(compact) }) });
  if (!response.ok) throw new Error('Could not save choices');
  if (version !== generation) return;
  await loadTasteState(true);
  window.dispatchEvent(new Event('homestream-taste-updated'));
}

export function playbackRecommendation(item: MediaItem): MediaItem {
  return { ...item, recommendation: item.recommendation || origins.get(learningItemKey(item)) };
}
