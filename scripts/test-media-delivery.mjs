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
