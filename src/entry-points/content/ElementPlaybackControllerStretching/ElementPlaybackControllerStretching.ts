/**
 * @license
 * Copyright (C) 2020, 2021, 2022, 2023  WofWca <wofwca@protonmail.com>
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

import VoiceLeveler, { type VoiceStatus } from '../VoiceLeveler/VoiceLeveler';
import detectorBytes from '../../../../rust/detector.wasm';
import { browserOrChrome } from '@/webextensions-api-browser-or-chrome';
import { audioContext } from '@/entry-points/content/audioContext';
import {
  getOrCreateMediaElementSourceAndUpdateMap
} from '@/entry-points/content/getOrCreateMediaElementSourceAndUpdateMap';
import {
  getRealtimeMargin,
  getOptimalLookaheadDelay,
  getTotalOutputDelay,
  getDelayFromInputToStretcherOutput,
  maybeClosestNonNormalSpeed,
  destroyAudioWorkletNode,
  isPlaybackActive,
  addPlaybackStopListener,
  addPlaybackResumeListener,
} from '@/entry-points/content/helpers';
import type { StretchInfo, AudioContextTime, UnixTime, TimeDelta, MediaTime } from '@/helpers';
import type { Settings as ExtensionSettings } from '@/settings';
import { ControllerKind } from '@/settings';
import type StretcherAndPitchCorrectorNode from './StretcherAndPitchCorrectorNode';
import { assertDev, SpeedName } from '@/helpers';
import SilenceDetectorNode, { type DetectorEngine, SilenceDetectorEventType, SilenceDetectorMessage }
  from '@/entry-points/content/SilenceDetector/SilenceDetectorNode';
import type TimeSavedTracker from '@/entry-points/content/TimeSavedTracker';
import {
  setPlaybackRateAndRememberIt,
  setDefaultPlaybackRateAndRememberIt,
} from '../playbackRateChangeTracking';
import { browserHasAudioDesyncBug } from '@/helpers/browserHasAudioDesyncBug';


// Assuming normal speech speed. Looked here https://en.wikipedia.org/wiki/Sampling_(signal_processing)#Sampling_rate
const MIN_HUMAN_SPEECH_ADEQUATE_SAMPLE_RATE = 8000;
const MAX_MARGIN_BEFORE_INTRINSIC_TIME = 0.5;
// Not just MIN_SOUNDED_SPEED, because in theory sounded speed could be greater than silence speed.
const MIN_SPEED = 0.25;
const MAX_MARGIN_BEFORE_REAL_TIME = MAX_MARGIN_BEFORE_INTRINSIC_TIME / MIN_SPEED;

type ControllerInitialized =
  Controller
  & { initialized: true }
  & Required<Pick<Controller, 'initialized' | 'audioContext' | '_silenceDetectorNode'
    | '_lastActualPlaybackRateChange'>>;
type ControllerWithStretcher = Controller & Required<Pick<Controller, '_lookahead' | '_stretcherAndPitch'>>;
export type ControllerSettings =
  Pick<
    ExtensionSettings,
    'volumeThreshold'
    | 'soundedSpeed'
    | 'marginBefore'
    | 'marginAfter'
    | 'enableDesyncCorrection'
    | 'advancedMode'
    | 'levelVoices'
  > & {
    silenceSpeed: number,
    /**
     * Whether we should be skipping sounded (loud) parts
     * instead of silent parts.
     *
     * This is only supported by the cloning controller.
     */
    isOppositeDay: boolean
  };

export interface TelemetryRecord {
  clonePlaybackError?: never,
  unixTime: UnixTime,
  intrinsicTime: MediaTime,
  elementPlaybackActive: boolean,
  contextTime: AudioContextTime,
  inputVolume: number,
  detectorEngine?: DetectorEngine,
  voiceStatus?: VoiceStatus,
  lastActualPlaybackRateChange: ControllerInitialized['_lastActualPlaybackRateChange'],
  elementVolume: number,
  totalOutputDelay: TimeDelta,
  delayFromInputToStretcherOutput: TimeDelta,
  stretcherDelay: TimeDelta,
  lastScheduledStretchInputTime?: StretchInfo,
}

function isStretcherEnabled(settings: ControllerSettings) {
  return settings.marginBefore > 0;
}

const getActualPlaybackRateForSpeed = maybeClosestNonNormalSpeed;

