import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export function middleware(request: NextRequest) {
  const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const hostname = request.nextUrl.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const isLocalHost =
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    /^(fc|fd)/.test(hostname) ||
    /^fe[89ab]/.test(hostname) ||
    /^192\.168\.|^10\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(hostname);

  if (process.env.HOMESTREAM_FORCE_HTTPS === 'true' && proto === 'http' && !isLocalHost) {
    const configured = process.env.NEXT_PUBLIC_APP_URL;
    let targetHost = hostname;
    if (configured) {
      try { targetHost = new URL(configured).hostname; } catch {}
    }
    const httpsUrl = request.nextUrl.clone();
    httpsUrl.protocol = 'https:';
    httpsUrl.hostname = targetHost;
    httpsUrl.port = '';
    return NextResponse.redirect(httpsUrl, 308);
  }

  const { pathname } = request.nextUrl;
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-pathname', pathname);

  // Only check root homepage for Smart TV redirect
  if (pathname === '/') {
    const override = request.nextUrl.searchParams.get('mode');
    if (override === 'desktop') {
      return NextResponse.next({ request: { headers: requestHeaders } });
    }

    const ua = request.headers.get('user-agent') || '';
    const isSmartTv = /SmartTV|Tizen [1234]|Maple2012|Maple|Web0S|HbbTV|NetCast|Viera|BRAVIA/i.test(ua);

    if (isSmartTv) {
      const url = request.nextUrl.clone();
      url.pathname = '/tv';
      return NextResponse.redirect(url);
    }
  }

  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|icons/|api/|rest/).*)'],
};
