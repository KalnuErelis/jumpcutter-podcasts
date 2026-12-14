// Summarize the saved measurements and optionally verify an unpacked build.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createHash } = require('node:crypto');
const data = require('./results-v3.json');
const median = values => {
  const x = values.slice().sort((a,b)=>a-b);
  return (x[Math.floor(x.length/2)] + x[Math.floor((x.length-1)/2)]) / 2;
};
for (const [test,rows] of Object.entries(data.voices)) {
  const rollup = dir => {
    const group = rows.filter(r=>r.dir===dir);
    const sum = key => group.reduce((a,b)=>a+b[key],0);
    return {runs:group.length, active:sum('activeBlocks')*128/48000, fast:sum('fastActive')*128/48000,
      gap:100*sum('gapFast')/sum('gapTotal')};
  };
  const old=rollup('v2'), next=rollup('v3');
  assert.equal(old.active, next.active);
  assert.equal(old.runs, next.runs);
  console.log(test, next.runs, 'pairs,', next.active, 's active,', old.fast.toFixed(3), 'to', next.fast.toFixed(3),
    's accelerated,', old.gap.toFixed(1), 'to', next.gap.toFixed(1), '% of gaps accelerated');
}
for (const i of [0,1]) {
  const times = data.node.sixMinutes.filter(r=>r.i===i).map(r=>r.ms);
  console.log(data.node.i[i], 'Node median', median(times), 'ms');
}
for (const ver of [2,3,0]) {
  const times = data.earlierBrowserTests.offlineRender.filter(r=>r.ver===ver).map(r=>r.ms);
  console.log(ver ? 'v'+ver : 'control', 'earlier offline Chrome median', median(times), 'ms');
}
if (process.argv[2]) {
  const entries = Object.entries(data.productionFileHashes);
  for (const [name,expected] of entries) {
    const bytes=readFileSync(join(process.argv[2],name));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),expected,name);
  }
  console.log('Verified',entries.length,'files against the installed build.');
}
