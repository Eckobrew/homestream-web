import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const idSource = await readFile(new URL('../src/lib/client-id.ts', import.meta.url), 'utf8');
const idJs = ts.transpileModule(idSource, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
const idModule = `data:text/javascript;base64,${Buffer.from(idJs).toString('base64')}`;

async function source(name) {
  const code = await readFile(new URL(`../src/player/${name}.ts`,import.meta.url),'utf8');
  const js = ts.transpileModule(code.replaceAll('@/lib/client-id', idModule),{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
}
const {progressSession}=await source('progress-session');
const {isTerminalCreditSkip}=await source('skip-segment');
assert.equal(isTerminalCreditSkip({type:'credits',endSeconds:120},120),true);
assert.equal(isTerminalCreditSkip({type:'credits',endSeconds:119.5},120),false);
assert.equal(isTerminalCreditSkip({type:'intro',endSeconds:120},120),false);
const completed=[];
const creditsSession=progressSession('credits-episode',()=>80,()=>true,value=>completed.push(value));
creditsSession.report(true,1200000000);creditsSession.report(true);
assert.equal(completed.length,1);
assert.equal(completed[0].positionTicks,1200000000);
const sent=[];
const old=progressSession('old-episode',()=>20,()=>false,value=>sent.push(value));
old.report();old.report(true);old.report();old.report(true);
const next=progressSession('next-episode',()=>5,()=>true,value=>sent.push(value));
next.report();next.report(true);
assert.deepEqual(sent.map(value=>[value.itemId,value.positionTicks,value.isStopped]),[['old-episode',200000000,false],['old-episode',200000000,true],['next-episode',50000000,false],['next-episode',50000000,true]]);
const {playbackState}=await source('state');
const state={stopped:false,error:false,loading:false,buffering:false,playing:true};
assert.equal(playbackState(state),'playing');
for(const [property,expected] of [['loading','loading'],['buffering','buffering'],['error','error'],['stopped','stopped']]) assert.equal(playbackState({...state,[property]:true}),expected);
assert.equal(playbackState({...state,playing:false}),'paused');
const {castTextTracks,activeCastSubtitleIds,castReceiverId,castStartupState,selectCastSubtitles,requestCastCapabilities}=await source('cast');
const previousReceiver=process.env.NEXT_PUBLIC_CAST_RECEIVER_APP_ID;
delete process.env.NEXT_PUBLIC_CAST_RECEIVER_APP_ID;
assert.equal(castReceiverId(),'CC1AD845');
assert.equal(castReceiverId(''),'CC1AD845');
assert.equal(castReceiverId('invalid'),'CC1AD845');
assert.equal(castReceiverId('abc123ef'),'ABC123EF');
if(previousReceiver!==undefined) process.env.NEXT_PUBLIC_CAST_RECEIVER_APP_ID=previousReceiver;
const dockerfile=await readFile(new URL('../Dockerfile',import.meta.url),'utf8');
assert.match(dockerfile,/^ARG NEXT_PUBLIC_CAST_RECEIVER_APP_ID(?:=)?$/m);
const selected=[];
const sdk={createRequest:ids=>ids,editTracks:request=>selected.push(request)};
selectCastSubtitles(sdk,1);selectCastSubtitles(sdk,-1);
assert.deepEqual(selected,[[2],[]]);
const mixedTracks=[{id:'image',src:'',burnIn:true},{id:'english',src:'/captions.vtt'},{id:'missing',src:''},{id:'french',src:'/fr.vtt'}];
assert.deepEqual(castTextTracks(mixedTracks).map(track=>track.castTrackId),[2,4]);
assert.deepEqual(activeCastSubtitleIds(mixedTracks,'image'),[]);
assert.deepEqual(activeCastSubtitleIds(mixedTracks,'french'),[4]);
assert.deepEqual(activeCastSubtitleIds(mixedTracks,null),[]);

const pending={attempt:2,deadline:30000};
const castStatus=(attempt,playerState,idleReason)=>({media:{customData:{attempt}},playerState,idleReason});
assert.equal(castStartupState(pending,castStatus(1,'PLAYING'),500),'pending');
assert.equal(castStartupState(pending,castStatus(2,'PAUSED'),500),'ready');
assert.equal(castStartupState(pending,castStatus(2,'BUFFERING'),30000),'failed');
assert.equal(castStartupState(pending,castStatus(2,'IDLE','ERROR'),1000),'failed');
console.info('Playback state, item-bound progress, and Cast track checks passed');

let receiveCapabilities;
let removedCapabilities = 0;
const reported = await requestCastCapabilities({
  addMessageListener(_namespace, listener) { receiveCapabilities = listener; },
  removeMessageListener() { removedCapabilities++; },
  async sendMessage(namespace, request) {
    receiveCapabilities(namespace, JSON.stringify({ type: 'capabilities', requestId: request.requestId,
      video: [{ codec: 'hevc', width: 1920, height: 1080, profiles: ['main', 'main 10'] }],
      audio: ['aac', 'eac3', 'invalid'],
    }));
  },
});
assert.equal(JSON.parse(reported.video)[0].codec, 'hevc');
assert.equal(reported.audioCodecs, 'aac,eac3');
assert.equal(removedCapabilities, 1);
console.log('Cast receiver decoder response and listener cleanup checks passed');

const { torrentStreamUrl, seekTorrentStreamUrl, torrentStreamStartSeconds } = await source('torrent-stream');
const episodeUrl = torrentStreamUrl({ id: 'tmdb-ep-202-4-3', tmdbId: 202, type: 'Episode', title: 'Episode Three', seriesName: 'Fixture Series', seasonNumber: 4, episodeNumber: 3 });
const episodeQuery = new URL(episodeUrl, 'http://fixture').searchParams;
assert.equal(episodeQuery.get('season'), '4'); assert.equal(episodeQuery.get('episode'), '3');
assert.equal(episodeQuery.get('title'), 'Fixture Series');
const seeked = seekTorrentStreamUrl(episodeUrl + '&videoCodecs=h264&startTimeTicks=10000000', 123.5);
const seekedQuery = new URL(seeked, 'http://fixture').searchParams;
assert.equal(seekedQuery.get('episode'), '3'); assert.equal(seekedQuery.get('videoCodecs'), 'h264');
assert.equal(seekedQuery.has('startTimeTicks'), false); assert.equal(torrentStreamStartSeconds(seeked), 123.5);
assert.ok(sent.every(value => Number.isSafeInteger(value.recordedAt)));
console.log('Torrent episode resume identity, seek offsets and progress timestamps checked');

const bridge = await source('castBridge');
const originalFetch = globalThis.fetch;
try {
  const requests = [];
  globalThis.fetch = async (url, init) => {
    requests.push({ url, init });
    return new Response(JSON.stringify({ status: { connected: true, playerState: 'PAUSED', currentTime: 42 } }));
  };
  assert.equal((await bridge.controlCastBridge('seek', 42)).currentTime, 42);
  assert.deepEqual(JSON.parse(requests[0].init.body), { action: 'seek', value: 42 });
  assert.equal((await bridge.fetchCastBridgeStatus()).playerState, 'PAUSED');
  assert.equal(requests[1].init.cache, 'no-store');
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Chromecast failed to load media: LOAD_FAILED' }), { status: 502 });
  await assert.rejects(bridge.loadCastBridgeMedia({ deviceId: 'tv', contentUrl: 'http://fixture/movie', title: 'Movie' }), /LOAD_FAILED/);
  await assert.rejects(bridge.controlCastBridge('pause'), /LOAD_FAILED/);
} finally {
  globalThis.fetch = originalFetch;
}
console.log('Cast bridge controls, status and receiver error checks passed');
