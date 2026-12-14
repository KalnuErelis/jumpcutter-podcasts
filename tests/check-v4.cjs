// Recalculate the headline measurements and verify an optional unpacked build.
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { createHash } = require('node:crypto');
const data = require('./results-v4.json');
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const median = values => {
  const x = values.slice().sort((a,b) => a-b);
  return (x[Math.floor(x.length/2)] + x[Math.floor((x.length-1)/2)]) / 2;
};
function summarize(label,batches,expected,iOld,iNew,count) {
  const a=[], b=[];
  assert.equal(batches.length,3);
  for (const batch of batches) {
    assert.equal(batch.length,expected * count);
    for(let n=0;n<expected;n++){
      const rows=batch.filter(row=>row.n===n).sort((a,b)=>a.i-b.i);
      assert.equal(rows.length,count);
      for(const [i,row] of rows.entries()){
        assert.equal(row.i,i);
        assert(row.ms>0);
        if(count===2){
          assert.equal(row.frame,17280000);
          assert.equal(row.events,359);
        }else{
          assert.equal(row.events,i?119:0);
          if(i>=2)assert.equal(row.backend,i===2?'rust':'typescript');
        }
      }
      a.push(rows[iOld].ms);
      b.push(rows[iNew].ms);
    }
  }
  const wins=b.filter((t,j)=>t<a[j]).length;
  const stats=xs=>[median(xs),Math.min(...xs),Math.max(...xs)].map(t=>t.toFixed(2)).join(' / ');
  console.log(label,'median / min / max in ms',stats(a),'to',stats(b),
    (100*(1-median(b)/median(a))).toFixed(2)+'% less time,', wins,'wins in',b.length,'pairs');
}
summarize('Detector',data.node.batches,15,0,1,2);
summarize('Web Audio',data.webAudio.map(b=>b.result.runs),16,1,2,4);
assert.deepEqual(data.node.soak.map(r=>[r.i,r.frame,r.events]),[[0,345600000,7199],[1,345600000,7199]]);
assert.deepEqual(data.parity,{scenarios:12,instances:12,blocks:76764,transitions:324,levels:76764});
let pairs=0, events=0;
for(const rows of Object.values(data.voices)){
  for(let i=0;i<rows.length;i+=2){
    const [{dir:old,...a},{dir:next,...b}]=rows.slice(i,i+2);
    assert.deepEqual([old,next],['v3','v4']);
    assert.deepEqual(a,b);
    assert.equal(a.transitions.length,a.events);
    events+=a.events;
    ++pairs;
  }
}
assert.deepEqual([pairs,events],[304,1714]);
console.log(pairs,'voice cases with',events,'matching event tuples');
for(const suite of [data.playerTests,data.installedPlayerTests]){
  for(const [mode,record] of Object.entries(suite)){
    const r=record.result;
    assert.equal(record.mode,mode);
    assert.deepEqual(r.errors,[]);
    const fallback=['blocked','clone','fault','popupFallback','voiceRestricted'].includes(mode);
    assert.equal(r.compiles,1);
    assert.equal(r.engines.length,r.created);
    assert(r.created>0&&r.engines.every(e=>e===(fallback?'typescript':'rust')));
    for(const result of Object.values(r.checks))assert(!Object.values(result).includes(false));
    if(r.checks.popup)assert.equal(r.checks.popup.text,fallback?'TypeScript':'Rust');
    if(r.checks.noisySpeech)assert.equal(r.checks.noisySpeech.activeMs,3680);
  }
}
assert.equal(hash(join(__dirname,'../rust/detector.wasm')),data.wasmSha256);
if(process.argv[2]){
  const dir=process.argv[2];
  const files=readdirSync(dir,{recursive:true,withFileTypes:true});
  assert.equal(files.filter(e=>e.isFile()).length,Object.keys(data.productionFileHashes).length);
  assert(!files.some(e=>e.isSymbolicLink()));
  for(const [name,sha] of Object.entries(data.productionFileHashes))assert.equal(hash(join(dir,name)),sha,name);
  require('./rust-input.cjs').moduleFor(dir);
  console.log('Verified',Object.keys(data.productionFileHashes).length,'production files and the embedded detector');
}
