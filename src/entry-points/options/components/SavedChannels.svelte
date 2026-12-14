<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { addOnStorageChangedListener, getSettings, setSettings, type Settings } from '@/settings';
  import { podcastSettings } from '@/settings/podcastSettings';
  import type { PodcastPreset } from '@/settings/podcastPreferences';

  export let initial: Settings['channelPresets'];
  let presets = initial ?? {};
  let removed: { name: string; preset: PodcastPreset } | undefined;
  let busy = false;
  let failed = false;

  onMount(() => addOnStorageChangedListener(changes => {
    if (changes.channelPresets) presets = changes.channelPresets.newValue ?? {};
  }));

  async function change(name: string, restore?: PodcastPreset) {
    if (busy) return;
    busy = true;
    failed = false;
    try {
      // Re-read to preserve changes from other players while this page was open.
      const current = (await getSettings('channelPresets')).channelPresets ?? {};
      const next = { ...current };
      if (restore) {
        if (!next[name]) next[name] = restore;
      } else {
        delete next[name];
      }
      await setSettings({ channelPresets: next });
      presets = next;
      removed = !restore && current[name] ? { name, preset: current[name] } : undefined;
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  }

  function details(preset: PodcastPreset) {
    const ms = Math.round(podcastSettings(preset.simpleSlider).marginAfter * 1000);
    return [preset.soundedSpeed + '×', preset.shortenPauses ? 'Shorten after ' + ms + ' ms' : 'Original pauses',
      preset.levelVoices && 'Level voices', preset.rewindOnResume && 'Rewind on resume'].filter(Boolean).join(' · ');
  }
  $: names = Object.keys(presets).sort((a, b) => a.localeCompare(b));
</script>

<section id="channels" aria-labelledby="saved-channels">
  <h2 id="saved-channels">Saved channels</h2>
  {#if names.length}
    <p>These listening settings stay on this device. Forget a channel to use your usual settings.</p>
    <ul>
      {#each names as name (name)}
        <li>
          <div><strong>{name}</strong><small>{details(presets[name])}</small></div>
          <button type="button" disabled={busy} aria-label={'Forget ' + name} on:click={() => change(name)}>Forget</button>
        </li>
      {/each}
    </ul>
  {:else}
    <p>Play a YouTube video and choose <strong>Remember for</strong> in Jump Cutter to save a channel’s listening settings on this device.</p>
  {/if}
  {#if failed}
    <p role="alert">Couldn’t update saved channels. Please try again.</p>
  {:else if removed && !presets[removed.name]}
    {@const last = removed}
    <div class="undo" role="status">
      <span>Forgot {last.name}</span>
      <button type="button" disabled={busy} on:click={() => change(last.name, last.preset)}>Undo</button>
    </div>
  {/if}
</section>
<style>
  section { border-radius: 14px; padding: 18px 20px; margin: 0 0 24px; background: #f7f5f2; color: #24211f; }
  h2 { font-size: 18px; margin: 0; }
  p, small { line-height: 1.5; margin: 5px 0 0; color: #605853; font-size: 14px; }
  small { display: block; margin-top: 2px; }
  ul { margin: 14px 0 0; padding: 0; }
  li, .undo { display: flex; align-items: center; justify-content: space-between; gap: 12px;
    padding: 12px 0; border-top: 1px solid #82756e44; font-size: 15px; }
  li:last-child, .undo { padding-bottom: 0; }
  .undo { margin-top: 12px; }
  div, span { overflow-wrap: anywhere; min-width: 0; }
  button { font: inherit; font-size: 14px; font-weight: 600; background: transparent; padding: 8px 12px;
    border-radius: 9px; border: 1px solid #82756e70; color: #a6380e; cursor: pointer; }
  button:hover { background: #df612322; }
  button:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
  @media (prefers-color-scheme: dark) {
    section { background: #282525; color: #fcfaf8; }
    p, small { color: #c8c0bb; }
    button { color: #ff976f; }
  }
</style>
