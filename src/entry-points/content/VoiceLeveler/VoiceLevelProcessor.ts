// SPDX-License-Identifier: AGPL-3.0-or-later
import WorkaroundAudioWorkletProcessor from '../WorkaroundAudioWorkletProcessor';

interface Leveler extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  init(rate: number): void;
  allocate(count: number): number;
  process(frames: number, channels: number, volume: number): void;
  reset(): void;
}

// This is a parallel send. The dry path always reaches the speakers untouched.
// Send only the difference so a silent, missing or crashed worklet means bypass.
class VoiceLevelProcessor extends WorkaroundAudioWorkletProcessor {
  private readonly core: Leveler;
  private samples: Float32Array;
  private volume: number;
  private mix = 0;
  private readonly ramp = 1 / (sampleRate * .012);
  private enabled = true;

  constructor(options: AudioWorkletNodeOptions = {}) {
    super(options);
    const { module, volume } = options.processorOptions;
    this.volume = volume;
    this.core = new WebAssembly.Instance(module).exports as Leveler;
    this.core.init(sampleRate);
    this.samples = this.allocate(256);
    this.port.addEventListener('message', ({ data }) => {
      if (typeof data === 'number') {
        if (!this.volume || !data) this.core.reset();
        this.volume = data;
      } else if (data === 'reset') {
        this.core.reset();
      } else if (data === 'bypass') {
        this.enabled = false;
      } else if (data === 'enable') {
        this.enabled = true;
      }
    });
    this.port.postMessage('ready');
  }

  private allocate(count: number) {
    const ptr = this.core.allocate(count);
    return new Float32Array(this.core.memory.buffer, ptr, count);
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    if (!this.keepAlive) return false;
    const input = inputs[0];
    const output = outputs[0];
    const channels = input.length;
    const frames = input[0]?.length ?? 0;
    if (!frames || channels !== output.length || !this.volume || (!this.enabled && !this.mix)) return true;

    const count = frames * channels;
    if (count > this.samples.length) this.samples = this.allocate(count);
    for (let c = 0; c < channels; ++c) this.samples.set(input[c], c * frames);
    this.core.process(frames, channels, this.volume);
    const slope = this.enabled ? this.ramp : -this.ramp;
    for (let c = 0; c < channels; ++c) {
      const offset = c * frames;
      const dry = input[c];
      const delta = output[c];
      if (this.mix === 1 && this.enabled) {
        for (let i = 0; i < frames; ++i) delta[i] = this.samples[offset + i] - dry[i];
      } else {
        for (let i = 0; i < frames; ++i) {
          const weight = Math.max(0, Math.min(1, this.mix + (i + 1) * slope));
          delta[i] = weight * (this.samples[offset + i] - dry[i]);
        }
      }
    }
    this.mix = Math.max(0, Math.min(1, this.mix + frames * slope));
    return true;
  }
}
registerProcessor('VoiceLevelProcessor', VoiceLevelProcessor);
