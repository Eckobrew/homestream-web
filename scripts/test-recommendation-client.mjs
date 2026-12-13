import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const idSource = await readFile(new URL('../src/lib/client-id.ts', import.meta.url), 'utf8');
const idJs = ts.transpileModule(idSource, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
const idModule = `data:text/javascript;base64,${Buffer.from(idJs).toString('base64')}`;

const requests = [];
let active = 0, maximumActive = 0, stateRequests = 0;
globalThis.__recommendationApi = async (url, init) => {
  const body = init?.body ? JSON.parse(init.body) : null;
  requests.push({ url, body });
  if (!body) { stateRequests++; return { ok: true, json: async () => ({ ratings: [], setupDone: true, metrics: [] }) }; }
  if (body.action === 'presentation') {
    active++; maximumActive = Math.max(maximumActive, active);
    await new Promise(resolve => setTimeout(resolve, 20));
    active--;
    return { ok: true, json: async () => ({ items: body.items.map(item => ({ id: item.id, posterUrl: '/fixture.png' })) }) };
  }
  return { ok: true, json: async () => ({ success: true }) };
};
const code = (await readFile(new URL('../src/lib/recommendation-client.ts', import.meta.url), 'utf8'))
  .replaceAll('@/lib/client-id', idModule)
  .replace("import { apiFetch } from '@/api/client';", 'const apiFetch = globalThis.__recommendationApi;');
const js = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
const client = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const item = id => ({ id: `tmdb-movie-${id}`, tmdbId: id, title: `Title ${id}`, genres: ['Drama'], source: 'tmdb', type: 'Movie' });
client.setRecommendationProfile('alice');
await Promise.all([client.loadTasteState(), client.loadTasteState(), client.loadTasteState()]);
assert.equal(stateRequests, 1, 'all visible cards share one taste-state request');
const results = await Promise.all(Array.from({ length: 15 }, (_, index) => client.requestPresentation(item(index + 1))));
assert.equal(results.length, 15); assert.ok(results.every(Boolean));
assert.equal(maximumActive, 1, 'artwork batches must not run concurrently');
const artwork = requests.filter(entry => entry.body?.action === 'presentation');
assert.deepEqual(artwork.map(entry => entry.body.items.length), [6, 6, 3]);
await client.requestPresentation(item(1));
assert.equal(requests.filter(entry => entry.body?.action === 'presentation').length, 3, 'artwork is cached between row mounts');
for (let index = 0; index < 24; index++) client.trackRecommendation(item(index + 1), 'impression', 'row-one');
for (let index = 0; index < 24; index++) client.trackRecommendation(item(index + 1), 'impression', 'row-one');
assert.equal(requests.filter(entry => entry.body?.action === 'events').length, 1, 'remounting a card must not duplicate its impression');
assert.equal(requests.find(entry => entry.body?.action === 'events').body.events.length, 24);
const queued = client.requestPresentation(item(99));
client.setRecommendationProfile('bob');
assert.equal(await queued, null, 'queued artwork from a previous profile must be discarded');
await client.loadTasteState();
assert.equal(stateRequests, 2);
assert.match(requests.at(-1).url, /userId=bob$/);
console.info('Recommendation requests are shared, artwork batches are bounded and cached, impressions deduplicate, and profile changes discard queued work');

const { createClientId } = await import(idModule);
const cryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
try {
  const currentCrypto = globalThis.crypto;
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues: currentCrypto.getRandomValues.bind(currentCrypto) } });
  const ids = Array.from({ length: 200 }, () => createClientId());
  assert.equal(new Set(ids).size, 200);
  assert.ok(ids.every(id => /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)));
  console.log('Plain HTTP correlation IDs work without crypto.randomUUID');
} finally { Object.defineProperty(globalThis, 'crypto', cryptoDescriptor); }
