import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync,readFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
let directory:string;
let video:Buffer;
test.beforeAll(() => {
  directory=mkdtempSync(join(tmpdir(),'homestream-player-'));
  const file=join(directory,'fixture.webm');
  execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i','color=c=black:s=320x180:r=24:d=60','-c:v','libvpx','-threads','1','-deadline','realtime','-g','24','-b:v','100k',file]);
  video=readFileSync(file);
});
test.afterAll(() => rmSync(directory,{recursive:true,force:true}));
const episodes=[1,2].map(number=>({id:`episode${number}`,name:`Episode ${number}`,seasonNumber:1,episodeNumber:number,durationMinutes:1,thumbnailUrl:'/demo-poster.svg',playbackPositionTicks:number===1?100000000:0}));
const series={id:'series',title:'Test Series',type:'Series',source:'native',status:'available',overview:'Player fixture',genres:[],posterUrl:'/demo-poster.svg',backdropUrl:'/demo-backdrop.svg',playableEpisodeId:'episode1',durationMinutes:1,playbackPositionTicks:100000000,seasons:[{id:'season1',seasonNumber:1,name:'Season 1',episodeCount:2,episodes}]};
async function fixture(page:import('@playwright/test').Page,fail=false) {
  const progress:Record<string,unknown>[]=[];
  // Keep fixture runs isolated even when checking a deployed frontend.
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  await page.route('**/api/v1/accounts?status=1', route => route.fulfill({ json: { needsFirstStart: false } }));
  await page.route('**/api/v1/config',route=>route.fulfill({json:{appName:'HomeStream',isConfigured:true,isSetupNeeded:false,mediaEngine:'native'}}));
  await page.route('**/api/v1/profiles**',route=>route.fulfill({json:{profiles:[{id:'viewer',name:'Viewer'}],activeProfileId:'viewer',needsSetup:false}}));
  await page.route('**/api/v1/home**',route=>route.fulfill({json:{hero:null,sections:[],heroItems:[],isDemoMode:false}}));
  await page.route('**/api/v1/media/**',route=>route.fulfill({json:{item:series}}));
  await page.route('**/api/v1/subtitles**',route=>route.fulfill({json:{subtitles:[{id:'english',index:0,title:'English',language:'en',src:'/fixture.vtt'}]}}));
  await page.route('**/fixture.vtt',route=>route.fulfill({contentType:'text/vtt',body:'WEBVTT\n\n00:00:00.000 --> 00:01:00.000\nTest captions\n'}));
  await page.route('**/fixture.webm**',route=>{
    const range=route.request().headers()['range'];
    const match=/bytes=(\d+)-(\d*)/.exec(range||'');
    const start=match?Number(match[1]):0;const end=match?.[2]?Math.min(Number(match[2]),video.length-1):video.length-1;
    return route.fulfill({status:match?206:200,contentType:'video/webm',headers:{'Accept-Ranges':'bytes',...(match?{'Content-Range':`bytes ${start}-${end}/${video.length}`}:{})},body:video.subarray(start,end+1)});
  });
  await page.route('**/api/v1/playback?**',route=>route.fulfill(fail?{status:503,json:{error:'Test upstream unavailable'}}:{json:{streamUrl:'/fixture.webm',isTranscoding:false,durationSeconds:60,contentType:'video/webm'}}));
  await page.route('**/api/v1/playback/progress',route=>{progress.push(route.request().postDataJSON());return route.fulfill({json:{success:true}});});
  return progress;
}
test('resume, pause, seek, subtitles, episode changes and close preserve the playback session',async({page})=>{
  const progress=await fixture(page);
  await page.goto('/?watch=series');
  const player=page.locator('[data-playback-state]');
  await expect(player).toHaveAttribute('data-playback-state','playing');
  await expect.poll(()=>page.locator('video').first().evaluate(video=>(video as HTMLVideoElement).currentTime)).toBeGreaterThan(9);
  await page.keyboard.press('k');
  await expect(player).toHaveAttribute('data-playback-state','paused');
  await page.keyboard.press('ArrowRight');
  await expect.poll(()=>page.locator('video').first().evaluate(video=>(video as HTMLVideoElement).currentTime)).toBeGreaterThan(19);
  await page.keyboard.press('c');
  await page.getByRole('button',{name:'English',exact:true}).click();
  await expect.poll(()=>page.locator('video').first().evaluate(video=>(video as HTMLVideoElement).textTracks[0]?.mode)).toBe('hidden');
  await expect(page.getByText('Test captions', { exact: true })).toBeVisible();
  await page.keyboard.press('c');
  await page.getByRole('button', { name: 'Off', exact: true }).click();
  await expect(page.getByText('Test captions', { exact: true })).toHaveCount(0);
  await page.keyboard.press('n');
  await expect.poll(()=>progress.some(value=>value.itemId==='episode1'&&value.isStopped===true)).toBe(true);
  await expect(page.getByText(/Episode 2/).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(player).toHaveCount(0);
  await expect.poll(()=>progress.some(value=>value.itemId==='episode2'&&value.isStopped===true)).toBe(true);
  const count=progress.length;
  await page.clock.install();await page.clock.runFor(11000);
  expect(progress.length).toBe(count);
});
test('unavailable negotiation shows an error and can be closed',async({page})=>{
  await fixture(page,true);
  await page.goto('/?watch=series');
  await expect(page.locator('[data-playback-state]')).toHaveAttribute('data-playback-state','error');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-playback-state]')).toHaveCount(0);
});

