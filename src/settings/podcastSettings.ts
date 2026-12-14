// SPDX-License-Identifier: AGPL-3.0-or-later
// Share the curve between installation, slider changes and leaving advanced mode.
export function podcastSettings(slider: number) {
  const strength = slider / 100;
  return {
    volumeThreshold: Math.round(10 + 90 * strength ** 2) / 10000,
    silenceSpeedRaw: Math.round(38 + 30 * strength) / 20,
    marginBefore: 0,
    marginAfter: Math.round(50 - 36 * strength) / 100,
  };
}
