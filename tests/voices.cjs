const {moduleFor,confirmRust}=require('./rust-input.cjs');
// Feed identical synthesized sentences and seeded room noise through compiled worklets.
// Reference signal activity is a proxy for speech, not a human listening evaluation.
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const [folder,...builds] = process.argv.slice(2);
const check = process.env.HOLDOUT==='1';
const rate=48000, frames=128, seconds=frames/rate;
const maximum=process.env.MAXIMUM==='1';
const loud=process.env.LOUD_ROOM==='1';
const params={volumeThreshold:maximum ? .01 : .002,durationThreshold:maximum ? .14 : .38,adaptive:true,smoothingWindowLength:.03};
function load(dir){
  const processors={};
  class AudioWorkletProcessor{
    port={addEventListener(_,fn){this.send=data=>fn({data})},postMessage(m){this.events.push(m)},events:[]};
  }
  const register=(name, cls)=>processors[name]=cls;
  const code=['VolumeFilterProcessor','SilenceDetectorProcessor'].map(
    name=>readFileSync(join(dir,'content',name+'.js'),'utf8')).join('\n');
  const advance=new Function('AudioWorkletProcessor','registerProcessor','sampleRate',
    'let currentFrame=0;\n'+code+'\nreturn frame=>currentFrame=frame;')(AudioWorkletProcessor,register,rate);
  const old=Number(JSON.parse(readFileSync(join(dir,'manifest.json'))).version.split('.')[3])<3;
  return {processors,advance,old,dir,wasmModule:moduleFor(dir)};
}
const versions=builds.map(load);
const fp={smoothingWindowLength:[.03]},dp={volumeThreshold:[params.volumeThreshold],durationThreshold:[params.durationThreshold],adaptive:[1]};
const files=readdirSync(folder).filter(n=>n.endsWith('.pcm')).sort();
assert(files.length>0&&versions.length);
for(const file of files){
  const raw=readFileSync(join(folder,file));
  const voice=new Float32Array(raw.buffer,raw.byteOffset,raw.byteLength/4);
  const rms=Math.sqrt(voice.reduce((energy,x)=>energy+x*x,0)/voice.length);
  const activeSamples=voice.map(x=>Math.abs(x)/rms);
  const first=activeSamples.findIndex(x=>x>.1);
  const last=activeSamples.findLastIndex(x=>x>.1);
  assert(first>=0&&last>first);
  const blocks=Math.ceil((last-first+1)/frames);
  const gapBlocks=Math.round(1.6/seconds);
  const leadBlocks=Math.round(1.5/seconds);
  const rooms=loud?[.002,.003,.004,.006,.008]:check?[.00018,.00049,.0008,.0012,.00172]:[0,.0003,.0009,.0015];
  const gains=loud?[.04,.02,.01,.004]:check?[.022,.003,.00135,.00068]:[.04,.004,.001,.0005];
  for(const noise of rooms)for(const gain of gains){
    if(gain<noise)continue;
    let seed=check?991:127, pink=0;
    const test=[];
    for(let b=0;b<leadBlocks+blocks+2*gapBlocks;b++){
      const left=new Float32Array(frames),right=new Float32Array(frames);
      const n=b-leadBlocks-gapBlocks;
      let energy=0;
      for(let j=0;j<frames;j++){
        const i=first+n*frames+j;
        const x=i>=first&&i<=last?voice[i]/rms:0;
        energy+=x*x;
        const sample=b<leadBlocks?.06*Math.sin((b*frames+j)*.04):x*gain;
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        const white=(seed/2**32-.5)*Math.sqrt(12);
        // The second set has correlated channels, low-frequency rumble, and a varying noise floor.
        pink=.91*pink+Math.sqrt(1-.91**2)*white;
        const t=(b*frames+j)/rate;
        const room=check?noise*(.5*white+.57*pink+.73*Math.sin(2*Math.PI*62*t))*(.96+.07*Math.sin(t*5)):noise*white;
        left[j]=sample+room;right[j]=sample+(check?.86:-1)*room;
      }
      test.push({input:[[left,right]],active:energy>frames*.1**2,gap:n>=blocks||(b>=leadBlocks&&n<0)});
    }
    for(const {processors,advance,old,dir,wasmModule} of versions){
      advance(0);
      const filter=old&&new processors.VolumeFilter({parameterData:fp});
      const det=new processors.SilenceDetectorProcessor({processorOptions:{...params,wasmModule}});
      const meter=[[new Float32Array(frames)]];
      let accelerated=0, protectedBlocks=0, activeBlocks=0, gapFast=0, gapTotal=0;
      for(let b=0;b<test.length;b++){
        const {input,active,gap}=test[b];
        advance(b*frames);
        if(old){filter.process(input,meter,fp);det.process(meter,[],dp)}
        else det.process(input);
        // Score the decision from this block on the next, without main-thread latency.
        if(active){activeBlocks++;if(!accelerated)protectedBlocks++}
        if(gap){gapTotal++;if(accelerated)gapFast++}
        accelerated=det.port.events.at(-1)?.[0]??0;
      }
      confirmRust(wasmModule,det.port);
      assert.equal(gapTotal,2*gapBlocks);
      assert(activeBlocks>0);
      console.log(JSON.stringify({dir,file,gain,noise,activeBlocks,fastActive:activeBlocks-protectedBlocks,gapFast,gapTotal,
        events:det.port.events.length,transitions:det.port.events}));
    }
  }
}
