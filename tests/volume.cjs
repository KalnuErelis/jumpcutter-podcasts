// node tests/volume.cjs dist-chromium
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const code = readFileSync(join(process.argv[2], 'content', 'VolumeFilterProcessor.js'), 'utf8');
let cases = 0;
for (const rate of [44100, 48000, 96000]) {
  let Filter;
  const install = new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', code);
  install(class { port = {}; }, (_, processor) => { Filter = processor; }, rate);
  for (const seconds of [0.03, 0.05]) {
    const window = Math.round(seconds * rate);
    const params = {smoothingWindowLength: new Float32Array([seconds])};
    for (const size of [64, 128, 256, 511]) {
      const meter = new Filter({parameterData: {smoothingWindowLength: seconds}});
      const reference = new Float64Array(window);
      let position = 0;
      for (let block = 0; block < 150; block++) {
        const input = Array.from({length: 1 + block % 6}, () => new Float32Array(size));
        const output = new Float32Array(size);
        for (let i = 0; i < size; i++) {
          let energy = 0;
          for (let c = 0; c < input.length; c++) {
            input[c][i] = block < 65 ? Math.sin((position + 31*c) / 12) : 0;
            energy += input[c][i] ** 2;
          }
          reference[position++ % window] = energy / input.length;
        }
        const expected = Math.fround(Math.sqrt(reference.reduce((a,b) => a+b, 0) / window));
        meter.process([input], [[output]], params);
        assert(output.every(value => value === expected), 'RMS mismatch');
        cases++;
      }
    }
    const meter = new Filter({parameterData: {smoothingWindowLength: seconds}});
    let frames = 0;
    for (const size of [128, 3, 64, 512, 217, 1024, 2048, 4096]) {
      const output = new Float32Array(size);
      meter.process([[new Float32Array(size).fill(.25)]], [[output]], params);
      frames += size;
      const expected = Math.fround(.25 * Math.sqrt(Math.min(1, frames / window)));
      assert(output.every(value => value === expected), 'Variable quantum mismatch');
      cases++;
    }
  }
}
console.log(cases + ' volume blocks passed');
