/** Browser subtitle reads must use this app's origin, preserving the signed resource unchanged. */
export function browserSubtitleSource(src: string): string {
  try {
    const url = new URL(src, 'https://homestream.invalid');
    if (!['http:', 'https:'].includes(url.protocol)) return src;
    const protectedResource = /^\/api\/(?:mobile\/v1\/|v1\/)?parental-resource$/.test(url.pathname);
    const nativeSubtitle = /^\/api\/(?:v1\/)?native\/stream$/.test(url.pathname) && url.searchParams.has('subtitle');
    return protectedResource || nativeSubtitle ? url.pathname + url.search + url.hash : src;
  } catch { return src; }
}