test('Cast Bridge reloads a torrent when the episode changes within the same series', async ({ page }) => {
  // Headless Chromium has no Cast receiver; exercise the bridge API explicitly.
  await page.route('**/cast_sender.js*', route => route.abort());
  await fixture(page);
  const torrentSeries = { ...series, id: 'tmdb-tv-42', tmdbId: 42, source: 'tmdb',
    videoStreamUrl: '/api/stream/torrent?tmdbId=42&type=tv&season=1&episode=1' };
  await page.route('**/api/v1/media/**', route => route.fulfill({ json: { item: torrentSeries } }));
  await page.route(/\/api\/(?:v1\/)?stream\/torrent\?/, route => route.fulfill({ contentType: 'video/webm', body: video }));
  const loads: unknown[] = [], negotiated: URL[] = [];
  const status = { connected: true, deviceId: 'test-cast', deviceName: 'Test Cast', playerState: 'PLAYING', currentTime: 0 };
  await page.route('**/api/v1/cast-bridge/devices', route => route.fulfill({ json: { devices: [{ id: 'test-cast', name: 'Test Cast' }] } }));
  await page.route('**/api/v1/cast-bridge/status', route => route.fulfill({ json: { status } }));
  await page.route('**/api/v1/cast-bridge/load', route => {
    loads.push(route.request().postDataJSON()); return route.fulfill({ json: { status } });
  });
  await page.route('**/api/v1/playback?**', route => {
    const url = new URL(route.request().url()); negotiated.push(url);
    return route.fulfill({ json: { streamUrl: `/fixture.webm?episode=${url.searchParams.get('episode') || 1}`, contentType: 'video/webm', durationSeconds: 60 } });
  });
  await page.goto('/?watch=tmdb-tv-42');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: /Cast to Chromecast/ }).click();
  await expect.poll(() => loads.length).toBe(1);
  await page.keyboard.press('n');
  await expect.poll(() => loads.length).toBe(2);
  expect(negotiated.some(url => url.searchParams.get('itemId') === 'tmdb-tv-42' && url.searchParams.get('episode') === '2')).toBe(true);
});

