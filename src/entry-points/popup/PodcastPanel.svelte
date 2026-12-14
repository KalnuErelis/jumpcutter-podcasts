<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { changePodcast, currentPreset, togglePreset, sleepIntervals, type PodcastPreset,
    type PodcastPreferences } from '@/settings/podcastPreferences';
  import { podcastSettings } from '@/settings/podcastSettings';
  import type { Settings } from '@/settings';
  import { ControllerKind_STRETCHING } from '@/settings';
  import type { TelemetryMessage } from '../content/AllMediaElementsController';
  import { browserOrChrome } from '@/webextensions-api-browser-or-chrome';
  import VoiceTrace from './VoiceTrace.svelte';

  type PanelSettings = PodcastPreferences & Pick<Settings, 'enabled' | 'lifetimeTimeSavedComparedToSoundedSpeed'
    | 'popupSoundedSpeedMin' | 'popupSoundedSpeedMax' | 'popupSoundedSpeedStep'>;
  export let settings: PanelSettings;
  export let record: TelemetryMessage | undefined;
  export let waiting: boolean;
  export let update: (values: Partial<Settings>) => void;
  export let transport: (seconds: number) => void;
  export let setTimer: (minutes: number) => void;
  function remaining(end?: number) {
    if (!end) return 'Sleep timer';
    const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    return Math.floor(seconds/60) + ':' + String(seconds % 60).padStart(2, '0') + ' left';
  }
  $: timer = remaining(record?.sleepEnd);

  const standardSpeeds = [1, 1.15, 1.25, 1.5, 2];
  const formatSpeed = (x: number) => Number(x.toFixed(2)) + '×';
  function formatTime(value: number) {
    const seconds = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
    if (seconds < 60) return seconds + 's';
    const minutes = Math.floor(seconds / 60);
    return minutes < 60 ? minutes + 'm ' + seconds % 60 + 's' : Math.floor(minutes / 60) + 'h ' + minutes % 60 + 'm';
  }
  function average(data: TelemetryMessage | undefined) {
    if (!data) return;
    const stats = data.sessionTimeSaved;
    const duration = stats.wouldHaveLastedIfSpeedWasIntrinsic;
    const listened = duration - stats.timeSavedComparedToIntrinsicSpeed;
    if (listened > .25 && Number.isFinite(duration / listened)) return formatSpeed(duration / listened);
  }
  $: channel = record?.channel;
  $: saved = !!(channel && settings.channelPresets?.[channel.key]);
  $: preset = currentPreset(settings, channel?.key);
  $: speech = preset.soundedSpeed;
  $: speedMin = settings.popupSoundedSpeedMin ?? .25;
  $: speedMax = settings.popupSoundedSpeedMax ?? 4;
  $: step = settings.popupSoundedSpeedStep || .05;
  $: pause = podcastSettings(preset.simpleSlider);
  $: total = formatTime(record?.lifetimeTimeSaved.timeSavedComparedToSoundedSpeed
    ?? settings.lifetimeTimeSavedComparedToSoundedSpeed);
  $: pace = average(record);
  $: supported = !record || record.controllerType === ControllerKind_STRETCHING;
  $: voice = record && 'voiceStatus' in record ? record.voiceStatus : undefined;
  $: engine = record && 'detectorEngine' in record ? record.detectorEngine : undefined;
  $: playing = !!record && !record.paused;
  $: problem = !supported || record?.elementLikelyCorsRestricted;
  $: notice = !settings.enabled ? 'Off · YouTube controls playback' :
    problem ? 'Using original audio on this video' :
    !record ? waiting ? 'Connecting…' : 'Play a video on YouTube' :
    record.paused ? 'Paused' : !record.elementPlaybackActive ? 'Buffering…' : pace ? pace + ' average' : 'Playing';

  function change(values: Partial<PodcastPreset>) {
    update(changePodcast(settings, channel?.key, values));
  }
  function setSpeed(n: number) {
    change({ soundedSpeed: Math.min(speedMax, Math.max(speedMin, +n.toFixed(3))) });
  }
