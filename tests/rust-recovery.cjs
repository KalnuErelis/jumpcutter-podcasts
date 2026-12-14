// Force initialization and processing failures around the actual compiled worklet.
// Check that playback leaves accelerated mode on a fault and keeps detecting pauses.
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const dir=process.argv[2];
const wasmModule=require('./rust-input.cjs').moduleFor(dir);
assert(wasmModule);
const script=readFileSync(join(dir,'content/SilenceDetectorProcessor.js'),'utf8');
const rate=48000;
for (const fault of ['instantiate','process','growth']) {
  let Detector, failure, fired=0, allocations=0;
  class Mock {
    port = {
      events: [],
      addEventListener(name,fn){this.send=data=>fn({data});},
      postMessage(value){this.events.push(value);}
    };
  }
  const bridge={Instance:class {
    constructor(module) {
      if(fault==='instantiate'){fired++;throw new Error('test constructor failure');}
      const real = new WebAssembly.Instance(module).exports;
      this.exports={ ...real,
        allocate(n){
          allocations++;
          if(failure==='growth'){fired++;throw new RangeError('test capacity change');}
          return real.allocate(n);
        },
        process(...args){
          if(failure==='process'){fired++;throw new WebAssembly.RuntimeError('test trap');}
          return real.process(...args);
        }
      };
    }
  }};
  const setFrame=new Function('AudioWorkletProcessor','registerProcessor','sampleRate','WebAssembly',
    'let currentFrame=0;\n'+script+'\nreturn v=>currentFrame=v;')(Mock,(_,D)=>Detector=D,rate,bridge);
  const settings={volumeThreshold:.002,durationThreshold:.38,smoothingWindowLength:.03,adaptive:true,wasmModule};
  const d=new Detector({processorOptions:settings});
  const events=d.port.events;
  const engine=()=>{d.port.send('engine');return events.pop();};
  let frame=0;
  function feed(count,y,size=128){
    const channel=new Float32Array(size).fill(y);
    for(let i=0;i<count;i++){
      setFrame(frame);
      assert(d.process([[channel,channel]]));
      frame+=size;
    }
  }
  assert.equal(engine(),fault==='instantiate'?'typescript':'rust');
  d.port.send(5);
  feed(200,0);
  assert.deepEqual(events,[[1,.38,5]]);
  const now=frame;
  failure=fault;
  feed(1,.04,fault==='growth'?512:128);
  assert.equal(fired,1);
  if(fault!=='instantiate')assert.equal(events.pop(),'typescript','live fallback announcement');
  assert.equal(engine(),'typescript');
  assert.deepEqual(events[1],[0,now/rate,5]);
  feed(240,0);
  feed(10,.02);
  assert.deepEqual(events.map(x=>x[0]),[1,0,1,0]);
  assert(events.every(e=>e[2]===5));
  if(fault==='process')assert.equal(allocations,1,'unexpected allocation during stable playback');
}
console.log('Constructor error, processing trap and input growth failure recovered at the normal rate.');
