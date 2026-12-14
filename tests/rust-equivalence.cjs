// Node 24. Usage: node tests/rust-equivalence.cjs v3-directory v4-directory detector.wasm
// Both bundles get the same synthetic channel buffers and control messages.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const [reference, candidate, file] = process.argv.slice(2);
const wasmModule = new WebAssembly.Module(readFileSync(file));
const totals = { scenarios: 0, instances: 0, blocks: 0, transitions: 0, levels: 0 };
const wasm = Object.create(WebAssembly);
wasm.Instance = class extends WebAssembly.Instance {
  constructor(...args) {
    super(...args);
    totals.instances++;
  }
};

class Processor {
  port = {
    messages: [],
    addEventListener(name, fn) {
      if (name === 'message') this.listener = fn;
    },
    postMessage(data) { this.messages.push(data); },
    send(data) {
      this.onmessage?.({data});
      this.listener({data});
    }
  };
}

function load(dir, rate) {
  const script = readFileSync(join(dir, 'content/SilenceDetectorProcessor.js'), 'utf8');
  let Detector;
  function register(name, ctor) {
    if (name === 'SilenceDetectorProcessor') Detector = ctor;
  }
  const clock = new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', 'WebAssembly',
    'let currentFrame=0;\n' + script + '\nreturn value => currentFrame=value;')(Processor, register, rate, wasm);
  return { Detector, clock };
}

function run(rate, smoothingWindowLength, volumeThreshold, durationThreshold) {
  // Start shortly before uint32 wrap and pass it during a gap.
  let frame = 2 ** 32 - Math.round(rate * .42);
  const options = { smoothingWindowLength, volumeThreshold, durationThreshold, adaptive: true };
  const old = load(reference, rate), trial = load(candidate, rate);
  function time() { old.clock(frame); trial.clock(frame); }
  time();
  const a = new old.Detector({processorOptions: {...options}});
  const before = totals.instances;
  const b = new trial.Detector({processorOptions: {...options, wasmModule}});
  assert(totals.instances > before, 'The candidate never instantiated WebAssembly');
  let generation = 0;
  let changes = [];
  function compare() {
    const expected = a.port.messages, actual = b.port.messages;
    const label = 'sample rate ' + rate + ', frame ' + frame + ', generation ' + generation;
    assert.equal(actual.length, expected.length, label);
    for (let i=0; i<expected.length; i++) {
      if (Array.isArray(expected[i])) {
        assert.deepEqual(actual[i], expected[i], label);
        assert.equal(actual[i][2], generation);
        changes.push(actual[i][0]);
        totals.transitions++;
      } else {
        const level = expected[i];
        // Channel sums with an odd number of samples may round differently.
        assert(Number.isFinite(actual[i]) && Math.abs(actual[i]-level) <= 32*Number.EPSILON*level, label);
        totals.levels++;
      }
    }
    expected.length = actual.length = 0;
  }
  function send(message) {
    time();
    if (typeof message === 'number') generation = message;
    for (const detector of [a,b]) detector.port.send(message);
    compare();
  }
  function tick(channels, alive=true) {
    time();
    assert.equal(a.process([channels],[],{}), alive);
    assert.equal(b.process([channels],[],{}), alive);
    compare();
    send('level');
    frame += channels[0]?.length || 128;
    totals.blocks++;
  }
  function play(seconds, level, gain=1) {
    const end = frame + Math.round(seconds*rate);
    const sizes = [128,63,256,1,7,128,255,64,511,3,128];
    for (let i=0; frame<end; i++) {
      const length = Math.min(end-frame, sizes[i%sizes.length]);
      const channels = [1,2,6,2][i%4];
      tick(Array.from({length:channels}, (_,c) => {
        const x = new Float32Array(length);
        for (let j=0; j<length; j++) {
          const t = (frame+j)/rate;
          x[j] = gain*level*(c%2 ? -1 : 1)*Math.sin(t*1297 + (c>>1));
        }
        return x;
      }));
    }
  }

  play(.2,.07);
  play(.75,0);
  play(.05,.04);
  assert.deepEqual(changes,[1,0]);
  for (const inputGain of [1,.12,1/1024]) {
    send({...options, inputGain});
    send(generation+1);
    play(.7,0);
    play(.15,.00055,inputGain);
    play(.75,.00008,inputGain);
    play(.1,.04,inputGain);
    send({...options, inputGain:0, suspended:true});
    send(generation+1);
    changes = [];
    play(.7,0);
    assert.deepEqual(changes,[]);
  }
  send({...options, adaptive:false});
  send(41);
  play(.7,0);
  play(.2,.00055);
  play(.1,.07);
  assert.deepEqual(changes,[1,0]);
  for (const bad of [[],[new Float32Array()], [Float32Array.of(NaN)], [Float32Array.of(Infinity)]]) {
    changes = [];
    play(.7,0);
    tick(bad);
    assert.deepEqual(changes,[1,0]);
  }
  // Exercise an uninterrupted stream of standard render quanta as well as
  // the changing block sizes above. Reset while the gap speed is active.
  send(42);
  send(options);
  changes = [];
  const quiet = new Float32Array(128);
  const gap = Math.ceil(rate*.75/128);
  for (let i=0; i<gap; i++) tick([quiet,quiet]);
  assert.deepEqual(changes,[1]);
  send(43);
  changes = [];
  const sound = new Float32Array(128).fill(.07);
  for (let i=0; i<10; i++) tick([sound]);
  assert.deepEqual(changes,[]);
  send({...options, volumeThreshold:0});
  changes = [];
  play(.7,0);
  assert.deepEqual(changes,[]);
  send(options);
  send(44);
  tick([new Float32Array(4096).fill(.07), new Float32Array(4096).fill(-.07)]);
  play(.7,0);
  assert.deepEqual(changes,[1]);
  send('destroy');
  tick([],false);
  totals.scenarios++;
}

for (const rate of [44100,48000,96000]) {
  for (const window of [.03,.05]) {
    run(rate,window,.002,.38);
    run(rate,window,.01,.14);
  }
}
assert.equal(totals.levels, totals.blocks);
console.log(JSON.stringify(totals));