</script>

<main class="podcasts" class:disabled={!settings.enabled}>
  <header>
    <div class="brand">
      <svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden="true">
        <g transform="skewX(-11)" stroke="currentColor" stroke-width="3.3" stroke-linecap="round">
          <path d="M5 11v4M10 6v14M15 3v20M20 7v12M25 11v4"/>
        </g>
      </svg>
      Jump Cutter
    </div>
    <label class="power">
      <span>{settings.enabled ? 'On' : 'Off'}</span>
      <input id="master" aria-label="Enable Jump Cutter" type="checkbox" role="switch"
        checked={settings.enabled} on:change={e => update({enabled:e.currentTarget.checked})}/>
    </label>
  </header>

  <section class="deck" aria-label="Playback">
    <div class="numbers">
      <div>
        <strong class="total" title="All time saved by shortening pauses">{total}</strong>
        <div class="caption">Saved on pauses</div>
      </div>
      <div class="trace">
        <VoiceTrace record={preset.shortenPauses ? record : undefined}/>
      </div>
    </div>
    <div class="transport">
      <div class="buttons">
        <button type="button" class="jump" disabled={!record?.canSeek} on:click={() => transport(-15)}
          aria-label="Back 15 seconds" title="Back 15 seconds">
          <svg width="27" height="27" viewBox="0 0 28 28" aria-hidden="true">
            <path d="M14 5a10 10 0 1 1-8.6 4.9M14 1.6l-4 3.3 4 3.4"/>
            <text x="14" y="18.7">15</text>
          </svg>
        </button>
        <button type="button" class="play" disabled={!record} on:click={() => transport(0)}
          aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause' : 'Play'}>
          <svg width="19" height="19" viewBox="0 0 20 20" aria-hidden="true">
            {#if playing}<rect x="4" y="3" width="4.3" height="14" rx="1"/><rect x="11.7" y="3" width="4.3" height="14" rx="1"/>
            {:else}<path d="M5.2 3.4q0-2 1.8-1l10.1 6.4q1.7 1.2 0 2.4L7 17.6q-1.8 1-1.8-1Z"/>{/if}
          </svg>
        </button>
        <button type="button" class="jump" disabled={!record?.canSeek} on:click={() => transport(30)}
          aria-label="Forward 30 seconds" title="Forward 30 seconds">
          <svg width="27" height="27" viewBox="0 0 28 28" aria-hidden="true">
            <path d="M14 5a10 10 0 1 0 8.6 4.9M14 1.6l4 3.3-4 3.4"/>
            <text x="14" y="18.7">30</text>
          </svg>
        </button>
      </div>
      <span class="notice" title="Average speed includes shortened pauses">{notice}</span>
    </div>
  </section>

  <div class="choices">
    <section class="pace" aria-label="Listening speed">
      <div class="row">
        <h2>Speech speed</h2>
        <div class="stepper">
          <button type="button" disabled={speech <= speedMin} aria-label="Slower speech" on:click={() => setSpeed(speech-step)}>−</button>
          <output>{formatSpeed(speech)}</output>
          <button type="button" disabled={speech >= speedMax} aria-label="Faster speech" on:click={() => setSpeed(speech+step)}>+</button>
        </div>
      </div>
      <div class="speeds" role="group" aria-label="Speed presets">
        {#each standardSpeeds as speed}
          <button type="button" disabled={speed < speedMin || speed > speedMax} aria-pressed={speech === speed}
            on:click={() => setSpeed(speed)}>{formatSpeed(speed)}</button>
        {/each}
      </div>
    </section>
    <section class="effects" aria-label="Listening preferences">
      <label class="row effect">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 6 8 6-8 6zm10 0 8 6-8 6z"/></svg>
        <span class="copy">
          <b>Shorten pauses</b>
          <small>{preset.shortenPauses ? 'Start after ' + Math.round(pause.marginAfter*1000) + ' ms of quiet' : 'Keep the original pauses'}</small>
        </span>
        <input id="shorten" type="checkbox" role="switch" checked={preset.shortenPauses}
          on:change={e => change({shortenPauses:e.currentTarget.checked})}/>
      </label>
      {#if preset.shortenPauses}
        <div class="trim">
          <button type="button" on:click={() => change({simpleSlider:0})}>Gentle</button>
          <input id="amount" type="range" min="0" max="100" step="1" value={preset.simpleSlider}
            aria-label="Pause shortening" aria-valuetext={'Start after '+Math.round(pause.marginAfter*1000)+' milliseconds'}
            on:input={e => change({simpleSlider:e.currentTarget.valueAsNumber})}
            style={'--amount:'+preset.simpleSlider+'%'}/>
          <button type="button" on:click={() => change({simpleSlider:100})}>Tight</button>
        </div>
      {/if}
      <label class="row effect">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10v4m4.5-8v12M12 3v18m4.5-14v10M21 10v4"/></svg>
        <span class="copy">
          <b>Level voices</b>
          <small class:warning={voice === 'unavailable'}>{voice === 'unavailable' ? 'Unavailable · Original audio is playing' :
            voice === 'loading' ? 'Starting…' : 'Lift quiet guests and soften peaks'}</small>
        </span>
        <input id="level" type="checkbox" role="switch" checked={preset.levelVoices}
          on:change={e => change({levelVoices:e.currentTarget.checked})}/>
      </label>
      <label class="row effect">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.6 9A8 8 0 1 1 5 16M4 4v5h5m3-1v5l3 2"/></svg>
        <span class="copy"><b>Rewind on resume</b><small>Go back 5s after a 30s break</small></span>
        <input id="rewind" type="checkbox" role="switch" checked={preset.rewindOnResume}
          on:change={e => change({rewindOnResume:e.currentTarget.checked})}/>
      </label>
    </section>
  </div>

  {#if channel}
    <button class="remember" id="remember" type="button" aria-pressed={saved}
      title={saved ? 'Return this channel to the global settings' : 'Remember these settings on this device'}
      on:click={() => channel && update(togglePreset(settings, channel.key))}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4z"/></svg>
      <span>{saved ? 'Saved for' : 'Remember for'} <b>{channel.name}</b></span>
      {#if saved}<svg class="check" viewBox="0 0 24 24" aria-hidden="true"><path d="m4 12 5 5L20 6"/></svg>{/if}
    </button>
  {/if}
  <footer>
    <span class="audio-engine" title="Audio processing stays on your device">
      <span class="dot" class:live={!!engine}></span>
      {engine ? (engine === 'rust' ? 'Rust' : 'TypeScript') : 'Local audio'}
    </span>
    <label class="sleep" class:counting={!!record?.sleepEnd} title={record?.sleepEnd ? 'Change or cancel sleep timer' : 'Pause this tab after a set time'}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14A9 9 0 0 1 10 4 8.5 8.5 0 1 0 20 14Z"/></svg>
      {timer}
      <select id="sleep" aria-label="Sleep timer" disabled={!record} on:change={e=>{
        setTimer(Number(e.currentTarget.value));
        e.currentTarget.value = '';
      }}>
        <option value="" disabled selected>{timer}</option>
        {#each sleepIntervals as minutes}
          <option value={minutes} disabled={!minutes && !record?.sleepEnd}>
            {minutes ? minutes + ' minutes' : 'Cancel timer'}
          </option>
        {/each}
      </select>
    </label>
    <button type="button" class="settings" on:click={() => browserOrChrome.runtime.openOptionsPage()}>
      Settings
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5"/></svg>
    </button>
  </footer>
</main>
<style>
  .podcasts {
    --paper:#fcfbf8; --ink:#242324; --soft:#6b6662; --line:#1e151416; --well:#edebe7;
    --orange:#b83a12; --accent:#f86534; --accent-ink:#fff;
    background:var(--paper); color:var(--ink); width:376px; padding:0 18px;
    font:13px/1.35 -apple-system,BlinkMacSystemFont,"Helvetica Neue",Arial,sans-serif;
    font-variant-numeric:tabular-nums; -webkit-font-smoothing:antialiased;
  }
  @media (prefers-color-scheme:dark) {
    .podcasts {
      --paper:#171717; --ink:#faf7f4; --soft:#b6b0ab; --line:#343332; --well:#2a2928;
      --orange:#ff9168; --accent:#ff8050; --accent-ink:#231711;
    }
  }
  .podcasts, .podcasts * { box-sizing:border-box; }
  button, input { cursor:pointer; font:inherit; margin:0; color:inherit; }
  button { border:0; background:none; padding:0; display:inline-flex; align-items:center;
    justify-content:center; border-radius:8px; transition:transform .1s,background .16s,color .16s; }
  button:disabled { opacity:.43; cursor:default; }
  button:enabled:active { transform:scale(.965); }
  button:focus-visible, input:focus-visible { outline:2px solid var(--orange); outline-offset:3px; }
  header,.row,.numbers,.transport,footer { display:flex; align-items:center; justify-content:space-between; }
  header { height:55px; }
  .brand { display:flex; align-items:center; gap:9px; font-size:17px; font-weight:740; letter-spacing:-.6px; }
  .brand svg { color:var(--accent); }
  .power,.effect { cursor:pointer; }
  .power { display:flex; align-items:center; height:44px; gap:9px; font-size:12px; font-weight:600; }
  input[type=checkbox] {
    appearance:none; border:none; display:block; width:35px; height:21px; padding:3px; flex:none;
    border-radius:12px; background:color-mix(in srgb,var(--soft) 42%,var(--well)); transition:background .16s;
  }
  input[type=checkbox]::before { content:""; display:block; width:15px; height:15px; border-radius:100%;
      background:#fff; box-shadow:0 1px 3px #20150f30; transition:transform .17s ease-out; }
  input[type=checkbox]:checked { background:var(--accent); }
  input[type=checkbox]:checked::before { transform:translateX(14px); }
  .deck {
    color:#fff9f5; background:radial-gradient(ellipse at 98% -30%,#78391f 0%,transparent 65%),#242120;
    border:1px solid #ffffff0f; border-radius:17px; padding:15px 16px 10px;
  }
  .numbers { min-height:53px; gap:10px; }
  .total { display:block; font-size:31px; letter-spacing:-1.55px; font-weight:650; line-height:1.04; white-space:nowrap; }
  .caption { color:#d5c9c1; margin-top:4px; font-size:12px; }
  .trace { width:52%; flex-shrink:1; min-width:0; }
  .transport { margin-top:12px; border-top:1px solid #ffffff23; padding-top:9px; gap:13px; }
  .buttons { display:flex; align-items:center; gap:9px; margin-left:-6px; }
  .jump { width:38px; height:38px; border-radius:50%; }
  .jump:hover:enabled { background:#ffffff12; }
  .jump path { fill:none; stroke:currentColor; stroke-width:1.75; stroke-linecap:round; stroke-linejoin:round; }
  .jump text { fill:currentColor; text-anchor:middle; font-size:10px; font-weight:700; letter-spacing:-.2px; }
  .play { border-radius:50%; width:39px; height:39px; background:#fff8f1; color:#211e1d; }
  .play:hover:enabled { background:#ffc5ac; }
  .play svg { fill:currentColor; }
  .deck button:focus-visible { outline-color:#ffc9a9; }
  .notice { color:#ece2dc; font-size:12px; text-align:right; text-wrap:balance; }
  .pace { padding:11px 0 15px; border-bottom:1px solid var(--line); }
  h2, .copy b { font-size:14px; letter-spacing:-.24px; font-weight:630; margin:0; }
  .stepper { display:flex; align-items:center; gap:4px; margin-right:-5px; }
  .stepper button { width:32px; height:32px; font-size:20px; font-weight:450; }
  .stepper button:enabled:hover,.settings:hover { background:var(--well); }
  output { display:inline-block; min-width:47px; font-weight:660; font-size:15px; text-align:center; }
  .speeds { display:flex; gap:5px; margin-top:7px; }
  .speeds button { flex:1; min-height:33px; background:var(--well); font-size:13px; font-weight:590; }
  .speeds button:hover:enabled { background:color-mix(in srgb,var(--accent) 15%,var(--well)); }
  .speeds button[aria-pressed=true]:enabled { background:var(--ink); color:var(--paper); }
  .effects { padding:5px 0; }
  .effect { min-height:54px; gap:12px; }
  .effect svg,.remember svg,.settings svg { width:20px; height:20px; fill:none; stroke:currentColor;
    stroke-width:1.65; stroke-linecap:round; stroke-linejoin:round; flex:none; }
  .effect svg { color:var(--soft); }
  .effect:has(input:checked) svg { color:var(--orange); }
  .copy { flex:1; }
  .copy b,.copy small { display:block; }
  .copy small { margin-top:2px; font-size:12px; color:var(--soft); }
  .copy small.warning { color:var(--orange); }
  .trim { display:flex; align-items:center; margin:-5px 0 2px 32px; gap:10px; }
  .trim button { font-size:11.5px; color:var(--soft); height:27px; font-weight:540; }
  .trim button:hover { color:var(--ink); }
  input[type=range] { appearance:none; background:none; height:27px; flex:1; min-width:0; border-radius:8px; }
  input[type=range]::-webkit-slider-runnable-track {
    height:4px; border-radius:4px; background:linear-gradient(to right,var(--accent) var(--amount),var(--well) var(--amount));
  }
  input[type=range]::-webkit-slider-thumb {
    appearance:none; width:14px; height:14px; background:var(--accent); border:2px solid var(--paper);
    box-shadow:0 0 0 1px #0001,0 1px 3px #20191020; border-radius:50%; margin-top:-5px;
  }
  .remember { height:39px; gap:9px; background:var(--well); width:100%; padding:0 12px;
      text-align:left; justify-content:flex-start; font-size:12.5px; font-weight:510; margin-top:4px; }
  .remember span { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .remember svg { width:17px; height:17px; }
  .remember[aria-pressed=true],.remember:hover { color:var(--orange); background:color-mix(in srgb,var(--accent) 12%,var(--paper)); }
  .remember[aria-pressed=true] svg:not(.check) { fill:currentColor; }
  .check { margin-left:auto; }
  footer { color:var(--soft); height:44px; font-size:12px; }
  .audio-engine { display:inline-flex; align-items:center; gap:7px; }
  .dot { width:6px; height:6px; border-radius:50%; background:var(--soft); }
  .dot.live { background:#319469; }
  .sleep { position:relative; display:inline-flex; align-items:center; justify-content:center;
    padding:0 6px; height:32px; border-radius:8px; gap:5px; font-weight:560; }
  .sleep svg { width:16px; height:16px; stroke:currentColor; stroke-linejoin:round; stroke-width:1.75; fill:none; }
  .sleep.counting { color:var(--orange); }
  .sleep:has(select:enabled):hover { background:var(--well); }
  .sleep:has(select:disabled) { opacity:.64; }
  .sleep:focus-within { outline:2px solid var(--orange); }
  .sleep select { position:absolute; inset:0; width:100%; height:100%; opacity:0; font-size:16px; }
  .sleep select:enabled { cursor:pointer; }
  .settings { font-weight:550; gap:3px; min-height:36px; padding:0 6px; margin-right:-8px; }
  .settings svg { width:14px; height:14px; }
  @media (prefers-reduced-motion: reduce) {
    button, input[type=checkbox], input[type=checkbox]::before { transition:none; }
    button:enabled:active { transform:none; }
  }
  @media (forced-colors: active) {
    input[type=checkbox],input[type=range] { appearance:auto; }
    input[type=checkbox]::before { display:none; }
    button[aria-pressed=true] { outline:2px solid Highlight; }
  }
</style>
