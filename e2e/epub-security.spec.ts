import { test, expect } from '@playwright/test';
import { sanitizeEpubDocument } from '../src/lib/epub-security';

test('EPUB policy blocks external resources, refreshes, forms and scripts before the chapter loads', async ({ page }) => {
  const requests: string[] = [];
  await page.route('https://epub-untrusted.invalid/**', route => { requests.push(route.request().url()); return route.fulfill({ body: '' }); });
  await page.setContent('<!doctype html><html><body></body></html>');
  const sanitized = await page.evaluate(({ source }) => {
    const doc = new DOMParser().parseFromString(`<html><head>
      <meta http-equiv="Content-Security-Policy" content="default-src * 'unsafe-inline'">
      <meta http-equiv="refresh" content="0; url=https://epub-untrusted.invalid/redirect">
      <style>body { background-image: url(https://epub-untrusted.invalid/style); }</style>
      </head><body onload="parent.__epubExecuted=true">
      <script>parent.__epubExecuted=true</script>
      <img src="https://epub-untrusted.invalid/image">
      <iframe src="https://epub-untrusted.invalid/frame"></iframe>
      <form action="https://epub-untrusted.invalid/form"><button>Submit</button></form>
      <p>Chapter text survives</p></body></html>`, 'text/html');
    const sanitize = new Function(`return (${source})`)() as (document: Document) => void;
    sanitize(doc);
    return doc.documentElement.outerHTML;
  }, { source: sanitizeEpubDocument.toString() });
  await page.evaluate(html => {
    const frame = document.createElement('iframe'); frame.id = 'epub-security-test';
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2147483647;background:#fff;';
    frame.srcdoc = html; document.body.append(frame);
  }, sanitized);
  const chapter = page.frameLocator('#epub-security-test');
  await expect(chapter.locator('p')).toHaveText('Chapter text survives');
  await chapter.getByRole('button', { name: 'Submit' }).click();
  expect(requests).toEqual([]);
  expect(await page.evaluate(() => (window as unknown as { __epubExecuted?: boolean }).__epubExecuted)).toBeUndefined();
  await expect(chapter.locator('meta[http-equiv="refresh"]')).toHaveCount(0);
});
