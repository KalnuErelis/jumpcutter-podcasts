// SPDX-License-Identifier: AGPL-3.0-or-later
// Check the build and recompute the release summary from the underlying rows.
const {strict:assert}=require('node:assert');
const {join}=require('node:path');
const {readFileSync,readdirSync,existsSync}=require('node:fs');
const {createHash}=require('node:crypto');
const {moduleFor}=require('./rust-input.cjs');
const modulesOnly=process.argv[2]==='--modules';
const build=process.argv[modulesOnly?3:2]||'dist-chromium';
const sha=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
const manifest=JSON.parse(readFileSync(join(build,'manifest.json')));
const target=['https://www.youtube.com/*'];
assert.deepEqual(manifest.content_scripts.map(r=>r.matches),[target]);
assert.deepEqual(manifest.web_accessible_resources.map(r=>r.matches),[target]);
if(modulesOnly){
  assert.deepEqual(manifest.permissions,['storage']);
  assert(!manifest.host_permissions);
  assert.deepEqual([...manifest.web_accessible_resources[0].resources].sort(),[
    'chunks/*.js','content/SilenceDetectorProcessor.js','content/VoiceLevelProcessor.js',
  ]);
  for(const icons of [manifest.icons,manifest.action.default_icon]){
    for(const size of [16,32,48,128])assert(icons[size],`missing ${size}px icon`);
    for(const [size,file] of Object.entries(icons)){
      const png=readFileSync(join(build,file));
      assert.equal(png.toString('hex',0,8),'89504e470d0a1a0a',`invalid PNG header for ${file}`);
      assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[+size,+size],`${file} dimensions`);
    }
  }
  assert(manifest.action.default_icon[64],'missing 64px toolbar icon');
  assert(existsSync(join(build,'agplv3-with-text-162x68.png')),'missing AGPL logo');
}else{
  assert.deepEqual(manifest.host_permissions,target);
  assert.deepEqual(manifest.permissions,['storage','scripting']);
}
for(const filename of [...Object.values(manifest.icons),...Object.values(manifest.action.default_icon),
  ...manifest.content_scripts[0].js,manifest.action.default_popup,manifest.options_ui.page,
  manifest.background.service_worker,'COPYING','license.html','_locales/LICENSE_NOTICES',
  ...manifest.web_accessible_resources[0].resources.filter(r=>!r.includes('*'))]){
  assert(existsSync(join(build,filename)),filename);
}
for(const name of ['voice','detector'])assert(moduleFor(build,name));
console.log('YouTube scope, manifest assets and the two embedded Rust modules verified.');
if(modulesOnly)process.exit(0);

const data=require('./results-v5.json');
assert.equal(manifest.version_name,data.version);
for(const [name,digest] of Object.entries(data.wasm)) {
  assert.equal(sha(join(__dirname,'../rust',name)),digest);
}
const files=readdirSync(build,{withFileTypes:true,recursive:true});
assert(!files.some(e=>e.isSymbolicLink()));
assert.equal(files.filter(e=>e.isFile()).length,Object.keys(data.productionFileHashes).length);
for(const [path,digest] of Object.entries(data.productionFileHashes)){
  assert.equal(sha(join(build,path)),digest,path);
}
console.log('All',Object.keys(data.productionFileHashes).length,'production files match the release.');

assert.deepEqual(data.parity,{scenarios:12,instances:12,blocks:76764,transitions:324,levels:76764});
assert.deepEqual(data.soak.map(r=>[r.frame,r.events]),[[345600000,7199],[345600000,7199]]);
let cases=0, events=0;
for(const rows of Object.values(data.speech)){
  assert.equal(rows.length%2,0);
  for(let n=0;n<rows.length;n+=2){
    const [{dir:old,...a},{dir:next,...b}]=rows.slice(n,n+2);
    assert.deepEqual([old,next],['v4','v5']);
    assert.deepEqual(a,b);
    assert.equal(a.transitions.length,a.events);
    events+=a.events;
    ++cases;
  }
}
assert.deepEqual([cases,events],[304,1714]);
assert.equal(data.update.retained,58);
assert.deepEqual(data.update.added,['channelPresets','levelVoices','rewindOnResume','shortenPauses']);
assert(data.update.fresh&&data.update.restart);
console.log(cases,'paired speech cases and',events,'matching transitions.');

