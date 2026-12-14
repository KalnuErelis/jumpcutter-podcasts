// SPDX-License-Identifier: AGPL-3.0-or-later
// One private instance per player. The module is compiled before reaching the audio thread.
interface DetectorExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  init(rate: number, windowFrames: number, frame: number): void;
  allocate(samples: number): number;
  configure(threshold: number, reference: number, holdFrames: number, adaptive: number): void;
  reset(frame: number): void;
  process(frames: number, channels: number, frame: number): number;
  level(): number;
  edge(): number;
}

export default class RustDetector {
  readonly api: DetectorExports;
  private samples: Float32Array;

  constructor(module: WebAssembly.Module, seconds: number) {
    this.api = new WebAssembly.Instance(module).exports as DetectorExports;
    this.api.init(sampleRate, Math.max(1, Math.round(seconds * sampleRate)), currentFrame);
    // Preallocate a normal stereo quantum. Reuse the view unless the input grows.
    this.samples = this.allocate(2 * 128);
  }

  private allocate(count: number) {
    const start = this.api.allocate(count);
    return new Float32Array(this.api.memory.buffer, start, count);
  }

  process(input: Float32Array[], frames: number) {
    const channels = input.length;
    const count = channels * frames;
    if (count > this.samples.length) this.samples = this.allocate(count);
    for (let c = 0; c < channels; c++) this.samples.set(input[c], c * frames);
    return this.api.process(frames, channels, currentFrame);
  }
}