// Every stretching controller on this page shares the same audio context.
let detectorModule: Promise<WebAssembly.Module | undefined> | undefined;
async function compileDetector() {
  try {
    return await WebAssembly.compile(detectorBytes);
  } catch {
    // Older engines and pages with restricted WebAssembly can use the JS detector.
    return undefined;
  }
}
function loadDetector() {
  return detectorModule ??= Promise.all([
    audioContext.audioWorklet.addModule(browserOrChrome.runtime.getURL('content/SilenceDetectorProcessor.js')),
    compileDetector(),
  ]).then(([, module]) => module).catch(error => {
    detectorModule = undefined;
    throw error;
  });
}

/**
 * Controls playback rate (and `.currentTime`) of an `HTMLMediaElement` (like the other ones).
 * Simply listens to the output of the target element. If it's silence, then we speed up.
 *
 * The "stretching" part is trickier. It plays a role when `marginBefore > 0`. Because we're simply
 * listening to the output of the element, we can't directly look ahead its audio, so we can only
 * slow down after a silent part when we've already reached the loud part, so it's impossible
 * to make `marginBefore` work.
 * Or is it? *Vsauce theme starts*
 * What we do is take that `marginBefore` part (which was played at a faster speed because
 * we can't look ahead) and before outputting it to the user we simply time-stretch
 * (and pitch-shift it) so that it's played back at normal speed.
 */
export default class Controller {
  static controllerType = ControllerKind.STRETCHING;

  // I'd be glad to make most of these `private` but this makes it harder to specify types in this file. TODO maybe I'm
  // just too bad at TypeScript.
  readonly element: HTMLMediaElement;
  settings: ControllerSettings;
  initialized = false;
  private finishInit!: () => void;
  private initDone = new Promise<void>(resolve => this.finishInit = resolve);
  private stopping = false;
  // Settings updates that haven't been applied because `updateSettingsAndMaybeCreateNewInstance` was called before
  // `init` finished.
  _pendingSettingsUpdates: ControllerSettings | undefined;

  private _resolveDestroyedPromise!: () => void;
  private _destroyedPromise = new Promise<void>(r => this._resolveDestroyedPromise = r);
  audioContext?: AudioContext;
  _silenceDetectorNode?: SilenceDetectorNode;
  private inputVolume = 0;
  private detectorEngine?: DetectorEngine;
  private voice?: VoiceLeveler;
  private resetDetection?: () => void;
  private levelPending = false;
  /**
   * A delay so that we have some time to process the audio before deciding how to manipulate it.
   * You can imagine that what the `HTMLMediaElement` outputs is at the output of this node,
   * and we kind of manage to "look-ahead" what it's going to output by tapping into this
   * node's input.
   * See {@link getOptimalLookaheadDelay} for more.
   */
  _lookahead?: DelayNode;
  _stretcherAndPitch?: StretcherAndPitchCorrectorNode;
  _lastActualPlaybackRateChange?: {
    time: AudioContextTime,
    value: number,
    name: SpeedName,
  };
  _didNotDoDesyncCorrectionForNSpeedSwitches = 0;
  constructor(
    videoElement: HTMLMediaElement,
    controllerSettings: ControllerSettings,
    // It's unused in this type of controller for now. Why do we specify it then? It's a hack. See
    // https://github.com/WofWca/jumpcutter/blob/d58946c0654ccc4adc94d31751f006976be2e9d5/src/content/AllMediaElementsController.ts#L68
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    __onSilenceSkippingSeek: TimeSavedTracker['onSilenceSkippingSeek'],
  ) {
    this.element = videoElement;
    this.settings = controllerSettings;
  }

  isInitialized(): this is ControllerInitialized {
    return this.initialized;
  }
  isStretcherEnabled(): this is ControllerWithStretcher {
    return isStretcherEnabled(this.settings);
  }

  async init(): Promise<this> {
    try {
      // Keep native audio intact if the browser refuses the worklet.
      const wasmModule = await loadDetector();
      if (!this.stopping) await this.initializeAudio(wasmModule);
      return this;
    } catch (error) {
      this._resolveDestroyedPromise();
      throw error;
    } finally {
      this.finishInit();
    }
  }

