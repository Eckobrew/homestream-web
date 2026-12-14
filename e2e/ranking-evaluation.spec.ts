import { test, expect } from '@playwright/test';

test('ranking diagnostics shows collection, nullable metrics and model comparisons without promotion', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  let ranking: Record<string, unknown> | null = null;
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  await page.route('**/api/v1/auth', route => route.fulfill({ json: { canManageIntegrations: true, isLocalOrTailscale: true, isAuthenticated: true } }));
  await page.route('**/api/v1/profiles**', route => route.fulfill({ json: { profiles: [{ id: 'admin', name: 'Admin', isAdministrator: true }], activeProfileId: 'admin' } }));
  await page.route('**/api/v1/config', route => route.fulfill({ json: { isConfigured: true, isSetupNeeded: false } }));
  await page.route('**/api/v1/auto-requests', route => route.fulfill({ status: 503, json: {} }));
  await page.route('**/api/v1/recommendations**', route => route.fulfill({ json: { sources: [], diagnostics: {
    generatedAt: Date.now(), windowDays: 7, note: '', miniLM: { mode: 'shadow', cachedEmbeddings: 0, latest: [], evaluation: null },
    rankingEvaluation: { snapshots: 2, bytes: 1000, retentionDays: 7, report: ranking },
    worker: { status: 'healthy', updated: null, rssBytes: null }, api: { rssBytes: 1024, uptimeSeconds: 10 },
    artwork: { entries: 0, bytes: 0, limitBytes: 1048576 }, providers: [], jobs: [], metrics: [],
  } } }));
  await page.goto('/admin?section=diagnostics', { waitUntil: 'domcontentloaded' });
  const panel = page.getByRole('region', { name: 'End-to-end ranking evaluation' });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('status')).toContainText('24-hour');
  await expect(panel.getByRole('link', { name: 'Download report' })).toHaveCount(0);
  const metrics = { recall20: null, recall50: null, ndcg10: null, uniqueTitles: 100, rows: 10, genreCoverage50: 5, duplicateFraction: 0.1, replayMs: 4, maxReplayMs: 7 };
  ranking = { generatedAt: Date.now(), passed: false, reasons: ['Need more held-out watches'], evaluated: 0, opportunities: 1, pending: 1,
    holdoutTitles: 0, candidateMisses: 0, servingParity: true, semanticCoverage: 1, recallLift95: null,
    arms: { baseline: metrics, minilm: metrics, learned: metrics }, profiles: [],
    runtime: { totalMs: 12, rssBeforeMb: 200, rssAfterMb: 201 }, limitations: ['Observed watches are not a randomised trial.'] };
  await page.getByRole('button', { name: 'Refresh diagnostics', exact: true }).click();
  await expect(panel).toContainText('Not approved');
  await expect(panel).toContainText('Need more held-out watches');
  await expect(panel).toContainText('Production baseline');
  await expect(panel).toContainText('Baseline + MiniLM');
  await expect(panel).toContainText('Learned shadow ranker');
  await expect(panel).toContainText('Not measured');
  await expect(panel.getByRole('link', { name: 'Download report' })).toHaveAttribute('href', '/api/recommender?export=ranking-report');
  expect(errors).toEqual([]);
});
