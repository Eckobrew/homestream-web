import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const HOP_BY_HOP_REQUEST_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'te',
  'upgrade',
  'proxy-authenticate',
  'proxy-authorization',
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-proto',
  'x-forwarded-host',
  'x-real-ip',
  'cf-connecting-ip',
]);

const STRIP_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'content-encoding',
]);

const SAFE_METHOD_RE = /^[a-zA-Z0-9_-]+(?:\.view)?$/;

async function proxyToBackend(request: NextRequest, pathSegments: string[]) {
  if (pathSegments.length !== 1 || !SAFE_METHOD_RE.test(pathSegments[0])) {
    return NextResponse.json({ error: 'Invalid Subsonic method' }, { status: 404 });
  }
  const backend = (process.env.HOMESTREAM_BACKEND_URL || 'http://127.0.0.1:3001').replace(/\/+$/, '');
  const backendUrl = new URL(backend);
  const target = new URL(`/rest/${encodeURIComponent(pathSegments[0])}`, backendUrl);
  if (target.origin !== backendUrl.origin || !target.pathname.startsWith('/rest/')) {
    return NextResponse.json({ error: 'Invalid destination' }, { status: 400 });
  }
  target.search = request.nextUrl.search;

  const headers = new Headers();
  for (const [k, v] of request.headers.entries()) {
    const lower = k.toLowerCase();
    if (HOP_BY_HOP_REQUEST_HEADERS.has(lower) || lower.startsWith('proxy-')) continue;
    headers.set(k, v);
  }

  const init: RequestInit = {
    method: request.method,
    headers,
    signal: request.signal,
    redirect: 'manual',
  };
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    init.body = await request.arrayBuffer();
  }

  try {
    const upstream = await fetch(target.toString(), init);
    const hadContentEncoding = upstream.headers.has('content-encoding');
    const outHeaders = new Headers();
    for (const [k, v] of upstream.headers.entries()) {
      const lower = k.toLowerCase();
      if (STRIP_RESPONSE_HEADERS.has(lower)) continue;
      if (hadContentEncoding && lower === 'content-length') continue;
      outHeaders.set(k, v);
    }
    return new Response(upstream.body, {
      status: upstream.status,
      headers: outHeaders,
    });
  } catch {
    return NextResponse.json({ error: 'Upstream backend unavailable' }, { status: 502 });
  }
}

export async function GET(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxyToBackend(request, (await context.params).path);
}

export async function HEAD(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxyToBackend(request, (await context.params).path);
}

export async function POST(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxyToBackend(request, (await context.params).path);
}

export async function OPTIONS(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxyToBackend(request, (await context.params).path);
}