  private async initializeAudio(wasmModule?: WebAssembly.Module) {
    const element = this.element;
    const {
      playbackRate: elementPlaybackRateBeforeInitialization,
      defaultPlaybackRate: elementDefaultPlaybackRateBeforeInitialization,
    } = element;
    this._destroyedPromise.then(() => {
      setPlaybackRateAndRememberIt(element, elementPlaybackRateBeforeInitialization);
      setDefaultPlaybackRateAndRememberIt(element, elementDefaultPlaybackRateBeforeInitialization);
    });

    this.audioContext = audioContext;

    const options = { ...this.detectionSettings(), smoothingWindowLength: 0.03 };
    let silenceDetector: SilenceDetectorNode;
    try {
      silenceDetector = new SilenceDetectorNode(audioContext, { ...options, wasmModule });
    } catch (error) {
      // Some engines cannot clone a compiled module into the audio worklet.
      if (!wasmModule || (error as Error).name !== 'DataCloneError') throw error;
      silenceDetector = new SilenceDetectorNode(audioContext, options);
    }
    this._silenceDetectorNode = silenceDetector;
    this._destroyedPromise.then(() => destroyAudioWorkletNode(silenceDetector));

    if (this.isStretcherEnabled()) {
      this._lookahead = audioContext.createDelay(MAX_MARGIN_BEFORE_REAL_TIME);
      const StretcherAndPitchCorrectorNode = (await import(
        /* webpackExports: ['default'] */
        './StretcherAndPitchCorrectorNode'
      )).default;
      if (this.stopping) return;
      const maxSpeedToPreserveSpeech = audioContext.sampleRate / MIN_HUMAN_SPEECH_ADEQUATE_SAMPLE_RATE;
      const maxMaginStretcherDelay = MAX_MARGIN_BEFORE_REAL_TIME * (maxSpeedToPreserveSpeech / MIN_SPEED);
      this._stretcherAndPitch = new StretcherAndPitchCorrectorNode(
        audioContext,
        maxMaginStretcherDelay,
        0, // Doesn't matter, we'll update it in `_setStateAccordingToNewSettings`.
        () => this.settings,
        () => this._lookahead!.delayTime.value,
      );
      this._destroyedPromise.then(() => this._stretcherAndPitch!.destroy());
    }

    {
      // This is mainly to reduce CPU consumption while the video is paused. Also gets rid of slight misbehaviors like
      // speed always becoming silenceSpeed when media element gets paused, which causes a guaranteed audio stretch on
      // resume.
      // TODO This causes a bug - start playing two media elements (on the same <iframe>), then pause one - both will get
      // silenced. Nobody really does that, but still.
      // Tbh I don't remember why we're using a single `audioContext`. Probably because it
      // used to be good enough, and saved some memory on not creating a bunch of contexts.
      const suspendAudioContext = () => audioContext.suspend();
      let suspendAudioContextTimeoutId: number | undefined;
      const scheduleSuspendAudioContext = () => {
        clearTimeout(suspendAudioContextTimeoutId); // Just in case, e.g. `scheduleSuspendAudioContext` is called twice.

        // Isn't this too much calculation? Maybe doing `(settings.marginBefore + settings.marginAfter) * 10` would be
        // enough?
        const totalTailTime = getTotalOutputDelay(
          this._lookahead?.delayTime.value ?? 0,
          this._stretcherAndPitch?.stretcherDelay ?? 0,
          this._stretcherAndPitch?.pitchCorrectorDelay ?? 0,
        );
        // Maybe I'm calculating `totalTailTime` wrong, but it appears it's not enough – try settings `marginBefore` to
        // a high value (e.g. 0.5s) and pause the element on a sounded part, then unpause it -
        // as soon as you unpause you'll hear sound, then silence for 0.5s, then sound again (i.e. the
        // first piece of sound is not supposed to be there, it was supposed to be done playing in that tail-time
        // before `audioContext.suspend()`).
        // Chromium can spend over a second restarting a suspended audio device.
        // Leave it available for a quick resume or an immediately following player.
        const idleGrace = 2;
        suspendAudioContextTimeoutId = (setTimeout as typeof window.setTimeout)(
          suspendAudioContext,
          (totalTailTime + idleGrace) * 1000
        );
      };
      const resumeAudioContext = () => {
        clearTimeout(suspendAudioContextTimeoutId);
        audioContext.resume();
      };
      if (element.paused) scheduleSuspendAudioContext();
      else if (audioContext.state !== 'running') resumeAudioContext();
      element.addEventListener('pause', scheduleSuspendAudioContext, { passive: true });
      element.addEventListener('play', resumeAudioContext, { passive: true });
      this._destroyedPromise.then(() => {
        element.removeEventListener('pause', scheduleSuspendAudioContext);
        element.removeEventListener('play', resumeAudioContext);
        resumeAudioContext(); // In case the video is paused.
      });
    }

    const [, mediaElementSource] = getOrCreateMediaElementSourceAndUpdateMap(
      element,
      () => audioContext
    );
    this._destroyedPromise.then(() => {
      mediaElementSource.disconnect();
      mediaElementSource.connect(audioContext.destination);
    });
    let toDestinationChainLastConnectedLink: { connect: (destinationNode: AudioNode) => void }
      = mediaElementSource;
    if (this.isStretcherEnabled()) {
      mediaElementSource.connect(this._lookahead);
      this._stretcherAndPitch.connectInputFrom(this._lookahead);
      toDestinationChainLastConnectedLink = this._stretcherAndPitch;
    }
    toDestinationChainLastConnectedLink.connect(audioContext.destination);
    // The correction signal must be aligned with the dry samples. The advanced
    // pitch stretcher has variable latency and always uses its original path.
    if (!this.isStretcherEnabled()) {
      const voice = this.voice = new VoiceLeveler(mediaElementSource);
      this._destroyedPromise.then(() => voice.destroy());
    }

    {
      // A seek or buffer underrun produces zeroes unrelated to the episode's audio.
      // Ignore messages still in flight from the old timeline, even after a quick resume.
      let generation = 0;
      const reset = () => {
        silenceDetector.port.postMessage(++generation);
        if (this._lastActualPlaybackRateChange?.name === SpeedName.SILENCE) {
          const time = this._setSpeedAndLog(SpeedName.SOUNDED);
          this._stretcherAndPitch?.onSilenceEnd(time);
        }
      };
      this.resetDetection = reset;
      const onVolumeChange = () => {
        this.voice?.updateVolume();
        // Chromium includes the player's gain in the measured signal. Forget
        // samples captured at the old gain, including zeros produced by mute.
        if (silenceDetector.configure(this.detectionSettings())) reset();
      };
      element.addEventListener('volumechange', onVolumeChange);
      this._destroyedPromise.then(() => element.removeEventListener('volumechange', onVolumeChange));
      this._destroyedPromise.then(addPlaybackStopListener(element, reset));
      this._destroyedPromise.then(addPlaybackResumeListener(element, reset));
      const resetVoice = () => this.voice?.reset();
      element.addEventListener('seeking', resetVoice);
      element.addEventListener('emptied', resetVoice);
      element.addEventListener('seeking', reset);
      element.addEventListener('seeked', reset);
      this._destroyedPromise.then(() => {
        element.removeEventListener('seeking', resetVoice);
        element.removeEventListener('emptied', resetVoice);
        element.removeEventListener('seeking', reset);
        element.removeEventListener('seeked', reset);
      });
      silenceDetector.port.onmessage = ({ data }: MessageEvent<SilenceDetectorMessage | number | DetectorEngine>) => {
        if (typeof data === 'string') {
          this.detectorEngine = data;
          return;
        }
        if (typeof data === 'number') {
          this.inputVolume = data;
          this.levelPending = false;
          return;
        }
        const [silenceStartOrEnd, , messageGeneration] = data;
        if (this.stopping || !this.initialized || generation !== messageGeneration || !isPlaybackActive(element)
          || element.muted || element.volume === 0 || !this.settings.volumeThreshold) return;
        const wasSilent = this._lastActualPlaybackRateChange?.name === SpeedName.SILENCE;
        const nowSilent = silenceStartOrEnd === SilenceDetectorEventType.SILENCE_START;
        if (wasSilent === nowSilent) return;
        let elementSpeedSwitchedAt: AudioContextTime;
        if (silenceStartOrEnd === SilenceDetectorEventType.SILENCE_END) {
          // Keep in mind that we need to do `el.playbackRate =` as fast as possible here in order to not
          // skip over the start of the sentence.
          // TODO improvement: how about get `elementSpeedSwitchedAt` from 'ratechange' e.timestamp?
          elementSpeedSwitchedAt = this._setSpeedAndLog(SpeedName.SOUNDED);
          // But we're not really in a hurry to perform `onSilenceEnd` or `onSilenceStart` because there's
          // a lookahead delay (this._lookahear) so the sound doesn't get output immediately.
          // https://github.com/WofWca/jumpcutter/blob/81b4e507b68d9f7c50e90161326edc65038ae28c/src/entry-points/content/helpers/getOptimalLookaheadDelay.ts#L30-L37
          // TODO improvement: unlikely, but maybe putting everything that follows `el.playbackRate =`
          // in a `setTimeout / queueMicrotask` could make the browser actually switch the speed faster?
          // Or is it always performed synchronously?
          // https://html.spec.whatwg.org/multipage/media.html#dom-media-playbackrate
          this._stretcherAndPitch?.onSilenceEnd(elementSpeedSwitchedAt);
        } else {
          elementSpeedSwitchedAt = this._setSpeedAndLog(SpeedName.SILENCE);
          this._stretcherAndPitch?.onSilenceStart(elementSpeedSwitchedAt);

          if (browserHasAudioDesyncBug && this.settings.enableDesyncCorrection) {
            // A workaround for
            // https://bugs.chromium.org/p/chromium/issues/detail?id=1231093
            // https://issues.chromium.org/issues/40190553
            // (or https://github.com/vantezzen/skip-silence/issues/28).
            // Idea: https://github.com/vantezzen/skip-silence/issues/28#issuecomment-714317921
            // TODO remove it after some time, this has been fixed in Chromium 128.
            // When removing, don't forget to:
            // - Remove the settings key from storage.
            // - Remove the translation string.
            //
            // Gecko doesn't have this problem (anymore?). Maybe thanks to this
            // https://bugzilla.mozilla.org/show_bug.cgi?id=1712595
            // It actually doesn't get noticeably out of sync for about 50 switches, but upon correction there is a
            // noticeable rewind in sound, so we use a smaller value.
            // Why on silenceStart, not on silenceEnd? Becasue when it's harder to notice a rewind when it's silent.
            // `marginAfter` ensures there's plenty of it.
            // Actually, I don't experience any inconveniences even when it's set to 1. But rewinds actually create short
            // pauses, so let's give it some bigger value.
            const DO_DESYNC_CORRECTION_EVERY_N_SPEED_SWITCHES = 10;
            // Yes, we only increase the counter when switching to silenceSpeed, which makes the name incorrect.
            // Cry about it.
            this._didNotDoDesyncCorrectionForNSpeedSwitches++;
            if (
              this._didNotDoDesyncCorrectionForNSpeedSwitches >= DO_DESYNC_CORRECTION_EVERY_N_SPEED_SWITCHES
              // At least on YouTube, when the video is ended, performing a really short seek
              // causes it to start over for some reason:
              // https://github.com/WofWca/jumpcutter/issues/91
              && !element.ended
            ) {
              // `+=` actually makes more sense to me here because the past frames might get
              // discarded by the browser and maybe it'll have to re-buffer them. But
              // based on a bit of testing using seeking with `+=` took 132ms on average,
              // while `-=` 103.6. So I'll not be touching it for now.
              element.currentTime -= 1e-9;
              // TODO but it's also corrected when the user seeks the video manually.
              this._didNotDoDesyncCorrectionForNSpeedSwitches = 0;
            }
          }
        }

        // The delay between a message getting sent from `AudioWorkletProcessor` and
        // it getting received here, on the main thread, seems to be the bottleneck.
        // It takes from 0.005s to 0.020s (equal to an event cycle, right?), so I don't
        // think optimizing anything other than this sent-to-received delay is worth the effort.
        // I wish we could change `el.playbackRate` directly from `AudioWorkletProcessor`.
        if (IS_DEV_MODE) {
          const messageSentAt = data[1];
          const delayS = elementSpeedSwitchedAt - messageSentAt;
          if (delayS > 0.03) {
            console.warn(`Skipped too much, or too little: delay: ${delayS}s`);
          }
        }
      }
      // Drop the callback as well as closing the port so it cannot retain this player.
      this._destroyedPromise.then(() => silenceDetector.port.onmessage = null);
    }

    this.initialized = true;
    Object.assign(this.settings, this._pendingSettingsUpdates);
    this._setStateAccordingToNewSettings(this.settings, null);
    delete this._pendingSettingsUpdates;
    // The detector only emits transitions. Connect after applying the real settings
    // so an initial silence cannot be consumed before the controller is ready.
    mediaElementSource.connect(silenceDetector);
  }