test('terminal credit skip finishes a partial HLS stream without negotiating an empty tail', async ({page}) => {
  const progress = await fixture(page);
  const playlist = join(directory,'terminal.m3u8');
  execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i','color=c=black:s=320x180:r=24:d=16','-c:v','libx264','-threads','1','-pix_fmt','yuv420p','-g','24','-f','hls','-hls_time','2','-hls_list_size','0',playlist]);
  await page.route('**/terminal-hls**',route=>{
    const asset=new URL(route.request().url()).searchParams.get('asset');
    return asset ? route.fulfill({contentType:'video/mp2t',body:readFileSync(join(directory,asset))})
      : route.fulfill({contentType:'application/vnd.apple.mpegurl',body:readFileSync(playlist,'utf8').replace(/^(terminal\d+\.ts)$/gm,'?asset=$1')});
  });
  const requests: URL[] = [];
  await page.route('**/api/v1/playback?**',route=>{
    const url=new URL(route.request().url());requests.push(url);
    return route.fulfill({json:url.searchParams.get('itemId')==='episode2'
      ? {streamUrl:'/fixture.webm',isTranscoding:false,durationSeconds:60,contentType:'video/webm'}
      : {streamUrl:'/terminal-hls',isTranscoding:true,durationSeconds:60,contentType:'application/vnd.apple.mpegurl',skipSegments:[{type:'credits',startSeconds:9,endSeconds:60}]}});
  });
  await page.goto('/?watch=series');
  await page.getByRole('button',{name:'Skip Credits'}).click();
  await expect.poll(()=>progress.some(value=>value.itemId==='episode1' && value.isStopped===true && value.positionTicks===600000000)).toBe(true);
  await expect(page.getByText(/Episode 2/).first()).toBeVisible();
  expect(requests.some(url=>Number(url.searchParams.get('startTimeTicks'))>=590000000)).toBe(false);
});

test('HLS plays from an extensionless URL and surfaces an unavailable manifest', async ({ page }) => {
  await fixture(page);
  const playlistFile = join(directory, 'fixture.m3u8');
  execFileSync('ffmpeg', [
    '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=24:d=16',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '24',
    '-f', 'hls', '-hls_time', '2', '-hls_list_size', '0', playlistFile,
  ]);
  let failManifest = false;
  await page.route('**/fixture-hls**', route => {
    const asset = new URL(route.request().url()).searchParams.get('asset');
    if (asset) return route.fulfill({ contentType: 'video/mp2t', body: readFileSync(join(directory, asset)) });
    if (failManifest) return route.fulfill({ status: 404 });
    const playlist = readFileSync(playlistFile, 'utf8').replace(/^(fixture\d+\.ts)$/gm, '?asset=$1');
    return route.fulfill({ contentType: 'application/vnd.apple.mpegurl', body: playlist });
  });
  await page.route('**/api/v1/playback?**', route => route.fulfill({
    json: { streamUrl: '/fixture-hls', isTranscoding: true, durationSeconds: 16, contentType: 'application/vnd.apple.mpegurl' },
  }));
  await page.goto('/?watch=series');
  const player = page.locator('[data-playback-state]');
  await expect(player).toHaveAttribute('data-playback-state', 'playing');
  await expect.poll(() => page.locator('video').first().evaluate(video => (video as HTMLVideoElement).currentTime)).toBeGreaterThan(9);
  failManifest = true;
  await page.reload();
  await expect(player).toHaveAttribute('data-playback-state', 'error');
});

