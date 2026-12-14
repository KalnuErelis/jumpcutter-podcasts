// SPDX-License-Identifier: AGPL-3.0-or-later
// Stream one row per held-out recording. Run with corpus.py.
// Compare a clip with itself at two gains, preserving all natural pauses.
// Detector scores are block-level proxies, not transcriptions or listening scores.
const assert=require('node:assert/strict');
const {readFileSync,readdirSync}=require('node:fs');
const {join}=require('node:path');
const {moduleFor,confirmRust}=require('./rust-input.cjs');
const [build,folder]=process.argv.slice(2);
const rate=48000, frames=128, gap=600;
const opts={smoothingWindowLength:.03,volumeThreshold:.002,durationThreshold:.38,adaptive:true,wasmModule:moduleFor(build)};
const speech=new WebAssembly.Module(readFileSync(join(__dirname,'../rust/voice.wasm')));
const api=new WebAssembly.Instance(speech).exports;
api.init(rate);
const ptr=api.allocate(frames);const data=new Float32Array(api.memory.buffer,ptr,frames);
class Base {
  port={addEventListener(_,fn){this.send=data=>fn({data});},postMessage(m){this.events.push(m);},events:[]};
}
let Detector;
function register(name,cls){if(name==='SilenceDetectorProcessor')Detector=cls;}
const worklet=readFileSync(join(build,'content/SilenceDetectorProcessor.js'),'utf8');
const clock=new Function('AudioWorkletProcessor','registerProcessor','sampleRate',
  'let currentFrame=0;\n'+worklet+'\nreturn frame=>currentFrame=frame;')(Base,register,rate);
const db=ratio=>20*Math.log10(ratio);
const round=x=>Number(x.toFixed(5));
function analyze(x){
  let energy=0,max=0;
  for(const sample of x){energy+=sample*sample;max=Math.max(max, Math.abs(sample));}
  const rms=Math.sqrt(energy/x.length);
  assert(rms>0);
  // One common attenuation, if needed to fit the louder copy below full scale.
  const scale=Math.min(1,.95*rms/(.083*max));
  const quiet=.01*scale/rms, normal=quiet*8.3;
  function gain(factor){
    api.reset();
    let sum=0, peak=0;
    for(let n=0;n<x.length;n+=frames) {
      const count=Math.min(frames,x.length-n);
      for(let j=0;j<count;j++) data[j]=x[n+j]*factor;
      api.process(count,1,1);
      for(let j=0;j<count;j++) {
        const sample=data[j];
        sum+=sample*sample;
        peak=Math.max(peak,Math.abs(sample));
      }
    }
    assert(peak<=.96&&sum>0&&Number.isFinite(sum));
    return db(Math.sqrt(sum/energy)/factor);
  }
  const guest=gain(quiet),host=gain(normal);
  // Precede the complete quiet recording with speech and a known 1.6 second gap.
  // Score the previous decision before delivering each new audio quantum.
  const y=new Float32Array(frames), input=[[y]];
  let frame=0, active=0, fastActive=0, fastGap=0, longest=0, streak=0, fast=false;
  clock(frame);
  const detector=new Detector({processorOptions:opts});
  function send() {
    clock(frame);
    detector.process(input);
    fast=!!detector.port.events.at(-1)?.[0];
    frame+=frames;
  }
  for(let n=0;n<375;n++){
    for(let i=0;i<frames;i++)y[i]=.06*Math.sin((frame+i)*.04);
    send();
  }
  function silence(){
    y.fill(0);
    for(let n=0;n<gap;n++){if(fast)++fastGap;send();}
  }
  silence();
  for(let n=0;n<x.length;n+=frames){
    let energy=0;
    for(let i=0;i<frames;i++){
      const s=x[n+i]??0;
      y[i]=s*quiet;
      energy+=s*s;
    }
    const strong=energy>frames*(.1*rms)**2;
    if(strong)++active;
    if(strong&&fast){
      ++fastActive;
      longest=Math.max(longest,++streak);
    }else streak=0;
    send();
  }
  silence();
  confirmRust(opts.wasmModule,detector.port);
  assert(active>0);
  return {frames:x.length,scale:round(scale),guestDb:round(guest),hostDb:round(host),
    gapAfterDb:round(db(8.3)+host-guest),active,fastActive,longest,fastGap,gap:2*gap};
}
for(const file of readdirSync(folder).filter(f=>f.endsWith('.pcm')).sort()){
  const b=readFileSync(join(folder,file));
  const x=new Float32Array(b.buffer,b.byteOffset,b.byteLength/4);
  console.log(JSON.stringify({id:file.slice(0,-4),...analyze(x)}));
}