  async destroy(): Promise<void> {
    this.stopping = true;
    await this.initDone;
    this._resolveDestroyedPromise();
  }

  /**
   * Can be called either when initializing or when updating settings.
   * TODO It's more performant to only update the things that rely on settings that changed, in a reactive way, but for
   * now it's like this so its harder to forget to update something.
   * @param oldSettings - better to provide this so the current state can be reconstructed and
   * respected (e.g. if a silent part is currently playing it wont change speed to sounded speed as it would if the
   * parameter is omitted).
   * TODO maybe it's better to just store the state on the class instance?
   */
  private _setStateAccordingToNewSettings(newSettings: ControllerSettings, oldSettings: ControllerSettings | null) {
    this.settings = newSettings;
    assertDev(this.isInitialized());
    this.voice?.setEnabled(newSettings.levelVoices);
    // Enabling or disabling gap removal starts a fresh listening interval.
    if (oldSettings && !oldSettings.volumeThreshold !== !newSettings.volumeThreshold) this.resetDetection?.();
    if (oldSettings && Object.keys(newSettings).every(key => key === 'levelVoices'
      || newSettings[key as keyof ControllerSettings] === oldSettings[key as keyof ControllerSettings])) return;

    // https://html.spec.whatwg.org/multipage/media.html#loading-the-media-resource:dom-media-defaultplaybackrate
    // The most common case where `load` is called is when the current source is replaced with an ad (or
    // the opposite, when the ad ends).
    // It's also a good practice.
    // https://html.spec.whatwg.org/multipage/media.html#playing-the-media-resource:dom-media-defaultplaybackrate-2
    setDefaultPlaybackRateAndRememberIt(
      this.element,
      getActualPlaybackRateForSpeed(
        this.settings.soundedSpeed,
        this.settings.volumeThreshold
      )
    );

    if (!oldSettings) {
      this._lastActualPlaybackRateChange = {
        // Dummy values, will be ovewritten immediately in `_setSpeedAndLog`.
        name: SpeedName.SOUNDED,
        time: 0,
        value: 1,
      }
      this._setSpeedAndLog(SpeedName.SOUNDED);
    } else {
      this._setSpeedAndLog(this._lastActualPlaybackRateChange.name);
    }

    this._silenceDetectorNode.configure(this.detectionSettings());
    if (this.isStretcherEnabled()) {
      this._lookahead.delayTime.value = getOptimalLookaheadDelay(
        this.settings.marginBefore,
        this.settings.soundedSpeed,
        this.settings.silenceSpeed
      );
      this._stretcherAndPitch.onSettingsUpdate();
    }
  }

