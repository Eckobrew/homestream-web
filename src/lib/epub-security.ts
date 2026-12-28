/** Apply policy to an inert chapter before epub.js creates its frame. */
export function sanitizeEpubDocument(doc: Document): void {
  if (!doc) return;
  doc.querySelectorAll('script, iframe, object, embed').forEach((el) => el.remove());
  doc.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      if (/^on/i.test(attr.name)) {
        el.removeAttribute(attr.name);
      } else if ((attr.name === 'href' || attr.name === 'src') && /^\s*javascript:/i.test(attr.value)) {
        el.removeAttribute(attr.name);
      }
    }
  });
  doc.querySelectorAll('meta[http-equiv]').forEach((el) => {
    if (['content-security-policy', 'refresh'].includes((el.getAttribute('http-equiv') || '').toLowerCase())) el.remove();
  });
  const head = doc.head || doc.documentElement;
  if (head) {
    const meta = doc.createElementNS('http://www.w3.org/1999/xhtml', 'meta');
    meta.setAttribute('http-equiv', 'Content-Security-Policy');
    meta.setAttribute('content', "default-src 'none'; style-src 'self' 'unsafe-inline' blob:; img-src 'self' data: blob:; font-src 'self' data: blob:; script-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none';");
    head.prepend(meta);
  }
}
