import { test, expect } from '@playwright/test';

test('long feeds keep a bounded number of cards mounted and preserve ranked row order', async ({ page }) => {
  const sections = Array.from({ length: 24 }, (_, row) => ({ id: `recommended-${row}`, title: `Ranked row ${row}`,
    items: Array.from({ length: 40 }, (_, index) => ({ id: `tmdb-movie-${row * 40 + index + 1}`, tmdbId: row * 40 + index + 1,
      title: `Title ${row * 40 + index + 1}`, type: 'Movie', source: 'tmdb', status: 'not_requested', genres: ['Drama'],
      overview: 'Recommendation fixture', posterUrl: '/demo-poster.svg', backdropUrl: '/demo-backdrop.svg' })) }));
  const batches: Array<{ action: string; items?: unknown[]; events?: Array<{ event: string }> }> = [];
  const ratings: Array<{ key: string; item: unknown; rating: number }> = [];
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  await page.route('**/api/v1/profiles**', route => route.fulfill({ json: { profiles: [{ id: 'viewer', name: 'Viewer' }], activeProfileId: 'viewer' } }));
  await page.route('**/api/v1/config', route => route.fulfill({ json: { isConfigured: true, isSetupNeeded: false, mediaEngine: 'native' } }));
  await page.route('**/api/v1/home**', route => route.fulfill({ json: { sections, heroItems: [] } }));
  await page.route('**/api/v1/categories/**', route => route.fulfill({ json: { sections: [] } }));
  await page.route('**/api/v1/recommendations**', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { ratings, setupDone: false, variant: 'balanced', metrics: [] } });
    const body = route.request().postDataJSON(); batches.push(body);
    return route.fulfill({ json: { success: true, items: [] } });
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const rows = page.locator('.media-row');
  await expect(rows).toHaveCount(24, { timeout: 15000 });
  await expect(rows.first().getByRole('heading', { level: 2 })).toHaveText('Ranked row 0');
  await expect(rows.nth(1).getByRole('heading', { level: 2 })).toHaveText('Ranked row 1');
  await expect(page.locator('.media-card').first()).toBeVisible();
  expect(await page.locator('.media-card').count()).toBeLessThan(180);
  // Wait for the measured visible-card dwell, not the hundreds of offscreen slots.
  await expect.poll(() => batches.filter(batch => batch.action === 'events').length).toBeGreaterThan(0);
  expect(batches.filter(batch => batch.action === 'presentation').every(batch => (batch.items?.length || 0) <= 6)).toBeTruthy();
  const impressions = batches.flatMap(batch => batch.events || []).filter(event => event.event === 'impression').length;
  expect(impressions).toBeLessThan(100);
  await rows.nth(20).scrollIntoViewIfNeeded();
  await expect(rows.nth(20).locator('.media-card').first()).toBeVisible();
  await expect.poll(() => page.locator('.media-card').count()).toBeLessThan(180);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(rows.first().locator('.media-card').first()).toBeVisible();
  await rows.first().locator('.media-card').first().hover();
  await expect(page.getByRole('button', { name: 'I like this', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Tune|Load more recommendations/i })).toHaveCount(0);
  await expect(page.getByText('Make this feel like you', { exact: true })).toHaveCount(0);
});