  /**
   * May return a new unitialized instance of its class, if particular settings are changed. The old one gets destroyed
   * and must not be used. The new instance will get initialized automatically and may not start initializing
   * immediately (waiting for the old one to get destroyed).
   * Can be called before the instance has been initialized.
   */
  updateSettingsAndMaybeCreateNewInstance(newSettings: ControllerSettings): Controller {
    // TODO how about not updating settings that heven't been changed
    const oldSettings = this.settings;

    const needReinit = isStretcherEnabled(newSettings)
      ? !isStretcherEnabled(oldSettings)
      : isStretcherEnabled(oldSettings);
    if (needReinit) {
      const newInstance = new Controller(this.element, newSettings, () => {});
      this.destroy().then(() => newInstance.init());
      return newInstance;
    } else {
      if (this.initialized) {
        this._setStateAccordingToNewSettings(newSettings, oldSettings);
      } else {
        this._pendingSettingsUpdates = newSettings;
      }
      return this;
    }
  }

  private detectionSettings() {
    const { advancedMode, volumeThreshold } = this.settings;
    return {
      suspended: this.element.muted || this.element.volume === 0 || !volumeThreshold,
      adaptive: !advancedMode,
      durationThreshold: this._getSilenceDetectorNodeDurationThreshold(),
      volumeThreshold,
      inputGain: advancedMode ? 1 : this.element.volume,
    };
  }

