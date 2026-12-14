// Exercise the bundled detector, including its message interface and disconnected inputs.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const code=fs.readFileSync(path.join(process.argv[2],'content/SilenceDetectorProcessor.js'),'utf8');
const rate=48000;
let Detector,send;
const events=[];
class Processor {
  port={
    addEventListener(type,fn){if(type==='message')send=data=>{const e={data};this.onmessage(e);fn(e)}},
    postMessage(e){events.push(e)}
  };
}
const setFrame=new Function('AudioWorkletProcessor','registerProcessor','sampleRate',
  'let currentFrame=0;\n'+code+'\nreturn n=>currentFrame=n;')(Processor,(_,D)=>Detector=D,rate);
const wasmModule=require('./rust-input.cjs').moduleFor(process.argv[2]);
const params={wasmModule,volumeThreshold:.002,durationThreshold:.38,adaptive:true,smoothingWindowLength:.03};
const d=new Detector({processorOptions:params});
let frame=0;
function play(blocks,volume,stereo=false){
  const input=[volume===null?[]:[new Float32Array(128).fill(volume)]];
  if(stereo)input[0].push(new Float32Array(128).fill(-volume));
  for(let i=0;i<blocks;i++){
    setFrame(frame);assert(d.process(input,[],{}));frame+=128;
  }
}
play(140,0);
assert.deepEqual(events,[]);
play(4,0);
assert.equal(events[0][0],1);
play(1,.0008);
assert.equal(events[1][0],0);
send({...params,volumeThreshold:0});
play(500,0);
assert.equal(events.length,2);
send({...params,adaptive:false});
play(150,0);
assert.equal(events[2][0],1);
play(2,.0008);
assert.equal(events.length,3);
play(1,null);
assert.equal(events[3][0],0);
send(7);
play(200,.0008);
assert.equal(events[4][0],1);
assert.equal(events[4][2],7);
send(8);
send(params);
play(100,0);
assert.equal(events.length,5);
play(100,0);
assert.equal(events[5][2],8);
play(1,.02);
assert.equal(events[6][0],0);
assert.equal(events[6][2],8);
send(9);
send({...params,suspended:true});
play(500,0);
assert.equal(events.length,7);
send(10);
send(params);
play(100,.05,true);
send('level');
assert(Math.abs(events.pop()-.05)<1e-6);
play(180,0);
assert.equal(events[7][0],1);
play(1,NaN);
assert.equal(events[8][0],0);
play(220,0);
assert.equal(events[9][0],1);
send(11);
play(10,.1);send(12);send('level');
assert.equal(events.pop(),0);
play(400,null);
assert.equal(events.length,10);
if(wasmModule){send('engine');assert.equal(events.pop(),'rust')}
send('destroy');
assert.equal(d.process([[]],[],{}),false);
console.log('Passed initial hold, adaptive and manual sensitivity, zero threshold, muted input, meter, anti-phase stereo, missing/invalid input, resets and termination.');