test('version changes preserve position and use their own subtitles, trickplay and skip chapters', async ({ page }) => {
  await fixture(page);
  const versions = [{ id: 'original', label: 'Original' }, { id: 'alternate', label: 'Alternate' }];
  await page.route('**/api/v1/playback?**', route => {
    const version = new URL(route.request().url()).searchParams.get('versionId') || 'original';
    const audio = new URL(route.request().url()).searchParams.get('audioIndex');
    return route.fulfill({ json: {
      streamUrl: `/fixture.webm?version=${version}&audio=${audio || 'auto'}`, isTranscoding: false, durationSeconds: 60, contentType: 'video/webm',
      audioTracks: [{ index: 1, title: 'Original audio' }, { index: 2, title: 'Alternate audio' }],
      versions, trickplayUrl: `/fixture-trickplay.vtt?version=${version}`,
      skipSegments: [
        { type: 'intro', startSeconds: 9, endSeconds: 24 },
        { type: 'credits', startSeconds: 40, endSeconds: 55 },
      ],
    } });
  });
  await page.route('**/api/v1/subtitles**', route => {
    const version = new URL(route.request().url()).searchParams.get('versionId');
    return route.fulfill({ json: { subtitles: version === 'alternate'
      ? [{ id: 'alternate-sub', index: 0, title: 'Alternate captions', language: 'en', src: '/fixture.vtt', isForced: true }]
      : [] } });
  });
  await page.route('**/fixture-trickplay.vtt**', route => route.fulfill({
    contentType: 'text/vtt',
    body: 'WEBVTT\n\n00:00:00.000 --> 00:01:00.000\n/demo-poster.svg#xywh=32,16,160,90\n',
  }));
  await page.goto('/?watch=series');
  const video = page.locator('video').first();
  const videoTime = () => video.evaluate(el => (el as HTMLVideoElement).currentTime);
  await expect.poll(videoTime).toBeGreaterThan(9);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('dialog', { name: 'Player settings' }).getByRole('button', { name: 'Alternate' }).click();
  await page.getByRole('button', { name: 'Close settings' }).click();
  await expect.poll(() => video.evaluate(el => (el as HTMLVideoElement).currentSrc)).toContain('version=alternate');
  await expect.poll(videoTime).toBeGreaterThan(9);
  await expect.poll(() => video.evaluate(el => (el as HTMLVideoElement).textTracks[0]?.mode)).toBe('hidden');
  await page.getByRole('button', { name: 'Audio' }).click();
  await page.getByRole('dialog', { name: 'Audio tracks' }).getByRole('button', { name: 'Alternate audio' }).click();
  await expect.poll(() => video.evaluate(el => (el as HTMLVideoElement).currentSrc)).toContain('audio=2');
  await expect.poll(videoTime).toBeGreaterThan(9);
  const seek = page.getByRole('slider', { name: 'Seek time' });
  await seek.hover();
  const sprite = page.locator('[style*="background-image"][style*="demo-poster.svg"]').filter({ visible: true });
  await expect(sprite).toHaveCSS('background-position', '-32px -16px');
  await page.getByRole('button', { name: 'Skip Intro' }).click();
  await expect.poll(videoTime).toBeGreaterThanOrEqual(24);
  await video.evaluate(el => { (el as HTMLVideoElement).currentTime = 43; });
  await page.getByRole('button', { name: 'Skip Credits' }).click();
  await expect.poll(videoTime).toBeGreaterThanOrEqual(55);
});

for (const width of [1280, 3840]) {
  test(`TV browser negotiates dynamic ${width}px decoder limits and preserves them on fallback`, async ({ page }) => {
    await fixture(page);
    await page.context().addCookies([{ name: 'homestream_tv_fixture', value: '1', url: 'http://127.0.0.1:3300' }]);
    await page.addInitScript(maxWidth => {
      Object.defineProperty(navigator, 'mediaCapabilities', { value: {
        decodingInfo: async (config: { video: { width: number; contentType: string } }) => ({
          supported: config.video.width <= maxWidth && /avc1|vp8/.test(config.video.contentType),
          smooth: true, powerEfficient: true,
        }),
      } });
    }, width);
    const requests: URLSearchParams[] = [];
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname === '/api/v1/playback') requests.push(url.searchParams);
    });
    await page.goto('/tv/watch/series');
    await expect.poll(() => requests.length).toBeGreaterThan(0);
    const query = requests[0];
    expect(query.get('receiver')).toBe('browser');
    const profiles = JSON.parse(query.get('videoCapabilities') || '[]');
    expect(profiles.length).toBeGreaterThan(0);
    expect(profiles.every((p: { width: number }) => p.width === width)).toBe(true);
    expect(query.get('videoCodecs')).not.toContain('hevc');
    await expect.poll(() => page.locator('#tv-video').evaluate(video => (video as HTMLVideoElement).currentTime)).toBeGreaterThan(0);
    await page.locator('#tv-video').evaluate(video => video.dispatchEvent(new Event('error')));
    await expect.poll(() => requests.some(q => q.get('forceTranscode') === 'true')).toBe(true);
    const fallback = requests.find(q => q.get('forceTranscode') === 'true')!;
    expect(fallback.get('receiver')).toBe('browser');
    expect(fallback.get('videoCapabilities')).toBe(query.get('videoCapabilities'));
  });
}

