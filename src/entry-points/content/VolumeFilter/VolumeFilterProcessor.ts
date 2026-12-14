/**
 * @license
 * Copyright (C) 2020, 2021, 2022  WofWca <wofwca@protonmail.com>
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
import RollingRms from './RollingRms';

class VolumeFilterProcessor extends WorkaroundAudioWorkletProcessor {
  private readonly meter: RollingRms;

  constructor(options: AudioWorkletNodeOptions = {}) {
    super(options);
    this.meter = new RollingRms(options.parameterData?.smoothingWindowLength ?? 0.02);
  }

  static get parameterDescriptors() {
    return [{
      name: 'smoothingWindowLength',
      defaultValue: 0.02,
      minValue: 0,
      automationRate: 'k-rate' as const,
    }];
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    const input = inputs[0];
    if (input.length) outputs[0][0].fill(this.meter.measure(input));
    return this.keepAlive;
  }
}

registerProcessor('VolumeFilter', VolumeFilterProcessor);
