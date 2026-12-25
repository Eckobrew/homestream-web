import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const code = await readFile(new URL('../src/player/useMediaDelivery.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.ES2022 } }).outputText
  .replace(/^import .* from ['"]react['"];?$/m, '')
  .replace(/^import .* from ['"]hls.js['"];?$/m, '')
  .replace('export function useMediaDelivery', 'function useMediaDelivery');
const makeHook = new Function('useEffect', 'useRef', 'Hls', compiled + '\nreturn useMediaDelivery;');
for (const native of [true, false]) {
  let cleanup, player, loads = 0, pauses = 0, destroyed = false;
  const listeners = new Map();
  const video = {
    currentTime: 0, src: '',
    canPlayType: () => native ? 'probably' : '',
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: name => listeners.delete(name),
    load: () => loads++, pause: () => pauses++, play: () => Promise.resolve(),
    removeAttribute: () => { video.src = ''; },
  };
  class FakeHls {
    static isSupported() { return true; }
    static Events = { ERROR: 'error' };
    constructor() { player = this; }
    on() {}
    loadSource(url) { this.url = url; }
    attachMedia(element) { assert.equal(element, video); }
    destroy() { destroyed = true; }
  }
  const useDelivery = makeHook(effect => { cleanup = effect(); }, value => ({ current: value }), FakeHls);
  const hlsRef = { current: null };
  useDelivery({ url: '/fixture.m3u8', contentType: 'application/vnd.apple.mpegurl', videoRef: { current: video }, hlsRef,
    resumeSeconds: 10, setCurrentTime() {}, setIsLoadingStream() {}, setIsPlaying() {}, onError() {} });
  if (native) {
    assert.equal(video.src, '/fixture.m3u8');
    assert.equal(player, undefined, 'Native HLS must not start a JS demuxer');
    assert.equal(loads, 1);
  } else {
    assert.equal(player.url, '/fixture.m3u8');
    assert.equal(hlsRef.current, player);
  }
  listeners.get('canplay')();
  assert.equal(video.currentTime, 10);
  cleanup();
  assert.equal(pauses, 1);
  assert.equal(video.src, '');
  assert.equal(hlsRef.current, null);
  assert.equal(destroyed, !native);
  assert.equal(listeners.size, 0);
}
console.log('Native HLS preference, JS fallback, resume and resource cleanup passed');

const artworkSource = await readFile(new URL('../src/lib/card-artwork.ts', import.meta.url), 'utf8');
const artworkJs = ts.transpileModule(artworkSource, { compilerOptions: { module: ts.ModuleKind.ES2022 } }).outputText;
const { cardArtwork } = await import(`data:text/javascript;base64,${Buffer.from(artworkJs).toString('base64')}`);
const full = 'https://image.tmdb.org/t/p/original/backdrop.jpg';
assert.equal(cardArtwork(full), 'https://image.tmdb.org/t/p/w780/backdrop.jpg');
assert.equal(new URL(cardArtwork('/api/mobile/v1/image?url=' + encodeURIComponent(full)), 'https://fixture').searchParams.get('url'), 'https://image.tmdb.org/t/p/w780/backdrop.jpg');
for (const raw of ['/api/native/artwork?id=abc&ticket=private', '/api/mobile/v1/image?itemId=abc', '/api/mobile/v1/image?url=' + encodeURIComponent(full) + '&ticket=private', 'https://image.tmdb.org/t/p/w500/poster.jpg', 'https://other.example/t/p/original/image.jpg']) assert.equal(cardArtwork(raw), raw);
console.log('Thumbnail sizing preserves scoped, signed and non-TMDB artwork');

// Replacing a source while paused must not silently resume playback.
{
  const refs = [];
  let cursor = 0, cleanup, plays = 0, lastPlaying;
  const listeners = new Map();
  const video = {
    paused: true, currentTime: 0, src: '',
    canPlayType: () => 'probably',
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: name => listeners.delete(name),
    load() {}, removeAttribute() {},
    pause() { this.paused = true; },
    play() { this.paused = false; plays++; return Promise.resolve(); },
  };
  const useDelivery = makeHook(effect => { cleanup = effect(); }, value => {
    const index = cursor++;
    refs[index] ??= { current: value };
    return refs[index];
  }, {});
  const options = { url: '/first.m3u8', itemId: 'episode', contentType: 'application/vnd.apple.mpegurl',
    videoRef: { current: video }, hlsRef: { current: null }, resumeSeconds: 0,
    setCurrentTime() {}, setIsLoadingStream() {}, setIsPlaying(value) { lastPlaying = value; }, onError() {} };
  useDelivery(options); listeners.get('canplay')(); await Promise.resolve();
  assert.equal(plays, 1);
  video.pause(); cleanup(); cursor = 0;
  useDelivery({ ...options, url: '/replacement.m3u8' }); listeners.get('canplay')(); await Promise.resolve();
  assert.equal(plays, 1, 'source changes must preserve the paused state');
  assert.equal(lastPlaying, false);
  cleanup();
}

{
  const fallbackCode = await readFile(new URL('../src/player/usePlaybackFallback.ts', import.meta.url), 'utf8');
  const js = ts.transpileModule(fallbackCode, { compilerOptions: { module: ts.ModuleKind.ES2022 } }).outputText
    .replace(/^import .*$/gm, '').replace('export function usePlaybackFallback', 'function usePlaybackFallback');
  let argumentsSent, ready = false;
  const makeFallback = new Function('useEffect', 'useRef', 'useCallback', 'negotiatePlayback', js + '\nreturn usePlaybackFallback;');
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: () => ({ canPlayType: () => 'probably' }) };
  try {
    const hook = makeFallback(effect => effect(), value => ({ current: value }), fn => fn, async (...args) => {
      argumentsSent = args; return { streamUrl: '/fallback.m3u8' };
    });
    await hook('item', 'version', 2, '720p', 'owner')({ position: 42, ready() { ready = true; }, failed() { assert.fail('fallback failed'); }, finished() {} });
    assert.equal(ready, true);
    assert.deepEqual(argumentsSent.slice(3), [true, 'version', 2, undefined, '720p', 'owner', 42]);
  } finally { globalThis.document = previousDocument; }
}
console.log('Paused stream replacement and fallback track/quality/session preservation passed');