test('watch links wait for the selected profile before loading media', async ({page}) => {
  await fixture(page);
  let releaseProfiles!:()=>void;
  const pendingProfiles=new Promise<void>(resolve=>{releaseProfiles=resolve;});
  await page.route('**/api/v1/profiles**',async route=>{
    await pendingProfiles;
    return route.fulfill({json:{profiles:[{id:'viewer',name:'Viewer'}],activeProfileId:'viewer'}});
  });
  const mediaRequests:string[]=[];
  page.on('request',request=>{if(new URL(request.url()).pathname==='/api/v1/media/series')mediaRequests.push(request.url());});
  await page.goto('/?watch=series',{waitUntil:'domcontentloaded'});
  expect(mediaRequests).toHaveLength(0);
  releaseProfiles();
  await expect(page.locator('[data-playback-state]')).toHaveAttribute('data-playback-state','playing');
  expect(mediaRequests).toHaveLength(1);
  expect(await page.context().cookies()).toContainEqual(expect.objectContaining({name:'homeflix_profile_id',value:'viewer'}));
});

test('a late media response from the previous profile cannot reopen playback', async ({page}) => {
  await fixture(page);
  let releaseMedia!:()=>void,mediaRequested!:()=>void;
  const pendingMedia=new Promise<void>(resolve=>{releaseMedia=resolve;});
  const requested=new Promise<void>(resolve=>{mediaRequested=resolve;});
  await page.route('**/api/v1/media/**',async route=>{
    mediaRequested();await pendingMedia;
    return route.fulfill({json:{item:series}});
  });
  await page.goto('/?watch=series',{waitUntil:'domcontentloaded'});
  await requested;
  await page.route('**/api/v1/profiles**',route=>route.fulfill({json:{profiles:[{id:'other-viewer',name:'Other viewer'}],activeProfileId:'other-viewer'}}));
  const otherHome=page.waitForRequest(request=>new URL(request.url()).pathname==='/api/v1/home'&&new URL(request.url()).searchParams.get('userId')==='other-viewer');
  await page.evaluate(()=>window.dispatchEvent(new Event('homestream-integrations-updated')));
  await otherHome;
  const lateResponse=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/v1/media/series');
  releaseMedia();
  await (await lateResponse).finished();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await expect(page.locator('[data-playback-state]')).toHaveCount(0);
  await expect(page.getByRole('navigation')).toBeVisible();
});

test('resumed streams keep source time and keyboard seeking preserves pause and playback ownership', async ({ page }) => {
  const progress = await fixture(page);
  const requests: URLSearchParams[] = [];
  await page.route('**/api/v1/playback?**', route => {
    const query = new URL(route.request().url()).searchParams;
    requests.push(query);
    const ticks = Number(query.get('startTimeTicks') || 0);
    return route.fulfill({ json: { streamUrl: `/fixture.webm?start=${ticks}`, isTranscoding: true,
      durationSeconds: 120, contentType: 'video/webm', startTimeTicks: ticks } });
  });
  await page.goto('/?watch=series');
  const player = page.locator('[data-playback-state]');
  await expect(player).toHaveAttribute('data-playback-state', 'playing');
  await expect.poll(() => page.locator('video').first().evaluate(video => (video as HTMLVideoElement).currentTime)).toBeLessThan(3);
  await page.keyboard.press('k');
  await expect(player).toHaveAttribute('data-playback-state', 'paused');
  const seek = page.getByRole('slider', { name: 'Seek time' });
  await seek.focus();
  await seek.press('Home');
  await expect.poll(() => requests.some(query => query.get('startTimeTicks') === '0')).toBe(true);
  await expect(player).toHaveAttribute('data-playback-state', 'paused');
  expect(requests[0].get('startTimeTicks')).toBe('100000000');
  const owner = requests[0].get('playbackSessionId');
  expect(owner).toBeTruthy();
  expect(requests.every(query => query.get('playbackSessionId') === owner)).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(() => progress.some(value => value.isStopped === true && value.playbackSessionId === owner)).toBe(true);
});