  private _getSilenceDetectorNodeDurationThreshold() {
    const marginBeforeAddition = this.settings.marginBefore;
    assertDev(this.isStretcherEnabled() ? marginBeforeAddition > 0 : marginBeforeAddition === 0,
      'Currently the stretcher should only be enabled when marginBefore > 0 and vice versa?');
    return getRealtimeMargin(this.settings.marginAfter + marginBeforeAddition, this.settings.soundedSpeed);
  }

  /**
   * @returns elementSpeedSwitchedAt
   */
  private _setSpeedAndLog(speedName: SpeedName): AudioContextTime {
    const speedVal = getActualPlaybackRateForSpeed(
      speedName === SpeedName.SOUNDED
        ? this.settings.soundedSpeed
        : this.settings.silenceSpeed,
      this.settings.volumeThreshold
    );
    setPlaybackRateAndRememberIt(this.element, speedVal);
    const elementSpeedSwitchedAt = this.audioContext!.currentTime;

    if (IS_DEV_MODE) {
      if (speedName === SpeedName.SOUNDED) {
        assertDev(
          this.element.playbackRate === this.element.defaultPlaybackRate,
          `Switched to soundedSpeed, but \`soundedSpeed !== defaultPlaybackRate\`:`
          + ` ${this.element.playbackRate} !== ${this.element.defaultPlaybackRate}`
          + 'Perhaps `defaultPlaybackRate` was updated outside of this extension'
          + ', or you forgot to update it yourself. It\'s not a major problem, just a heads-up'
        );
      }
    }

    const obj = this._lastActualPlaybackRateChange;
    assertDev(obj);
    // Avoiding creating new objects for performance.
    obj.time = elementSpeedSwitchedAt;
    obj.value = speedVal;
    obj.name = speedName;
    return elementSpeedSwitchedAt;
  }

