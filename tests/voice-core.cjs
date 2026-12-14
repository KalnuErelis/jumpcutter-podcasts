// SPDX-License-Identifier: AGPL-3.0-or-later
// node tests/voice-core.cjs [folders containing 48 kHz mono float32 speech files]
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const binary = readFileSync(join(__dirname, '../rust/voice.wasm'));
const wasm = new WebAssembly.Module(binary);
assert.deepEqual(WebAssembly.Module.imports(wasm), []);
const db = ratio => 20 * Math.log10(ratio);
const round = value => Number(value.toFixed(3));
const rms = samples => Math.sqrt(samples.reduce((sum, x) => sum + x*x, 0) / samples.length);
const peak = samples => samples.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
const scaled = (samples, factor) => samples.map(x => x * factor);
const atLevel = (samples, level) => scaled(samples, level / rms(samples));

function engine(rate = 48000) {
  const api = new WebAssembly.Instance(wasm).exports;
  api.init(rate);
  let view = new Float32Array();
  function render(input, volume = 1, quantum = 128) {
    const channels = input.length;
    const length = input[0].length;
    const output = input.map(() => new Float32Array(length));
    if (view.length < quantum * channels) {
      const ptr = api.allocate(quantum * channels);
      view = new Float32Array(api.memory.buffer, ptr, quantum * channels);
    }
    for (let offset=0; offset<length; offset+=quantum) {
      const frames = Math.min(quantum, length-offset);
      for (let c=0; c<channels; c++) {
        for (let j=0; j<frames; j++) view[c*frames+j] = input[c][offset+j] * volume;
      }
      api.process(frames, channels, volume);
      assert.equal(api.memory.buffer, view.buffer);
      for (let c=0; c<channels; c++) {
        output[c].set(view.subarray(c*frames, (c+1)*frames), offset);
      }
    }
    for (const channel of output) {
      assert(peak(channel) <= 0.96 * (Number.isFinite(volume) ? volume : 0), 'Output overflow');
    }
    assert(Number.isFinite(api.gain()));
    return output;
  }
  return {render, reset:api.reset, gain:api.gain};
}

const tone = (rate, hz, level) => Float32Array.from({length:rate},
  (_,i) => level * Math.SQRT2 * Math.sin(i*2*Math.PI*hz/rate));
function noise(rate, level) {
  let seed = 127;
  return Float32Array.from({length:rate}, () => {
    seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
    return level * Math.sqrt(12) * (seed / 2**32 - 0.5);
  });
}

// Compare an unchanged path and a constant +6 dB path to alternating speakers.
// No clipping occurs in the fixed-gain control. All measurements include onsets.
const summary = {rates:[], peaks:0, music:[], voices:[]};
for (const rate of [44100,48000,96000]) {
  const e = engine(rate);
  const quiet = tone(rate,183,0.015), loud = tone(rate,243,0.15);
  const control = tone(rate,269,0.1);
  const hiss = noise(rate,0.006);
  const inputGap = db(rms(loud) / rms(quiet));
  const fixedGap = db(rms(scaled(loud,2)) / rms(scaled(quiet,2)));
  const normalDb = db(rms(e.render([control])[0]) / rms(control));
  assert(Math.abs(normalDb) < 0.1);
  const gaps = [];
  for (let i=0; i<4; i++) {
    const [guest] = e.render([quiet]);
    const [host] = e.render([loud]);
    const gap = db(rms(host) / rms(guest));
    assert(gap < inputGap - 4 && gap < fixedGap - 4);
    assert(rms(guest) > rms(quiet)*1.5 && rms(host) < rms(loud)*1.05);
    gaps.push(round(gap));
  }
  for(const room of [hiss,noise(rate,0.0009),tone(rate,50,0.008),tone(rate,60,0.008)]) {
    e.reset();
    const [result] = e.render([room]);
    assert(Math.abs(db(rms(result)/rms(room))) < 0.05);
  }
  // An earlier single-lag gate applied as much as 9.5 dB to steady
  // low-pass noise and missed brighter speech. Check both failure modes.
  const colored=[];
  for(const smoothing of [.50,.80,.90,.95,.98,.99,.995]){
    const alpha=smoothing**(48000/rate);
    let z=0;
    const room=noise(3*rate,.006).map(x=>z=alpha*z+Math.sqrt(1-alpha**2)*x);
    e.reset();
    const [result]=e.render([room]);
    const start=Math.floor(rate/2);
    const change=db(rms(result.subarray(start))/rms(room.subarray(start)));
    assert(Math.abs(change)<.05,'steady background gain '+[rate,smoothing,change]);
    colored.push(round(change));
  }
  e.reset();
  const bright=tone(rate,1850,.009).map((x,i)=>x*Math.cos(2*Math.PI*180*i/rate));
  const [lifted]=e.render([bright]);
  const brightDb=db(rms(lifted)/rms(bright));
  assert(brightDb>3,'bright signal missed '+[rate,brightDb]);
  e.reset();
  e.render([quiet]);
  const [noiseAfterSpeech] = e.render([hiss]);
  const tail = Math.floor(rate*0.5);
  const tailGainDb = db(rms(noiseAfterSpeech.subarray(tail))/rms(hiss.subarray(tail)));
  assert(Math.abs(tailGainDb) < 0.01);
  // A loud reply immediately after a quiet voice should shed the previous gain.
  e.reset();
  e.render([tone(rate,180,0.009)]);
  const reply = tone(rate,184,0.15);
  const [response] = e.render([reply]);
  const first = Math.round(0.003*rate);
  const onset = db(rms(response.subarray(0,first)) / rms(reply.subarray(0,first)));
  assert(Math.abs(onset) < 0.6);
  summary.rates.push({rate, inputGapDb:round(inputGap), fixedGapDb:round(fixedGap),
    outputGapDb:gaps, normalDb:round(normalDb), noiseTailDb:round(tailGainDb),
    coloredNoiseDb:colored,brightDb:round(brightDb),replyFirst3msDb:round(onset)});

  // The same content must receive the same treatment at low player volume.
  // Panned and anti-phase signals must keep their channel balance.
  e.reset();
  const [reference] = e.render([quiet]);
  for (const volume of [1,0.37,1/1024]) {
    e.reset();
    const [a,b] = e.render([quiet,scaled(quiet,-0.5)],volume);
    assert(a.every((x,i) => Math.abs(x/volume-reference[i]) < 2e-6 && b[i] === -0.5*x));
  }
  const muted = e.render([quiet,quiet],0);
  assert(muted.every(c => c.every(x => x===0)));
  assert.equal(e.gain(),1);
  assert.deepEqual(e.render([quiet])[0],reference);

  // The first sample of a sudden peak must be safe even after a quiet speaker.
  for (const index of [0,1,7,73,125,127]) {
    const first = new Float32Array(128).fill(0.003);
    first[index] = index % 2 ? -1.3 : 1;
    const second = scaled(first, -0.5);
    e.reset();
    e.render([quiet]);
    const [a,b] = e.render([second,first],0.42);
    assert(Math.abs(b[index]) > 0.95 * 0.42);
    assert(b.every((x,j) => x * first[j] > 0 && a[j] === -0.5*x));
    summary.peaks++;
  }
  e.reset();
  const corrupt = Float32Array.of(NaN,Infinity,-Infinity,0,0.1,-0.1);
  const [clean] = e.render([corrupt]);
  assert(clean.slice(0,4).every(x=>x===0));
  assert(clean[4] > 0 && clean[5] < 0);
  for (const quantum of [64,128,256,512]) {
    e.reset();
    const [first] = e.render([quiet],1,quantum);
    assert(rms(first) > rms(quiet)*1.5);
    e.reset();
    assert.deepEqual(e.render([quiet],1,quantum)[0],first);
  }
  assert(e.render([new Float32Array(rate)])[0].every(x=>x===0));
}