test('paged discovery retries pending snapshots and keeps keyboard focus inside details under slower rendering', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 2 });
  const item = (id: number) => ({ id: `tmdb-movie-${id}`, tmdbId:id,title:`Paged title ${id}`,type:'Movie',source:'tmdb',status:'not_requested',genres:['Drama'],overview:'Fixture overview',posterUrl:'/demo-poster.svg',backdropUrl:'/demo-backdrop.svg' });
  const rows=Array.from({length:12},(_,index)=>({id:`recommended-page-${index}`,title:`Page row ${index}`,items:Array.from({length:20},(_,at)=>item(index*20+at+1))}));
  let polls=0, pageFailures=0;
  await page.route('**/api/**',route=>route.fulfill({json:{}}));
  await page.route('**/api/v1/config',route=>route.fulfill({json:{isConfigured:true,isSetupNeeded:false,mediaEngine:'native'}}));
  await page.route('**/api/v1/profiles**',route=>route.fulfill({json:{profiles:[{id:'viewer',name:'Viewer'}],activeProfileId:'viewer'}}));
  await page.route('**/api/v1/recommendations**',route=>route.fulfill({json:{ratings:[],setupDone:true,metrics:[],items:[],success:true}}));
  await page.route('**/api/v1/media/tmdb-movie-*',route=>route.fulfill({json:{item:item(1)}}));
  await page.route('**/api/v1/home**',route=>{
    const cursor=new URL(route.request().url()).searchParams.get('cursor');
    if(!cursor) return route.fulfill({json:{sections:[{id:'recent-library',title:'Recently Added to Your Library',items:[item(999)]}],feedId:'fixture-feed',nextCursor:'pending',recommendationsPending:true}});
    if(cursor==='next' && pageFailures++===0) return route.fulfill({status:503,json:{error:'Temporary failure'}});
    if(cursor==='pending' && ++polls<3) return route.fulfill({json:{sections:[],feedId:'fixture-feed',nextCursor:'pending',recommendationsPending:true}});
    return route.fulfill({json:{sections:cursor==='next'?rows.slice(6):rows.slice(0,6),feedId:'fixture-feed',nextCursor:cursor==='next'?undefined:'next',recommendationsPending:false}});
  });
  await page.route('**/demo-backdrop.svg',async route=>{await new Promise(resolve=>setTimeout(resolve,150));await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="500" height="281"><rect width="500" height="281" fill="#333"/></svg>'});});
  await page.goto('/',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('heading',{name:'Page row 0',exact:true})).toBeVisible({timeout:20000});
  expect(polls).toBeGreaterThanOrEqual(3);
  await expect(page.getByRole('heading',{name:'Recently Added to Your Library',exact:true})).toHaveCount(1);
  expect(await page.locator('.media-card').count()).toBeLessThan(180);
  const art=page.getByRole('button',{name:'Details for Paged title 1',exact:true});
  await art.focus(); await art.press('Enter');
  const dialog=page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Close',exact:true})).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(()=>Boolean(document.activeElement?.closest('[role="dialog"]')))).toBeTruthy();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0); await expect(art).toBeFocused();
  await page.locator('.media-row').last().scrollIntoViewIfNeeded();
  await expect(page.getByRole('button',{name:/Load more recommendations|Retry loading|Tune/i})).toHaveCount(0);
  await expect(page.locator('.media-row')).toHaveCount(13,{timeout:15000});
  expect(pageFailures).toBeGreaterThanOrEqual(2);
  await cdp.detach();
});

test('background progress and expired cursors retain delivered rows', async ({page}) => {
  const row=(id:number,title=`Stable row ${id}`)=>({id:`recommended-stable-${id}`,title,items:[{id:`tmdb-movie-${id+1}`,tmdbId:id+1,title:`Title ${id}`,type:'Movie',source:'tmdb',status:'not_requested',genres:[],posterUrl:'/demo-poster.svg',backdropUrl:'/demo-backdrop.svg'}]});
  let expired=0,utilities=0,recovered=0;
  await page.route('**/api/**',route=>route.fulfill({json:{}}));
  await page.route('**/api/v1/profiles**',route=>route.fulfill({json:{profiles:[{id:'viewer',name:'Viewer'}],activeProfileId:'viewer'}}));
  await page.route('**/api/v1/config',route=>route.fulfill({json:{isConfigured:true,isSetupNeeded:false,mediaEngine:'native'}}));
  await page.route('**/api/v1/home**',route=>{
    const query=new URL(route.request().url()).searchParams;
    if(query.has('utilityOnly')) { utilities++; return route.fulfill({json:{sections:[]}}); }
    if(query.get('cursor')==='expired') { expired++; return route.fulfill({status:409,json:{error:'expired'}}); }
    if(query.get('cursor')==='recovered') { recovered++; return route.fulfill({json:{feedId:'new',sections:[row(0,'Replacement must not appear'),row(12)]}}); }
    return route.fulfill({json:{feedId:expired?'new':'old',sections:Array.from({length:12},(_,i)=>row(i)),nextCursor:expired?'recovered':'expired'}});
  });
  await page.goto('/',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('heading',{name:'Stable row 0',exact:true})).toBeVisible();
  await page.evaluate(()=>window.dispatchEvent(new Event('homestream-progress-saved')));
  await expect.poll(()=>utilities).toBeGreaterThan(0);
  await page.getByRole('heading',{name:'Stable row 11',exact:true}).scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(()=>recovered,{timeout:15000}).toBeGreaterThan(0);
  expect(expired).toBeGreaterThan(0);
  await expect(page.getByRole('heading',{name:'Stable row 12',exact:true})).toHaveCount(1);
  await expect(page.getByRole('heading',{name:'Replacement must not appear',exact:true})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Stable row 0',exact:true})).toHaveCount(1);
});
