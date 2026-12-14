const {moduleFor,confirmRust}=require('./rust-input.cjs');
// Run with Node 24, passing 1 or 2 unpacked extension directories.
// Measures the bundled processors (without browser scheduling or YouTube).
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const assert = require('node:assert/strict');
const soak=process.env.SOAK==='1';
const rate=48000, frames=128, seconds=4, loops=soak ? 1800 : 90;
function load(dir) {
  const procs={};
  class AudioWorkletProcessor {
    port = {addEventListener(_,fn){this.send=data=>fn({data})},postMessage(m){this.events.push(m)},events:[]};
  }
  const registerProcessor=(name, cls)=>procs[name]=cls;
  const fused=Number(JSON.parse(readFileSync(join(dir,'manifest.json'))).version.split('.')[3])>=3;
  const code=['VolumeFilterProcessor','SilenceDetectorProcessor'].map(
    name=>readFileSync(join(dir,'content',name+'.js'),'utf8')).join('\n');
  const setFrame = new Function('AudioWorkletProcessor','registerProcessor','sampleRate',
    'let currentFrame=0;\n'+code+'\nreturn frame=>currentFrame=frame;')(AudioWorkletProcessor,registerProcessor,rate);
  return {procs, setFrame, fused, wasmModule:moduleFor(dir)};
}
const input=Array.from({length:rate*seconds/frames},(_,i)=>{
  const left=new Float32Array(frames),right=new Float32Array(frames);
  for(let j=0;j<frames;j++){
    const t=(i*frames+j)/rate;
    const gain=t<1.6 ? .06 : t<2.55 ? 0 : t<3.35 ? .006 : 0;
    left[j]=gain*Math.sin(2*Math.PI*320*t);
    right[j]=gain*Math.sin(2*Math.PI*220*t);
  }
  return [[left,right]];
});
const measured=[[new Float32Array(frames)]];
const fp={smoothingWindowLength:[.03]}, dp={adaptive:[1],volumeThreshold:[.002],durationThreshold:[.38]};
function run({procs,setFrame,fused,wasmModule}){
  setFrame(0);
  const filter=!fused && new procs.VolumeFilter({parameterData:{smoothingWindowLength:.03}});
  const detector=new procs.SilenceDetectorProcessor({processorOptions:{
    wasmModule, volumeThreshold:.002,durationThreshold:.38,adaptive:true,smoothingWindowLength:.03
  }});
  let frame=0;
  const start=performance.now();
  for(let n=0;n<loops;n++){
    for(let i=0;i<input.length;i++){
      setFrame(frame);
      if(fused){
        detector.process(input[i]);
      }else{
        filter.process(input[i],measured,fp);
        detector.process(measured,null,dp);
      }
      frame+=frames;
    }
  }
  const ms=performance.now()-start;
  confirmRust(wasmModule,detector.port);
  const events=detector.port.events;
  assert.equal(frame,seconds*loops*rate);
  assert.equal(events.length,loops*4-1);
  for(let i=0;i<events.length;i++){
    const [event,time]=events[i];
    const expected=Math.floor(i/4)*4+[2.01,2.55,3.76,4][i%4];
    assert.equal(event,1-i%2);
    assert(Math.abs(time-expected)<.015, 'transition '+time+' expected near '+expected);
  }
  return {ms:+ms.toFixed(2),events:events.length,frame};
}
const builds=process.argv.slice(2).map(load);
for (const build of builds) run(build);
for(let n=0;n<(soak?1:15);n++) {
  const order=[...builds.entries()];
  if(n%2)order.reverse();
  for(const [i,b] of order)console.log(JSON.stringify({i,n,...run(b)}));
}