// A quiet chord can receive gain too. The leveler does not classify music.
const chord = Float32Array.from({length:96000},(_,i) => {
  const phase = 2*Math.PI*i/48000;
  return Math.sin(phase*261.63) + 0.87*Math.sin(phase*329.63)
    + 0.72*Math.sin(phase*392) + 0.54*Math.sin(phase*523.25);
});
for (const level of [0.015,0.10,0.15]) {
  const input = atLevel(chord,level);
  const [out] = engine().render([input]);
  const gainDb = db(rms(out)/rms(input));
  if (level===0.10) assert(Math.abs(gainDb) < 0.1);
  summary.music.push({level,gainDb:round(gainDb)});
}

function mixed(speech, voiceLevel, noiseLevel) {
  const guest = atLevel(speech,voiceLevel);
  let pink = 0;
  const room = atLevel(noise(guest.length+48000,1).map((white,i) => {
    pink = 0.91*pink + Math.sqrt(1-0.91**2)*white;
    return 0.5*white + 0.57*pink + 0.73*Math.sin(2*Math.PI*62*i/48000);
  }),noiseLevel);
  // Opposite signs on the two channels let the test recover the gain applied
  // to each source separately. Both are exposed to the same linked envelope.
  const [left,right] = engine().render([
    room.map((x,i) => (guest[i]||0)+x),
    room.map((x,i) => (guest[i]||0)-x),
  ]);
  const voiceOut = guest.map((_,i) => (left[i]+right[i])/2);
  const roomOut = guest.map((_,i) => (left[i]-right[i])/2);
  const voiceDb = db(rms(voiceOut)/rms(guest));
  const roomDb = db(rms(roomOut)/rms(room.subarray(0,guest.length)));
  const gapDb = db(rms(left.subarray(-24000))/rms(room.subarray(-24000)));
  assert(Math.abs(gapDb) < 0.05);
  return {voiceDb:round(voiceDb),roomDb:round(roomDb),gapDb:round(gapDb)};
}

// Optional macOS-generated fixtures, also used to test pause detection. Use
// the same sentence at two levels to avoid bias from different speech rhythms.
for (const folder of process.argv.slice(2)) {
  const files = readdirSync(folder).filter(n=>n.endsWith('.pcm')).sort();
  assert(files.length);
  for (const name of files) {
    const bytes = readFileSync(join(folder,name));
    const speech = new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
    const gains = [0.015,0.1,0.15].map(level => {
      const input = atLevel(speech, level);
      const [output] = engine().render([input]);
      return db(rms(output) / rms(input));
    });
    const [quiet,normal,loud] = gains;
    const gap = 20 + loud - quiet;
    assert(quiet > 2.5 && Math.abs(normal) < 2 && loud < 0 && gap < 16, name);
    const guest = mixed(speech,0.015,0.003);
    const buried = mixed(speech,0.003,0.009);
    assert(guest.voiceDb > 2.5 && buried.voiceDb < 1);
    summary.voices.push({name, quietDb:round(quiet), normalDb:round(normal),
      loudDb:round(loud), outputGapDb:round(gap), guest, buried});
  }
}
console.log(JSON.stringify(summary));
