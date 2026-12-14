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

// One measurement per render quantum, shared by the pause detector and clone meter.
export default class RollingRms {
  private readonly energies: Float64Array;
  private readonly lengths: Uint32Array;
  private next = 0;

  private readonly window: number;

  constructor(seconds: number) {
    this.window = Math.max(1, Math.round(seconds * sampleRate));
    this.energies = new Float64Array(this.window);
    this.lengths = new Uint32Array(this.window);
  }

  reset() {
    this.next = 0;
    this.lengths.fill(0);
  }

  private append(input: Float32Array[], start: number, end: number) {
    let energy = 0;
    for (let channel = 0; channel < input.length; channel++) {
      const samples = input[channel];
      // Independent partial sums avoid one long dependency chain in the hot loop.
      let a = 0, b = 0, c = 0, d = 0;
      let i = start;
      for (; i + 3 < end; i += 4) {
        a += samples[i] * samples[i];
        b += samples[i + 1] * samples[i + 1];
        c += samples[i + 2] * samples[i + 2];
        d += samples[i + 3] * samples[i + 3];
      }
      energy += (a + b) + (c + d);
      for (; i < end; i++) energy += samples[i] * samples[i];
    }
    this.energies[this.next] = energy / input.length;
    this.lengths[this.next] = end - start;
    if (++this.next === this.energies.length) this.next = 0;
  }

  measure(input: Float32Array[]): number {
    const frames = input[0].length;
    const window = this.window;
    // Split where the trailing window will eventually cut this block. For a steady
    // quantum size the RMS then matches the sample-by-sample window at every block end.
    const split = frames - window % frames;
    this.append(input, 0, split);
    if (split < frames) this.append(input, split, frames);

    // Re-sum only the recent blocks so rounding errors never accumulate over an episode.
    let energy = 0;
    let remaining = window;
    let index = this.next;
    while (remaining > 0) {
      if (index === 0) index = this.energies.length;
      const length = this.lengths[--index];
      if (!length) break;
      // Only a change in quantum size can leave a partial block at the old edge.
      energy += this.energies[index] * (length > remaining ? remaining / length : 1);
      remaining -= length;
    }
    return Math.sqrt(energy / window);
  }
}
