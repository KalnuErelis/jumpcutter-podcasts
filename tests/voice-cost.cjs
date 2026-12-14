// SPDX-License-Identifier: AGPL-3.0-or-later
// Cost of the built optional worklet with buffer copies and stereo mixing.
// This is an isolated Node measurement, with no tab, decoder or audio device.
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const dir=process.argv[2];
const moduleFor=require('./rust-input.cjs').moduleFor;
const voice=moduleFor(dir,'voice');
const rate=48000,frames=128;
const source=readFileSync(join(dir,'content/VoiceLevelProcessor.js'),'utf8');
let Leveler;
class Base{
  port={addEventListener:()=>{},postMessage:m=>assert.equal(m,'ready')};
}
new Function('AudioWorkletProcessor','registerProcessor','sampleRate',source)(
  Base,(name,type)=>{assert.equal(name,'VoiceLevelProcessor');Leveler=type;},rate);
const input=Array.from({length:rate*4/frames},(_,n)=>{
  const left=new Float32Array(frames),right=new Float32Array(frames);
  for(let i=0;i<frames;i++){
    const t=(n*frames+i)/rate;
    const gain=t<1?.12:t<2?.012:t<3?0:.18;
    const x=Math.sin(2*Math.PI*181*t)+.25*Math.sin(2*Math.PI*1737*t);
    left[i]=x*gain;right[i]=x*gain*.73;
  }
  return [[left,right]];
});
function run(seconds){
  const leveler=new Leveler({processorOptions:{volume:1,module:voice}});
  const elapsedBlocks=seconds*rate/frames;
  const output=[[new Float32Array(frames),new Float32Array(frames)]];
  const memory=leveler.samples?.buffer;
  let check=0;
  const begin=performance.now();
  for(let i=0;i<elapsedBlocks;i++){
    output[0][0].fill(0);output[0][1].fill(0);
    leveler.process(input[i%input.length],output);
    check+=Math.abs(output[0][0][17]);
  }
  const elapsedMs=performance.now()-begin;
  assert(Number.isFinite(check)&&check>0);
  if(memory)assert.equal(leveler.samples.buffer,memory);
  return {seconds,blocks:elapsedBlocks,elapsedMs:+elapsedMs.toFixed(3),check:+check.toFixed(4)};
}
run(8);
const batches=Array.from({length:9},()=>run(60));
assert(batches.every(r=>r.check===batches[0].check));
const medianMs=batches.map(r=>r.elapsedMs).sort((a,b)=>a-b)[4];
const soak=run(7200);
console.log(JSON.stringify({rate,frames,channels:2,batches,medianMs,soak}));
