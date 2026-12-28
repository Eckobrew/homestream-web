import { NextRequest, NextResponse } from 'next/server';

export async function POST(request: NextRequest) {
  const response = NextResponse.redirect(new URL('/tv/login', request.url), 303);
  response.cookies.set('homeflix_session', '', { path: '/', maxAge: 0 });
  response.cookies.set('homeflix_profile_id', '', { path: '/', maxAge: 0 });
  return response;
}
