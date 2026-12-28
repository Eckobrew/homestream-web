import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

async function loadTs(relPath, replacements = {}) {
  let code = await readFile(new URL(relPath, import.meta.url), 'utf8');
  for (const [from, to] of Object.entries(replacements)) {
    code = code.replaceAll(from, to);
  }
  const js = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
}

// 1. /rest/[...path]/route.ts traversal & method validation
const mockNextServer = `data:text/javascript;base64,${Buffer.from(`
  export class NextResponse extends Response {
    static json(body, init = {}) {
      return new Response(JSON.stringify(body), {
        status: init.status || 200,
        headers: { 'content-type': 'application/json' },
      });
    }
  }
`).toString('base64')}`;

const restRoute = await loadTs('../src/app/rest/[...path]/route.ts', {
  'next/server': mockNextServer,
});
const makeReq = (url, method = 'GET') => Object.assign(new Request(url, { method }), { nextUrl: new URL(url) });

const prevFetch = globalThis.fetch;
const seenUrls = [];
globalThis.fetch = async (url) => {
  seenUrls.push(String(url));
  return new Response(JSON.stringify({ ok: true }), { status: 200 });
};
try {
  for (const bad of [['..', 'api', 'v1', 'config'], ['../secret'], ['ping/extra'], ['bad method']]) {
    const res = await restRoute.GET(makeReq('http://local/rest/bad'), { params: Promise.resolve({ path: bad }) });
    assert.equal(res.status, 404, `expected 404 for ${JSON.stringify(bad)}`);
  }
  assert.equal(seenUrls.length, 0);

  const ok = await restRoute.GET(makeReq('http://local/rest/ping.view?f=json'), { params: Promise.resolve({ path: ['ping.view'] }) });
  assert.equal(ok.status, 200);
  assert.equal(seenUrls.length, 1);
  assert.ok(seenUrls[0].endsWith('/rest/ping.view?f=json'));
} finally {
  globalThis.fetch = prevFetch;
}

// 2. tv-api.ts fail-closed auth & XFF sanitization
const mockSubtitleOptions = `data:text/javascript;base64,${Buffer.from('export const subtitleOptionLabel = (s) => s?.label || "";').toString('base64')}`;
const mockNav = `data:text/javascript;base64,${Buffer.from('export const redirect = (u) => { throw new Error("REDIRECT:" + u); };').toString('base64')}`;
let mockHeaders = new Headers({ 'x-forwarded-for': 'evil, 10.0.0.1' });
const mockNextHeaders = `data:text/javascript;base64,${Buffer.from(`
  export const cookies = async () => ({ toString: () => 'homeflix_session=fake' });
  export const headers = async () => globalThis.__testTvHeaders;
`).toString('base64')}`;
globalThis.__testTvHeaders = mockHeaders;
const tvApi = await loadTs('../src/lib/tv-api.ts', {
  '@/player/subtitle-options': mockSubtitleOptions,
  'next/headers': mockNextHeaders,
  'next/navigation': mockNav,
  '@/types': `data:text/javascript;base64,${Buffer.from('export {};').toString('base64')}`,
});

const hdrsInvalid = await tvApi.getForwardedHeaders();
assert.equal(hdrsInvalid['x-forwarded-for'], '0.0.0.0');
globalThis.__testTvHeaders = new Headers({ 'x-forwarded-for': '203.0.113.5, 10.0.0.1' });
const hdrsValid = await tvApi.getForwardedHeaders();
assert.equal(hdrsValid['x-forwarded-for'], '203.0.113.5, 10.0.0.1');

globalThis.fetch = async () => new Response('unauthorized', { status: 401 });
try {
  const auth401 = await tvApi.fetchTvAuth();
  assert.equal(auth401.requiresAuth, true);
  assert.equal(auth401.isAuthenticated, false);
  assert.equal(auth401.isLocalOrTailscale, false);

  globalThis.fetch = async () => { throw new Error('network down'); };
  const authErr = await tvApi.fetchTvAuth();
  assert.equal(authErr.requiresAuth, true);
  assert.equal(authErr.isAuthenticated, false);
  assert.equal(authErr.isLocalOrTailscale, false);
} finally {
  globalThis.fetch = prevFetch;
  delete globalThis.__testTvHeaders;
}

// 3. BuiltinPlayer.tsx TDZ regression check
const playerSrc = await readFile(new URL('../src/components/BuiltinPlayer.tsx', import.meta.url), 'utf8');
const epDeclIdx = playerSrc.indexOf('const [activeEpisode, setActiveEpisode] = useState');
const streamInitIdx = playerSrc.indexOf('const [streamUrl, setStreamUrl] = useState');
assert.ok(streamInitIdx > 0 && epDeclIdx > streamInitIdx);
assert.ok(!playerSrc.slice(streamInitIdx, epDeclIdx).includes('activeEpisode'), 'streamUrl initializer must not reference activeEpisode before initialization');
assert.ok(playerSrc.includes('playbackOffsetRef') && playerSrc.includes('isCastingRef'), 'SyncPlay polling must read live refs');

console.log('Web audit regression checks passed (/rest traversal, tv-api fail-closed/XFF, BuiltinPlayer TDZ)');
