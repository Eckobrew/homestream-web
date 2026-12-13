import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test('touch browsing keeps rows separate and detail overlays stop background scrolling', async ({ page }) => {
  const items = Array.from({ length: 30 }, (_, n) => ({
    id: `touch-${n}`, title: `Touch title ${n}`, type: 'Movie', source: 'native', status: 'available',
    overview: 'Touch browsing fixture', genres: [], posterUrl: '/demo-poster.svg', backdropUrl: '/demo-backdrop.svg',
  }));
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  await page.route('**/api/v1/profiles**', route => route.fulfill({ json: { profiles: [{ id: 'viewer', name: 'Viewer' }], activeProfileId: 'viewer' } }));
  await page.route('**/api/v1/config', route => route.fulfill({ json: { isConfigured: true, isSetupNeeded: false, mediaEngine: 'native' } }));
  await page.route('**/api/v1/home**', route => route.fulfill({ json: {
    sections: [0, 1].map(n => ({ id: `row-${n}`, title: `Touch row ${n}`, items })), heroItems: [],
  } }));
  await page.route('**/api/v1/media/touch-*', route => route.fulfill({ json: { item: items[0] } }));
  await page.goto('/');
  const rows = page.locator('.media-row');
  await expect(rows).toHaveCount(2);
  const boxes = await rows.evaluateAll(elements => elements.map(element => {
    const box = element.getBoundingClientRect(); return { top: box.top, bottom: box.bottom, height: box.height };
  }));
  expect(boxes[0].height).toBeLessThan(220);
  expect(boxes[1].top).toBeGreaterThanOrEqual(boxes[0].bottom);
  const track = rows.first().locator('.media-row-track');
  await expect(track).toHaveCSS('pointer-events', 'auto');
  const bounds = await track.boundingBox();
  if (!bounds) throw new Error('Touch row is not visible');
  const cdp = await page.context().newCDPSession(page);
  const y = bounds.y + bounds.height - 4; // Swipe the row's padding, between cards.
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 320, y }] });
  for (let x = 300; x >= 80; x -= 20) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => track.evaluate(element => element.scrollLeft)).toBeGreaterThan(100);
  await cdp.detach();
  await track.evaluate(async element => {
    // Let the browser finish the swipe before selecting a card; a tap during momentum only stops scrolling.
    let last = element.scrollLeft, settled = 0;
    const deadline = performance.now() + 2500;
    while (settled < 4 && performance.now() < deadline) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      const next = element.scrollLeft;
      settled = Math.abs(next - last) < 0.5 ? settled + 1 : 0; last = next;
    }
    element.scrollTo({ left: 0, behavior: 'instant' });
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await page.getByAltText('Touch title 0', { exact: true }).first().tap();
  await expect(page.locator('body')).toHaveCSS('overflow', 'hidden');
  const modal = page.locator('.fixed.inset-0.z-50').filter({ has: page.getByRole('button', { name: 'Close', exact: true }) });
  await expect(modal).toHaveCSS('backdrop-filter', 'none');
  await modal.getByRole('button', { name: 'Close', exact: true }).tap();
  await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden');
  await expect(page.locator('video')).toHaveCount(0);
});
