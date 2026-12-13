/** Cards do not need original-resolution TMDB backdrops. Keep scoped artwork URLs intact. */
export function cardArtwork(raw?: string): string | undefined {
  if (!raw) return raw;
  const resize = (value: string) => {
    try {
      const url = new URL(value);
      if (url.origin !== 'https://image.tmdb.org') return value;
      const match = /^\/t\/p\/(original|w(\d+))\//.exec(url.pathname);
      if (match && (match[1] === 'original' || Number(match[2]) > 780)) {
        url.pathname = url.pathname.replace(/^\/t\/p\/[^/]+\//, '/t/p/w780/');
        return url.href;
      }
    } catch { /* Relative and scoped artwork is served unchanged. */ }
    return value;
  };
  try {
    const url = new URL(raw, 'https://homestream.invalid');
    if (url.origin === 'https://homestream.invalid' && /^\/api\/(?:mobile\/v1\/|v1\/)?image$/.test(url.pathname)) {
      const source = url.searchParams.get('url');
      if (source && url.searchParams.size === 1) {
        const thumbnail = resize(source);
        if (thumbnail !== source) {
          url.searchParams.set('url', thumbnail);
          return url.pathname + url.search;
        }
      }
    }
  } catch { /* Preserve unrecognised artwork references. */ }
  return resize(raw);
}
