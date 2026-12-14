/**
 * @license
 * Copyright (C) 2020, 2021, 2022, 2025  WofWca <wofwca@protonmail.com>
 *
 * This file is part of Jump Cutter Browser Extension.
 *
 * Jump Cutter Browser Extension is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * Jump Cutter Browser Extension is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with Jump Cutter Browser Extension.  If not, see <https://www.gnu.org/licenses/>.
 */

import WorkaroundAudioWorkletProcessor from '../WorkaroundAudioWorkletProcessor';
import RustDetector from './RustDetector';
import RollingRms from '../VolumeFilter/RollingRms';
import {
  type DetectionSettings, type DetectorOptions, type SilenceDetectorMessage, SilenceDetectorEventType,
} from './SilenceDetectorMessage';

// Read the original channels directly. The audible signal bypasses this meter.
class SilenceDetectorProcessor extends WorkaroundAudioWorkletProcessor {
  private readonly windowSeconds: number;
  private engineRequested = false;
  private meter?: RollingRms;
  private rust?: RustDetector;
  private generation = 0;
  private lastSoundEnd = currentFrame;
  private silent = false;
  private floor = 0;
  private level = 0;
  private threshold = 0;
  private reference = 0;
  private durationFrames = 0;
  private adaptive = false;
  private suspended = false;

  constructor(options: AudioWorkletNodeOptions = {}) {
    super(options);
    const settings = options.processorOptions as DetectorOptions;
    this.windowSeconds = settings.smoothingWindowLength;
    if (settings.wasmModule) {
      try {
        this.rust = new RustDetector(settings.wasmModule, this.windowSeconds);
      } catch {
        // A runtime can reject instantiation even when compilation succeeded.
      }
    }
    if (!this.rust) this.meter = new RollingRms(this.windowSeconds);
    this.configure(settings);
    this.port.addEventListener('message', ({ data }) => {
      if (typeof data === 'number') {
        this.generation = data;
        this.lastSoundEnd = currentFrame;
        this.silent = false;
        this.floor = this.level = 0;
        this.rust?.api.reset(currentFrame);
        this.meter?.reset();
      } else if (data === 'level') {
        this.port.postMessage(this.rust ? this.rust.api.level() : this.level);
      } else if (data === 'engine') {
        this.engineRequested = true;
        this.port.postMessage(this.rust ? 'rust' : 'typescript');
      } else if (typeof data === 'object' && data) {
        this.configure(data);
      }
    });
  }

  private configure(settings: DetectionSettings) {
    this.suspended = !!settings.suspended;
    const gain = settings.inputGain ?? 1;
    this.threshold = settings.volumeThreshold * gain;
    // At higher slider settings the ceiling increases fivefold. Keep the
    // reference for quiet voices at the normal slider's 0.002 RMS or below.
    this.reference = Math.min(settings.volumeThreshold, .002) * gain;
    this.durationFrames = Math.ceil(settings.durationThreshold * sampleRate);
    this.adaptive = settings.adaptive;
    this.rust?.api.configure(this.threshold, this.reference, this.durationFrames, +this.adaptive);
  }

  process(inputs: Float32Array[][]) {
    if (this.suspended) return this.keepAlive;
    const input = inputs[0];
    const frames = input[0]?.length ?? 0;
    if (this.rust) {
      try {
        const change = this.rust.process(input, frames);
        if (change) this.change(change > 0, this.rust.api.edge());
        return this.keepAlive;
      } catch {
        // A failed detector must never leave the player at the fast rate.
        this.rust = undefined;
        this.meter = new RollingRms(this.windowSeconds);
        this.lastSoundEnd = currentFrame;
        this.floor = this.level = 0;
        if (this.silent) this.change(false, currentFrame);
        if (this.engineRequested) this.port.postMessage('typescript');
      }
    }
    const end = currentFrame + frames;
    const level = frames && this.meter ? this.meter.measure(input) : 0;
    const valid = frames > 0 && Number.isFinite(level);
    this.level = valid ? level : 0;
    let threshold = this.threshold;
    if (valid && this.adaptive) {
      // Follow drops immediately. Allow faster adaptation in loud rooms while
      // keeping a quiet guest from becoming the new floor at high gap speeds.
      const scale = Math.min(threshold, Math.max(this.reference, level / 2));
      const rise = scale * frames / (2 * sampleRate);
      this.floor = Math.min(level, this.floor + rise, threshold);
      threshold = Math.min(threshold, Math.max(this.reference / 16, 1.2 * this.floor));
    }
    const sound = !valid || level >= threshold;
    if (sound) this.lastSoundEnd = end;
    const start = this.lastSoundEnd + this.durationFrames;
    const silent = !sound && end >= start;
    if (silent !== this.silent) this.change(silent, silent ? Math.max(currentFrame, start) : currentFrame);
    return this.keepAlive;
  }

  private change(silent: boolean, frame: number) {
    this.silent = silent;
    const message: SilenceDetectorMessage = [
      silent ? SilenceDetectorEventType.SILENCE_START : SilenceDetectorEventType.SILENCE_END,
      frame / sampleRate,
      this.generation,
    ];
    this.port.postMessage(message);
  }
}

registerProcessor('SilenceDetectorProcessor', SilenceDetectorProcessor);