const {rows,summary}=data.corpus;
assert.equal(new Set(rows.map(r=>r.id)).size,2620);
assert.equal(rows.length,summary.clips);
assert.equal(new Set(rows.map(r=>r.id.split('-')[0])).size,summary.speakers);
const median=values=>{
  const xs=values.slice().sort((a,b)=>a-b);
  return (xs[Math.floor(xs.length/2)]+xs[Math.floor((xs.length-1)/2)])/2;
};
const sum=key=>rows.reduce((s,r)=>s+r[key],0);
for(const [key,column] of [['guestDb','guestGainDbMinMedianMax'],['hostDb','hostGainDbMinMedianMax'],['gapAfterDb','gapAfterDbMinMedianMax']]){
  const values=rows.map(r=>r[key]);
  const actual=[Math.min(...values),median(values),Math.max(...values)];
  actual.forEach((v,i)=>assert(Math.abs(v-summary[column][i])<.000006,column));
}
for(const row of rows){
  assert(Number.isFinite(row.gapAfterDb));
  assert(Math.abs(row.gapAfterDb-(20*Math.log10(8.3)+row.hostDb-row.guestDb))<.00002);
}
assert.equal(rows.filter(r=>r.guestDb>r.hostDb).length,summary.gapNarrowed);
assert.equal(sum('frames')/48000,summary.seconds);
assert.equal(sum('active'),summary.activeBlocks);
assert.equal(sum('fastActive'),summary.fastActiveBlocks);
assert.equal(sum('gap'),summary.gapBlocks);
assert.equal(sum('fastGap'),summary.fastGapBlocks);
assert.equal(Math.max(...rows.map(r=>r.longest))*128/48,summary.longestFastActiveMs);
console.log(summary.clips,'recordings by',summary.speakers,'speakers. Median gain for quieter copies',summary.guestGainDbMinMedianMax[1],'dB.');

assert.equal(data.core.peaks,18);
assert.equal(data.core.voices.length,8);
for(const r of data.core.rates)assert(r.coloredNoiseDb.length===7&&r.coloredNoiseDb.every(x=>Math.abs(x)<.05));
assert.equal(median(data.cost.batches.map(r=>r.elapsedMs)),data.cost.medianMs);
assert.equal(data.cost.soak.blocks,2700000);
const checks=data.browser;
for(const [key,record] of Object.entries(checks)){
  const r=record.result;
  assert.equal(record.mode,key.startsWith('recheck')?'panel':key);
  if('errors' in r)assert.deepEqual(r.errors,[]);
  if('created' in r){
    const fallback=['blocked','clone','fault','popupFallback','voiceRestricted'].includes(key);
    assert.equal(r.compiles,1);
    assert(r.created>0&&r.engines.length===r.created);
    assert(r.engines.every(e=>e===(fallback?'typescript':'rust')),key);
  }
}
for(const key of ['panel','recheck1','recheck2']){
  const c=checks[key].result.checks;
  assert(c.advanced&&c.reconnected&&c.pauses&&c.timer.paused&&c.channels.forgotten&&c.channels.isolated);
  assert(Object.values(c.lateMetadata).every(Boolean));
  assert(c.initial.height<=600&&c.playing.width===376);
  assert(c.transport.scrubRespected&&Math.abs(c.transport.resumeDelta-5)<1);
}
assert(Object.values(checks.options.result).every(Boolean));
assert.equal(checks.panelIdle.result.compiles,0);
assert(checks.panelFault.result.fallback&&checks.panelFallback.result.fallback);
const timer=checks.panelTimer.result;
assert(timer.paused&&timer.popupClosed&&timer.elapsedMs>=300000&&timer.elapsedMs<310000);
const timing=checks.startup.result.checks.startup.results;
assert(timing.length===8&&timing.every(r=>Math.abs(r.audioToSignal-.38)<.001));
const fault=checks.voiceGraph.result.find(r=>r.fail);
assert(fault.failed&&fault.dryError===0);
const [a,b]=data.demo;
assert(a.seconds>b.seconds&&a.volumeGapDb>b.volumeGapDb);
assert(Math.abs(checks.listening.result.recording.renderedSeconds-b.seconds)<.001);
for(const buildName of ['v4','v5']){
  const paired=Object.entries(data.repetitions).filter(([id])=>id.endsWith(buildName)).map(([,run])=>run.result);
  assert.equal(paired.length,3);
  assert(paired.every(r=>r.engines[0]==='rust'&&r.checks.noisySpeech.activeMs===3680&&r.errors.length===0));
  const measures=paired.map(r=>r.checks.noisySpeech.fastActiveMs);
  console.log(buildName,'noisy playback event overlap in ms',measures.join(', '));
}
console.log('Release measurements verified, including sleep timer, saved channels, fault recovery and recording durations.');
