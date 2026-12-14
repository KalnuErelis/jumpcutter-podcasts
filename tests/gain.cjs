// Test the compiled v3 detector at different player volumes, including the
// strongest simple slider setting. No browser, audio device or network is used.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const code = readFileSync(join(process.argv[2], 'content/SilenceDetectorProcessor.js'), 'utf8');
const {moduleFor,confirmRust}=require('./rust-input.cjs');
const wasmModule=moduleFor(process.argv[2]);
let runs = 0;
for (const rate of [44100, 48000, 96000]) {
  class Processor {
    port = {
      events: [],
      addEventListener(name, fn) { this.send = data => fn({data}); },
      postMessage(m) { this.events.push(m); }
    };
  }
  let Detector;
  const frame = new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate',
    'let currentFrame=0;\n' + code + '\nreturn value => currentFrame=value;')(
      Processor, (_, ctor) => Detector = ctor, rate);
  for (const [volumeThreshold, durationThreshold] of [[.001,.50],[.002,.38],[.005,.26],[.01,.14]]) {
    for (const size of [64,128,256]) {
      const base = {adaptive:true, smoothingWindowLength:.03, volumeThreshold, durationThreshold};
      let reference;
      for (const inputGain of [1, .5, .25, .0625, 1/1024]) {
        frame(0);
        const d = new Detector({processorOptions:{...base, inputGain, wasmModule}});
        let n=0;
        function feed(seconds, level) {
          const samples = new Float32Array(size).fill(level * inputGain);
          const input = [[samples]];
          for(let i=0; i < Math.ceil(seconds * rate / size); i++) {
            frame(n);
            assert(d.process(input));
            n += size;
          }
        }
        feed(.7, .07);
        feed(.8, 0);
        feed(.32, .00055);
        feed(.8, 0);
        feed(.25, .04);
        const transitions=d.port.events;
        assert.deepEqual(transitions.map(e=>e[0]),[1,0,1,0]);
        assert(transitions[1][1] < 1.53,'quiet guest ignored');
        assert(transitions[2][1] > 1.82,'accelerated before the word ended');
        if (reference) assert.deepEqual(transitions, reference);
        else reference = transitions.slice();
        d.port.send({...base, inputGain:0, suspended:true});
        d.port.send(3);
        feed(.8, 0);
        assert.equal(transitions.length,4);
        d.port.send({...base, inputGain});
        d.port.send(4);
        feed(.8, 0);
        assert.equal(transitions.length,5);
        assert.equal(transitions[4][2],4);
        confirmRust(wasmModule,d.port);
        runs++;
      }
    }
  }
}
console.log(runs + ' gain, slider, mute and resume checks passed');