test('selected web subtitles recover after media track resets and Off stays off', async ({ page }) => {
  await fixture(page);
  await page.goto('/?watch=series');
  await expect(page.locator('[data-playback-state]')).toHaveAttribute('data-playback-state', 'playing');
  await page.keyboard.press('c');
  await page.getByRole('button', { name: 'English', exact: true }).click();
  await expect(page.getByText('Test captions', { exact: true })).toBeVisible();
  await page.locator('video').first().evaluate(element => {
    const video = element as HTMLVideoElement;
    video.textTracks[0].mode = 'disabled';
    video.dispatchEvent(new Event('loadedmetadata'));
  });
  await expect.poll(() => page.locator('video').first().evaluate(element => (element as HTMLVideoElement).textTracks[0].mode)).toBe('hidden');
  await expect(page.getByText('Test captions', { exact: true })).toBeVisible();
  await page.keyboard.press('c');
  await page.getByRole('button', { name: 'Off', exact: true }).click();
  await page.locator('video').first().evaluate(element => {
    const video = element as HTMLVideoElement;
    video.textTracks[0].mode = 'showing';
    video.dispatchEvent(new Event('loadedmetadata'));
  });
  await expect.poll(() => page.locator('video').first().evaluate(element => (element as HTMLVideoElement).textTracks[0].mode)).toBe('disabled');
  await expect(page.getByText('Test captions', { exact: true })).toHaveCount(0);
});


test('web captions render when native text tracks provide no cues', async ({ page }) => {
  await fixture(page);
  await page.route('**/fixture.vtt', route => route.fulfill({ contentType: 'text/vtt', body:
    route.request().resourceType() === 'fetch'
      ? 'WEBVTT\n\n00:00:00.000 --> 00:01:00.000\nTest captions\n'
      : 'WEBVTT\n\n' }));
  await page.goto('/?watch=series');
  await expect(page.locator('[data-playback-state]')).toHaveAttribute('data-playback-state', 'playing');
  await page.keyboard.press('c');
  await page.getByRole('button', { name: 'English', exact: true }).click();
  await expect.poll(() => page.locator('video').first().evaluate(element => (element as HTMLVideoElement).textTracks[0]?.cues?.length)).toBe(0);
  await expect(page.getByText('Test captions', { exact: true })).toBeVisible();
  await page.keyboard.press('c');
  await page.getByRole('button', { name: 'Off', exact: true }).click();
  await expect(page.getByText('Test captions', { exact: true })).toHaveCount(0);
});


test('absolute protected subtitle URLs load through the web origin without a cross-origin fetch', async ({ page }) => {
  await fixture(page);
  await page.route('**/api/v1/subtitles**', route => route.fulfill({ json: { subtitles: [{
    id: 'english', index: 0, title: 'English', language: 'en',
    src: 'http://subtitle-origin.invalid/api/mobile/v1/parental-resource?ticket=fixture-signed-ticket',
  }] } }));
  const origins: string[] = [];
  await page.route('**/api/mobile/v1/parental-resource?ticket=fixture-signed-ticket', route => {
    origins.push(new URL(route.request().url()).origin);
    return route.fulfill({ contentType: 'text/vtt', body: 'WEBVTT\n\n00:00:00.000 --> 00:01:00.000\nProtected captions\n' });
  });
  await page.goto('/?watch=series');
  await expect(page.locator('[data-playback-state]')).toHaveAttribute('data-playback-state', 'playing');
  await page.keyboard.press('c');
  await page.getByRole('button', { name: 'English', exact: true }).click();
  await expect(page.getByText('Protected captions', { exact: true })).toBeVisible();
  expect(origins.length).toBeGreaterThan(0);
  expect(origins.every(origin => origin === new URL(page.url()).origin)).toBe(true);
});


test('subtitle menu exposes readable text choices and excludes burn-in tracks', async ({ page }) => {
  await fixture(page);
  await page.route('**/api/v1/subtitles**', route => route.fulfill({ json: { subtitles: [
    {id:'english',index:0,title:'Sub Eng Full',language:'eng',src:'/fixture.vtt'},
    {id:'external',index:1,title:'EN (Sidecar)',language:'eng',src:'/fixture.vtt'},
    {id:'image',index:2,title:'English (Burn-in)',language:'eng',src:'',burnIn:true},
  ] } }));
  await page.goto('/?watch=series');
  await expect(page.locator('[data-playback-state]')).toHaveAttribute('data-playback-state', 'playing');
  await page.keyboard.press('c');
  await expect(page.getByRole('button',{name:'English',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'English (External)',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:/burn.in/i})).toHaveCount(0);
  await page.getByRole('button',{name:'English',exact:true}).click();
  await expect(page.getByText('Test captions',{exact:true})).toBeVisible();
});
