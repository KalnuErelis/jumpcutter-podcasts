/**
 * @license
 * Copyright (C) 2021, 2022  WofWca <wofwca@protonmail.com>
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

import type { DetectionSettings, DetectorOptions } from './SilenceDetectorMessage';

export * from './SilenceDetectorMessage';

export default class SilenceDetectorNode extends AudioWorkletNode {
  private settings: DetectionSettings;

  constructor(context: AudioContext, options: DetectorOptions) {
    super(context, 'SilenceDetectorProcessor', {
      processorOptions: options,
      numberOfOutputs: 0,
    });
    this.settings = options;
    if (BUILD_DEFINITIONS.BROWSER === 'gecko') {
      Object.setPrototypeOf(this, SilenceDetectorNode.prototype);
    }
  }

  configure(settings: DetectionSettings) {
    const previous = this.settings;
    if (settings.volumeThreshold === previous.volumeThreshold
      && settings.inputGain === previous.inputGain
      && settings.durationThreshold === previous.durationThreshold
      && settings.adaptive === previous.adaptive
      && settings.suspended === previous.suspended) return false;
    this.settings = settings;
    this.port.postMessage(settings);
    return true;
  }

  get durationThreshold() {
    return this.settings.durationThreshold;
  }

  set durationThreshold(value: number) {
    this.configure({ ...this.settings, durationThreshold: value });
  }
}
