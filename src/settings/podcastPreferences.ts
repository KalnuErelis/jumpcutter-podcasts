// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Settings } from './index';
import { podcastSettings } from './podcastSettings';

export const sleepIntervals = [0, 5, 10, 15, 20, 30, 45, 60, 90] as const;

export interface PodcastPreset {
  soundedSpeed: number;
  simpleSlider: number;
  shortenPauses: boolean;
  levelVoices: boolean;
  rewindOnResume: boolean;
}

export type PodcastPreferences = PodcastPreset & {
  channelPresets: Record<string, PodcastPreset>;
  advancedMode: boolean;
};

export function currentPreset(base: PodcastPreferences, key?: string): PodcastPreset {
  const saved = key && !base.advancedMode ? base.channelPresets?.[key] : undefined;
  const source = saved ?? base;
  return {
    soundedSpeed: source.soundedSpeed,
    simpleSlider: source.simpleSlider,
    shortenPauses: source.shortenPauses !== false,
    levelVoices: !!source.levelVoices,
    rewindOnResume: !!source.rewindOnResume,
  };
}

export function changePodcast(base: PodcastPreferences, key: string | undefined, changes: Partial<PodcastPreset>) {
  if (key && !base.advancedMode && base.channelPresets?.[key]) {
    const next = { ...currentPreset(base, key), ...changes };
    return { channelPresets: { ...base.channelPresets, [key]: next } };
  }
  if (changes.simpleSlider !== undefined) return { ...changes, ...podcastSettings(changes.simpleSlider) };
  return changes;
}

export function togglePreset(base: PodcastPreferences, key: string) {
  const channelPresets = { ...base.channelPresets };
  if (channelPresets[key]) delete channelPresets[key];
  else channelPresets[key] = currentPreset(base);
  return { channelPresets };
}

// Resolve changes locally in each player. Applying a channel never rewrites another tab's defaults.
export function forChannel(base: Settings, key?: string): Settings {
  if (base.advancedMode || !key || !base.channelPresets?.[key]) return base;
  const preset = currentPreset(base, key);
  return { ...base, ...preset, ...podcastSettings(preset.simpleSlider), silenceSpeedSpecificationMethod: 'relativeToSoundedSpeed' };
}
