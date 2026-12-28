import { NextRequest, NextResponse } from 'next/server';
import { getBackendUrl, getForwardedHeaders } from '@/lib/tv-api';

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const username = (formData.get('username') as string) || '';
    const password = (formData.get('password') as string) || '';

    if (!username.trim()) {
      return new NextResponse(null, {
        status: 303,
        headers: { Location: '/tv/login?error=Username%20is%20required' },
      });
    }

    const fwd = await getForwardedHeaders();
    const reqProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase()
      || (request.nextUrl.protocol === 'https:' ? 'https' : 'http');
    const isHttps = reqProto === 'https';

    const res = await fetch(`${getBackendUrl()}/api/v1/auth`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': fwd['x-forwarded-for'] || '0.0.0.0',
        'x-forwarded-proto': reqProto,
        ...(fwd.origin ? { origin: fwd.origin } : { origin: request.nextUrl.origin }),
      },
      body: JSON.stringify({
        username: username.trim(),
        password: password || '',
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      const errMsg = encodeURIComponent(data.error || 'Invalid username or password');
      return new NextResponse(null, {
        status: 303,
        headers: { Location: `/tv/login?error=${errMsg}` },
      });
    }

    const response = new NextResponse(null, {
      status: 303,
      headers: { Location: data.needsProfileSetup ? '/tv/profiles' : '/tv' },
    });

    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const raw of setCookies) {
      const [pair] = raw.split(';');
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = decodeURIComponent(pair.slice(eq + 1).trim());
      if (name === 'homeflix_session') {
        response.cookies.set('homeflix_session', value, {
          path: '/',
          maxAge: 30 * 24 * 60 * 60,
          sameSite: 'lax',
          httpOnly: true,
          secure: isHttps,
        });
      } else if (name === 'homeflix_profile_id') {
        response.cookies.set('homeflix_profile_id', value, {
          path: '/',
          maxAge: 30 * 24 * 60 * 60,
          sameSite: 'lax',
          httpOnly: false,
          secure: isHttps,
        });
      }
    }

    return response;
  } catch {
    return new NextResponse(null, {
      status: 303,
      headers: { Location: '/tv/login?error=Server%20connection%20failed' },
    });
  }
}