  get telemetry(): TelemetryRecord {
    assertDev(this.isInitialized());

    // Only poll while the popup requests telemetry. A suspended context can
    // have at most one outstanding meter request.
    if (!this.levelPending && this.audioContext.state === 'running') {
      this.levelPending = true;
      if (!this.detectorEngine) this._silenceDetectorNode.port.postMessage('engine');
      this._silenceDetectorNode.port.postMessage('level');
    }
    const inputVolume = this.audioContext.state === 'running' ? this.inputVolume : 0;

    const lookaheadDelay = this._lookahead?.delayTime.value ?? 0;
    const stretcherDelay = this._stretcherAndPitch?.stretcherDelay ?? 0;

    /**
     * Because of lookahead and stretcher delays, stretches are delayed (duh). This function maps stretch time to where
     * it would be on the input timeline.
     */
    const stretchToInputTime = (stretch: StretchInfo): StretchInfo => ({
      ...stretch,
      startTime: stretch.startTime - getDelayFromInputToStretcherOutput(lookaheadDelay, stretch.startValue),
      endTime: stretch.endTime - getDelayFromInputToStretcherOutput(lookaheadDelay, stretch.endValue),
    });

    return {
      unixTime: Date.now() / 1000,
      // I heard accessing DOM is not very efficient, so maybe we could instead utilize `addPlaybackStopListener` and
      // 'ratechange' and infer `element.currentTime` from that?
      intrinsicTime: this.element.currentTime,
      elementPlaybackActive: isPlaybackActive(this.element),
      contextTime: this.audioContext.currentTime,
      inputVolume,
      detectorEngine: this.detectorEngine,
      voiceStatus: this.voice?.status,
      lastActualPlaybackRateChange: this._lastActualPlaybackRateChange,
      elementVolume: this.element.volume,
      totalOutputDelay: getTotalOutputDelay(
        lookaheadDelay,
        stretcherDelay,
        this._stretcherAndPitch?.pitchCorrectorDelay ?? 0,
      ),
      delayFromInputToStretcherOutput: getDelayFromInputToStretcherOutput(lookaheadDelay, stretcherDelay),
      stretcherDelay,
      // TODO also log `interruptLastScheduledStretch` calls.
      // lastScheduledStretch: this._stretcherAndPitch.lastScheduledStretch,
      lastScheduledStretchInputTime:
        this._stretcherAndPitch?.lastScheduledStretch
        && stretchToInputTime(this._stretcherAndPitch.lastScheduledStretch),
    };
  }
}
