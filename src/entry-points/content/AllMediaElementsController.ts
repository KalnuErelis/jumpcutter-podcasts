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

import SleepTimer from './SleepTimer';
import { changePodcast, forChannel } from '@/settings/podcastPreferences';
import { followChannel, rewindAfterBreak, type Channel } from './podcastSession';
import { browserOrChrome } from '@/webextensions-api-browser-or-chrome';
import {
  Settings, getSettings, setSettings, addOnStorageChangedListener, MyStorageChanges, ControllerKind,
  settingsChanges2NewValues,
} from '@/settings';
import { assertNever, assertDev } from '@/helpers';
import { isSourceCrossOrigin, requestIdleCallbackPolyfill } from '@/entry-points/content/helpers';
import requestIdlePromise from './helpers/requestIdlePromise';
import type ElementPlaybackControllerStretching from
  './ElementPlaybackControllerStretching/ElementPlaybackControllerStretching';
import type ElementPlaybackControllerCloning from './ElementPlaybackControllerCloning/ElementPlaybackControllerCloning';
import type ElementPlaybackControllerAlwaysSounded from './ElementPlaybackControllerAlwaysSounded';
import type TimeSavedTracker from './TimeSavedTracker';
import extensionSettings2ControllerSettings from './helpers/extensionSettings2ControllerSettings';
import broadcastStatus from './broadcastStatus';
import once from 'lodash/once';
import {
  mediaElementSourcesMap
} from '@/entry-points/content/getOrCreateMediaElementSourceAndUpdateMap';
import {
  lastPlaybackRateSetByThisExtensionMap, lastDefaultPlaybackRateSetByThisExtensionMap,
  setPlaybackRateAndRememberIt
} from './playbackRateChangeTracking';
import type executeNonSettingsActionsT from './nonSettingsUserActions';

type SomeController =
  ElementPlaybackControllerStretching
  | ElementPlaybackControllerCloning
  | ElementPlaybackControllerAlwaysSounded;

function controllerKind(controller: SomeController): ControllerKind {
  return (controller.constructor as ControllerType<ControllerKind>).controllerType;
}

export type TelemetryMessage =
  SomeController['telemetry']
  & {
    sessionTimeSaved: TimeSavedTracker['timeSavedData'],
    lifetimeTimeSaved: TimeSavedTracker['timeSavedData'],
    controllerType: ControllerKind,
    elementLikelyCorsRestricted: boolean,
    elementCurrentSrc?: string,
    createMediaElementSourceCalledForElement: boolean,
    /**
     * Remember that this could be `Infinity` for live streams,
     * and if `.duration` is otherwise unknown.
     */
    elementRemainingIntrinsicDuration: number,
    channel?: Channel,
    paused: boolean,
    sleepEnd?: number,
    canSeek: boolean,
  };

let allMediaElementsControllerActive = false;

type ControllerType<T extends ControllerKind> =
  T extends ControllerKind.STRETCHING ? typeof ElementPlaybackControllerStretching
  : T extends ControllerKind.CLONING ? typeof ElementPlaybackControllerCloning
  : T extends ControllerKind.ALWAYS_SOUNDED ? typeof ElementPlaybackControllerAlwaysSounded
  : never;

const controllerTypeDependsOnSettings = [
  'experimentalControllerType',
  'dontAttachToCrossOriginMedia',
] as const;
function getAppropriateControllerType(
  settings: Pick<Settings, typeof controllerTypeDependsOnSettings[number]>,
  elementSourceIsCrossOrigin: boolean,
): ControllerKind {
  // Analyzing audio data of a CORS-restricted media element is impossible because its
  // `MediaElementAudioSourceNode` outputs silence (see
  // https://webaudio.github.io/web-audio-api/#MediaElementAudioSourceOptions-security,
  // https://github.com/WofWca/jumpcutter/issues/47,
  // https://html.spec.whatwg.org/multipage/media.html#security-and-privacy-considerations),
  // so it's not that we only are unable to analyze it - the user also becomes unable to hear its sound.
  // The following is to avoid that.
  //
  // Actually, the fact that a source is cross-origin doesn't guarantee that `MediaElementAudioSourceNode`
  // will output silence. For example, if the media data is served with `Access-Control-Allow-Origin`
  // header set to `document.location.origin`. But currently it's not easy to detect that. See
  // https://github.com/WebAudio/web-audio-api/issues/2453.
  // It's better to not attach to an element than to risk muting it as it's more confusing to the user.
  return elementSourceIsCrossOrigin && settings.dontAttachToCrossOriginMedia
    ? ControllerKind.ALWAYS_SOUNDED
    : settings.experimentalControllerType
}

async function importAndCreateController<T extends ControllerKind>(
  kind: T,
  // Not just `constructorArgs` because e.g. settings can change while `import()` is ongoing.
  getConstructorArgs: () => ConstructorParameters<ControllerType<T>>
) {
  let Controller;
  switch (kind) {
    case ControllerKind.STRETCHING: {
      Controller = (await import(
        /* webpackExports: ['default'] */
        './ElementPlaybackControllerStretching/ElementPlaybackControllerStretching'
      )).default;
      break;
    }
    case ControllerKind.CLONING: {
      Controller = (await import(
        /* webpackExports: ['default'] */
        './ElementPlaybackControllerCloning/ElementPlaybackControllerCloning'
      )).default;
      break;
    }
    case ControllerKind.ALWAYS_SOUNDED: {
      Controller = (await import(
        /* webpackExports: ['default'] */
        './ElementPlaybackControllerAlwaysSounded'
      )).default;
      break;
    }
    default: assertNever(kind);
  }
  type Hack = ConstructorParameters<typeof ElementPlaybackControllerCloning>;
  const controller = new Controller(...(getConstructorArgs() as Hack));
  return controller;
}

function isElementIneligibleBecauseMuted(el: HTMLMediaElement, settings: Pick<Settings, 'omitMutedElements'>) {
  return settings.omitMutedElements && (el.muted || el.volume === 0);
}

// type BasicSettings = Pick<Settings, 'omitMutedElements'>;
export default class AllMediaElementsController {
  activeMediaElement: HTMLMediaElement | undefined;
  activeMediaElementSourceIsCrossOrigin: boolean | undefined;
  private destroyed = false;
  private mayHaveOtherPlayers = false;
  private readonly disconnectPorts = new Set<() => void>();
  elementLastActivatedAt: number | undefined;
  controller: SomeController | undefined;

  // TODO refactor: rename this var? Since there are now 2 time saved trackers.
  // And other such variables.
  timeSavedTracker: TimeSavedTracker | undefined;
  private onSilenceSkippingSeek?: TimeSavedTracker['onSilenceSkippingSeek'];
  private getLifetimeTimeSaved?: () => TimeSavedTracker['timeSavedData']

  private settings?: Settings;
  private defaults?: Settings;
  private channel?: Channel;
  private refreshChannel?: () => void;
  private readonly sleep = new SleepTimer(() => this.activeMediaElement);
  private readonly timeListeners = new Set<(changes: MyStorageChanges) => void>();
  private onTimeSettings = (listener: (changes: MyStorageChanges) => void) => {
    this.timeListeners.add(listener);
    return () => { this.timeListeners.delete(listener); };
  };
  // This is so we don't have to load all the settings keys just for basic functionality.
  // This is pretty stupid. Maybe it could be soumehow refactored to look less stupid.
  private basicSettingsP: Promise<Pick<Settings, 'omitMutedElements'>>;
  private basicSettings: Awaited<typeof this.basicSettingsP> | undefined;
  private _resolveDestroyedPromise!: () => void;
  // Whatever is added to `_destroyedPromise.then` doesn't need to be added to `_onDetachFromActiveElement`,
  // it will be called in `destroy`.
  private _destroyedPromise = new Promise<void>(r => this._resolveDestroyedPromise = r);
  private _onDetachFromActiveElement?: () => void;

  constructor() {
    if (IS_DEV_MODE) {
      if (allMediaElementsControllerActive) {
        console.error("AllMediaElementsController is supposed to be a singletone, but it another was created while "
          + "one has not been destroyed");
      }
      allMediaElementsControllerActive = true;
    }

    this.basicSettingsP = getSettings('omitMutedElements').then(s => this.basicSettings = s);

    // Keep in mind that this listener is also responsible for the desturction of this instance in case
    // `enabled` gets changed to `false`.
    const reactToStorageChanges = (changes: MyStorageChanges) => {
      this.reactToSettingsNewValues(settingsChanges2NewValues(changes));
    }
    const removeListener = addOnStorageChangedListener(reactToStorageChanges);
    this._destroyedPromise.then(removeListener);
  }
  private destroy() {
    this.destroyed = true;
    this.sleep.cancel();
    for (const disconnect of this.disconnectPorts) disconnect();
    this.detachFromActiveElement();
    this._resolveDestroyedPromise();

    if (IS_DEV_MODE) {
      allMediaElementsControllerActive = false;
    }
  }
  private detachFromActiveElement() {
    // TODO It is possible to call this function before `this.controller` has been assigned.
    //
    // Also keep in mind that it's possible to never attached to any elements at all, even if `onNewMediaElements()`
    // has been called (see that function).
    void this.controller?.destroy();
    this.timeSavedTracker = undefined;
    this.controller = undefined;
    this._onDetachFromActiveElement?.();
    this._onDetachFromActiveElement = undefined;
  }

  public broadcastStatus(): void {
    broadcastStatus({ elementLastActivatedAt: this.elementLastActivatedAt });
  }

  private async _loadSettings() {
    this.defaults = await getSettings();
    this.settings = { ...this.defaults };
  }
  private ensureLoadSettings = once(this._loadSettings);
  private changeByUser(values: Partial<Settings>) {
    const { soundedSpeed, ...other } = values;
    const changes = soundedSpeed === undefined || !this.defaults ? values
      : { ...other, ...changePodcast(this.defaults, this.channel?.key, { soundedSpeed }) };
    this.reactToSettingsNewValues(changes);
    void setSettings(changes);
  }

  private reactToSettingsNewValues(newValues: Partial<Settings>, channelChanged = false) {
    if (newValues.enabled === false) {
      this.destroy();
      return;
    }

    if (!channelChanged && Object.keys(newValues).length === 0) return;

    if (this.basicSettings && newValues.omitMutedElements !== undefined) {
      this.basicSettings.omitMutedElements = newValues.omitMutedElements;
    }

    if (!this.settings) {
      // The fact that the settings haven't yet been loaded means that nothing is initialized yet because
      // it couldn't have been initialized because nobody knows how to initialize it.
      // Might want to refactor this in the future.
      return;
    }
    const before = extensionSettings2ControllerSettings(this.settings);
    const defaults = this.defaults!;
    Object.assign(defaults, newValues);
    Object.assign(this.settings, forChannel(defaults, this.channel?.key));
    const timeChanges: MyStorageChanges = {};
    if (before.soundedSpeed !== this.settings.soundedSpeed) {
      timeChanges.soundedSpeed = { newValue: this.settings.soundedSpeed };
    }
    for (const key of ['timeSavedAveragingMethod', 'timeSavedAveragingWindowLength',
      'timeSavedExponentialAveragingLatestDataWeight'] as const) {
      if (key in newValues) Object.assign(timeChanges, { [key]: { newValue: this.settings[key] } });
    }
    if (Object.keys(timeChanges).length) for (const notify of this.timeListeners) notify(timeChanges);
    // A settings update can arrive while a different player is loading.
    const current = this.controller;
    if (!current) return;
    if (controllerTypeDependsOnSettings.some(key => key in newValues)) {
      const expected = getAppropriateControllerType(this.settings, !!this.activeMediaElementSourceIsCrossOrigin);
      if (expected !== controllerKind(current)) {
        this.detachFromActiveElement();
        void this.ensureAttachToElement(current.element);
        return;
      }
    }
    const after = extensionSettings2ControllerSettings(this.settings);
    const changed = (Object.keys(after) as (keyof typeof after)[]).some(key => before[key] !== after[key]);
    if (changed) this.controller = current.updateSettingsAndMaybeCreateNewInstance(after);
  }

  private onConnect = (port: browser.runtime.Port | chrome.runtime.Port) => {
    let executeNonSettingsActions: undefined | typeof executeNonSettingsActionsT

    let listener: (msg: unknown) => void;
    switch (port.name) {
      case 'telemetry': {
        this.refreshChannel?.();
        let shouldRespondToNextRequest = true;
        const allowNextRequest = () => shouldRespondToNextRequest = true;
        listener = (msg: unknown) => {
          if (IS_DEV_MODE) {
            if (msg !== 'getTelemetry') {
              throw new Error('Unsupported message type')
            }
          }

          if (!shouldRespondToNextRequest) return;
          shouldRespondToNextRequest = false;
          // Bound pending work to one callback even while the player is busy.
          requestIdleCallbackPolyfill(allowNextRequest, { timeout: 200 });

          if (
            !this.controller?.initialized
            || !this.timeSavedTracker
            || !this.getLifetimeTimeSaved
          ) {
            return;
          }
          assertDev(typeof this.activeMediaElementSourceIsCrossOrigin === 'boolean');
          assertDev(this.activeMediaElement);
          const elementLikelyCorsRestricted = this.activeMediaElementSourceIsCrossOrigin;
          const telemetryMessage: TelemetryMessage = {
            ...this.controller.telemetry,
            channel: this.channel,
            sleepEnd: this.sleep.end,
            paused: this.activeMediaElement.paused,
            canSeek: Number.isFinite(this.activeMediaElement.duration) && !!this.activeMediaElement.seekable.length,
            sessionTimeSaved: this.timeSavedTracker.timeSavedData,
            lifetimeTimeSaved: this.getLifetimeTimeSaved(),
            controllerType: controllerKind(this.controller),
            elementLikelyCorsRestricted,
            // `undefined` for performance.
            elementCurrentSrc: elementLikelyCorsRestricted ? this.activeMediaElement.currentSrc : undefined,
            // TODO check if the map lookup is too slow to do it several times per second.
            createMediaElementSourceCalledForElement: !!mediaElementSourcesMap.get(this.activeMediaElement),
            elementRemainingIntrinsicDuration: this.activeMediaElement.duration - this.activeMediaElement.currentTime,
          };
          port.postMessage(telemetryMessage);
        };
        break;
      }
      case 'nonSettingsActions': {
        listener = async (msg: unknown) => {
          if (this.activeMediaElement == undefined) {
            return
          }
          if (msg && typeof msg === 'object' && 'sleepMinutes' in msg && typeof msg.sleepMinutes === 'number') {
            this.sleep.schedule(msg.sleepMinutes);
            return;
          }
          if (!Array.isArray(msg)) return;
          if (executeNonSettingsActions == undefined) {
            executeNonSettingsActions = (await import(
              /* webpackExports: ['default'] */
              './nonSettingsUserActions'
            )).default
          }
          executeNonSettingsActions(this.activeMediaElement, msg as Parameters<typeof executeNonSettingsActions>[1]);
        };
        break;
      }
      default: {
        // port.disconnect()
        if (IS_DEV_MODE) {
          if (port.name !== 'timeSavedBadgeText') {
            throw new Error(`Unrecognized port name "${port.name}"`);
          }
        }
        return;
      }
    }
    port.onMessage.addListener(listener);
    const disconnect = () => {
      port.onMessage.removeListener(listener);
      port.onDisconnect.removeListener(disconnect);
      this.disconnectPorts.delete(disconnect);
      port.disconnect();
    };
    this.disconnectPorts.add(disconnect);
    port.onDisconnect.addListener(disconnect);
  }
  private _addOnConnectListener() {
    browserOrChrome.runtime.onConnect.addListener(this.onConnect);
    this._destroyedPromise.then(() => browserOrChrome.runtime.onConnect.removeListener(this.onConnect));
  }
  private ensureAddOnConnectListener = once(this._addOnConnectListener);

  private async _initHotkeyListener() {
    assertDev(this.settings)
    const initHotkeyListener = (await import(
      /* webpackExports: ['default'] */
      './hotkeys'
    )).default;
    await initHotkeyListener({
      getSettings: () => this.settings!,
      setSettings: (newSettings) => {
        // TODO but this will cause `reactToSettingsNewValues` to get called twice – immediately and on storage change.
        // Nothing critical, but not great for performance.
        // How about we only update the`settings` object synchronously (so sequential changes can be made, as
        // `keydownEventToActions` depends on it), but do not take any action until the onChanged event fires?
        // Better yet, rewrite settings changes with messages API already so the script that made the change doesn't
        // have to react to its own settings changes because it doesn't receive its own settings update message.
        this.changeByUser(newSettings);
      },
      getActiveMediaElement: () => this.activeMediaElement,
      onStop: (callback) => this._destroyedPromise.then(callback),
    })
  }
  private ensureInitHotkeyListener = once(this._initHotkeyListener);

  private async ensureAttachToElement(el: HTMLMediaElement) {
    if (IS_DEV_MODE) {
      if (el.readyState < HTMLMediaElement.HAVE_METADATA) {
        // We shouldn't be doing that because this probably means that the element has no source or is still loading
        // so it doesn't make sense to assess whether it's CORS-restricted or whether we can use the cloning
        // algorithm.
        // TODO fix: I think this can happen when the video is muted initially and you unmute
        // it while it's still not loaded.
        console.warn('Attaching to an element with `el.readyState < HTMLMediaElement.HAVE_METADATA`');
      }
    }

    const calledAt = Date.now();
    if (this.activeMediaElement === el) {
      // Need to do this even if it's already the active element, for the case when there are multiple iframe-embedded
      // media elements on the page.
      this.elementLastActivatedAt = calledAt;
      return;
    }
    if (this.activeMediaElement) {
      if (!this.activeMediaElement.paused) this.mayHaveOtherPlayers = true;
      this.detachFromActiveElement();
    }
    this.activeMediaElement = el;

    assertDev(this._onDetachFromActiveElement === undefined, 'I think `_onDetachFromActiveElement` '
      + `should be \`undefined\` here. Instead it is ${this._onDetachFromActiveElement}`);
    const onDetachCallbacks: Array<() => void> = []
    let onDetach = (callback: () => void) => {
      onDetachCallbacks.push(callback)
    }
    this._onDetachFromActiveElement = () => {
      onDetachCallbacks.forEach(cb => cb());
      this._onDetachFromActiveElement = undefined

      // We have been ordered to detach from the element.
      // From now on just invoke the cleanup callbacks immediately.
      onDetach = (callback) => callback()
    }

    // Currently this is technically not required since `this.activeMediaElement` is immediately reassigned
    // in the line above after the `detachFromActiveElement` call.
    onDetach(() => this.activeMediaElement = undefined);

    const attachment = this._onDetachFromActiveElement;
    const current = () => !this.destroyed && this._onDetachFromActiveElement === attachment;
    await this.ensureLoadSettings();
    if (!current()) return;
    assertDev(this.settings)

    const settings = this.settings;
    const channelWatch = followChannel(el, channel => {
      if (!current()) return;
      const changed = channel?.key !== this.channel?.key;
      this.channel = channel;
      if (changed) this.reactToSettingsNewValues({}, true);
    });
    this.refreshChannel = channelWatch.refresh;
    onDetach(() => {
      channelWatch.stop();
      this.refreshChannel = undefined;
    });
    onDetach(rewindAfterBreak(el, () => !settings.advancedMode && settings.rewindOnResume));
    const restoreOtherPlayer = () => {
      if (!this.mayHaveOtherPlayers || !current()) return;
      if (!el.paused && !isElementIneligibleBecauseMuted(el, settings)) return;
      // Only look for a fallback when a player displaced another playing video.
      // Keep no strong references to discarded previews.
      const selector = settings.applyTo === 'videoOnly' ? 'video'
        : settings.applyTo === 'audioOnly' ? 'audio' : 'video,audio';
      const other = Array.from(document.querySelectorAll<HTMLMediaElement>(selector))
        .find(candidate => candidate !== el && !candidate.paused
          && !isElementIneligibleBecauseMuted(candidate, settings)
          && candidate.readyState >= HTMLMediaElement.HAVE_METADATA);
      if (other) void this.ensureAttachToElement(other);
      else this.mayHaveOtherPlayers = false;
    };
    el.addEventListener('pause', restoreOtherPlayer);
    el.addEventListener('volumechange', restoreOtherPlayer);
    onDetach(() => {
      el.removeEventListener('pause', restoreOtherPlayer);
      el.removeEventListener('volumechange', restoreOtherPlayer);
    });
    const elCrossOrigin = this.activeMediaElementSourceIsCrossOrigin = isSourceCrossOrigin(el);
    const onMaybeSourceChange = () => {
      this.activeMediaElementSourceIsCrossOrigin = isSourceCrossOrigin(el);
      // TODO perhaps we also need to re-run the controller selection code (which is inside
      // `reactToSettingsNewValues` right now)? But what if `createMediaElementSource` has already been
      // called? There isn't really a point in switching to the `ALWAYS_SOUNDED` controller in that case,
      // is there?
    };
    // I believe 'loadstart' might get emited even if the source didn't change (e.g. `el.load()`
    // has been called manually), but you pretty much can't change source and begin its playback
    // without firing the 'loadstart' event.
    // So this is reliable.
    el.addEventListener('loadstart', onMaybeSourceChange, { passive: true });
    onDetach(() => el.removeEventListener('loadstart', onMaybeSourceChange));

    const controllerP = importAndCreateController(
      getAppropriateControllerType(this.settings, elCrossOrigin),
      () => [
        el,
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        extensionSettings2ControllerSettings(this.settings!),
        (...args) => this.onSilenceSkippingSeek?.(...args),
      ]
    ).then(async controller => {
      if (!current()) return false;
      this.controller = controller;
      await controller.init();
      return current();
    }).catch(error => {
      if (current()) {
        this.detachFromActiveElement();
        console.warn('Jump Cutter could not attach to this player. Keeping native playback.', error);
      }
      return false;
    });

    let hotkeyListenerP;
    if (this.settings.enableHotkeys) {
      hotkeyListenerP = this.ensureInitHotkeyListener();
    }

    let onSilenceSkippingSeek1: typeof this.onSilenceSkippingSeek
    let onSilenceSkippingSeek2: typeof this.onSilenceSkippingSeek
    this.onSilenceSkippingSeek = (...args) => {
      onSilenceSkippingSeek1?.(...args)
      onSilenceSkippingSeek2?.(...args)
    }
    onDetach(() => this.onSilenceSkippingSeek = undefined);

    const TimeSavedTrackerPromise = import(
      /* webpackExports: ['default'] */
      './TimeSavedTracker'
    );
    // TODO an option to disable it.
    const timeSavedTrackerPromise = (async () => {
      const TimeSavedTracker = (await TimeSavedTrackerPromise).default
      if (!await controllerP || !current()) return;
      const timeSavedTracker = this.timeSavedTracker = new TimeSavedTracker(
        el,
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        this.settings!,
        this.onTimeSettings,
      );
      onDetach(() => timeSavedTracker.destroy());

      onSilenceSkippingSeek1 =
        timeSavedTracker.onSilenceSkippingSeek.bind(timeSavedTracker);

      return timeSavedTracker
    })();

    // TODO an option to disable it.
    const trackLifetimeTimeSaved = true
    if (trackLifetimeTimeSaved) {
      const importP = import(
        /* webpackExports: ['default'] */
        './lifetimeTimeSaved'
      );
      (async () => {
        const startTrackingLifetimeTimeSaved = (await importP).default
        const TimeSavedTracker = (await TimeSavedTrackerPromise).default
        if (!await controllerP || !current()) return;

        const {
          getLifetimeTimeSaved,
          onSilenceSkippingSeek
        } = startTrackingLifetimeTimeSaved(
          el,
          this.settings!,
          (newSettingsValues) => {
            setSettings(newSettingsValues);

            // We could have called `this.reactToSettingsNewValues` instead,
            // but let's not do that for performance,
            // because it's not interested in the changes
            // to these "time saved" values.
            Object.assign(this.settings!, newSettingsValues);
            Object.assign(this.defaults!, newSettingsValues);
          },
          TimeSavedTracker,
          onDetach,
          this.onTimeSettings,
        )
        onSilenceSkippingSeek2 = onSilenceSkippingSeek

        this.getLifetimeTimeSaved = getLifetimeTimeSaved
        onDetach(() => {
          if (this.getLifetimeTimeSaved !== getLifetimeTimeSaved) {
            // Note that this is not the only place that would be affected
            // by such a race condition.
            IS_DEV_MODE &&
              console.warn(
                "Race condition: this.getLifetimeTimeSaved !== getLifetimeTimeSaved",
                this.getLifetimeTimeSaved,
                getLifetimeTimeSaved,
                "maybe we tried to attach to an element before detaching from the previous one"
              );

            return;
          }
          this.getLifetimeTimeSaved = undefined;
        });
      })();
    }

    {
      // TODO perf: dynamically import this.
      // Listen to playback rate changes and maybe update `settings.soundedSpeed` or prevent the
      // change, depending on settings.
      // I think that this should only apply to elements whose playbackRate this extension is controlling.
      // Which it is now.

      // Keep in mind that several events may be fired in the same event cycle. And, for example,
      // if you do `el.playbackRate = 2; el.playbackRate = 3;`, two events will fire, but `el.playbackRate`
      // will be `3`.
      // Also keep in mind that changing `defaultPlaybackRate` also fires the 'ratechange' event.

      // Also keep in mind that when media element load algorithm is executed, it does
      // `el.playbackRate = el.defaultPlaybackRate`.
      // https://html.spec.whatwg.org/multipage/media.html#media-element-load-algorithm

      // Video Speed Controller extension does this too, but that code is not really of use to us
      // because we also switch to silenceSpeed, in which case we must not update soundedSpeed.
      // https://github.com/igrigorik/videospeed/blob/caacb45d614db312cf565e5f92e09a14e52ccf62/inject.js#L467-L493

      // Ensure that the values for this element exist in the map. Currently they should already be
      // there, but let's super-ensure it.
      // Semantically it says "we approve the current values".
      lastPlaybackRateSetByThisExtensionMap.set(el, el.playbackRate);
      lastDefaultPlaybackRateSetByThisExtensionMap.set(el, el.defaultPlaybackRate);

      // A quick and dirty fix for Twitch (https://github.com/WofWca/jumpcutter/issues/25).
      // TODO improvement: https://github.com/WofWca/jumpcutter/issues/101.
      // So people don't have to go to settings.
      const forcePrevent = (
        // Check if the setting has the default value (so the user didn't change it, otherwise
        // they probably want different behavior).
        [undefined, 'updateSoundedSpeed'].includes(
          this.settings!.onPlaybackRateChangeFromOtherScripts
        )
        // So people have a way of tirning this off.
        // @ts-expect-error 2339
        && !this.settings.dontForcePreventPlaybackRateChangesOnTwitch
        && ['www.twitch.tv', 'twitch.tv'].includes(document.location.host)
        // 2050-01-01. In case I get hit by a bus.
        && Date.now() < 2524608000000
      );

      const ratechangeListener = (event: Event) => {
        const el_ = event.target as HTMLMediaElement;

        if (IS_DEV_MODE) {
          if (lastPlaybackRateSetByThisExtensionMap.get(el_) === undefined) {
            console.warn('Expected playbackRate to have been set by us at least once');
          }
          if (lastDefaultPlaybackRateSetByThisExtensionMap.get(el_) === undefined) {
            console.warn('Expected defaultPlaybackRate to have been set by us at least once');
          }
        }

        switch (
          !forcePrevent
            ? this.settings!.onPlaybackRateChangeFromOtherScripts
            : 'prevent'
        ) {
          case 'updateSoundedSpeed': {
            const lastPlaybackRateSetByUs = lastPlaybackRateSetByThisExtensionMap.get(el_);
            if (
              el_.playbackRate !== lastPlaybackRateSetByUs
              && lastPlaybackRateSetByUs !== undefined
            ) {
              // TODO improvement: hey, how about we watch `defaultPlaybackRate` instead of `playbackRate`?
              // While it may make more, sense, unfortunately it's rare that websites ever use `defaultPlaybackRate`.
              // Even YouTube doesn't update it. Make it an option at least? And should we maybe reach out to
              // these services / other extensions' developers to encourage them to update `defaultPlaybackRate`?

              // TODO improvement: how about we check if it's currently silence, therefore we should
              // be more careful with updating soundedSpeed, because some websites/extensions could
              // just be doing `el.playbackRate += increment`;

              const settingsNewValues = { soundedSpeed: el_.playbackRate };
              this.changeByUser(settingsNewValues);
              if (IS_DEV_MODE) {
                console.warn('Updating soundedSpeed because apparently playbackRate was changed by'
                  + ' something other that this extension.');
              }
            }
            break;
          }
          case 'prevent': {
            // Consider doing this for `defaultPlaybackRate` as well.
            const lastPlaybackRateSetByUs = lastPlaybackRateSetByThisExtensionMap.get(el_);
            if (
              el_.playbackRate !== lastPlaybackRateSetByUs
              // Just in case.
              && lastPlaybackRateSetByUs !== undefined
            ) {
              setPlaybackRateAndRememberIt(el_, lastPlaybackRateSetByUs);
              // The website may be listening to 'ratechange' events and update `playbackRate`
              // inside the listener. Let's make it so that it doesn't receive the event.
              // This happens on Twitch (https://github.com/WofWca/jumpcutter/issues/25).
              event.stopImmediatePropagation();
            }
            break;
          }
        }
      };
      const listenerOptions = {
        // Need `capture` so that this listener gets executed before all the other ones that other scripts
        // might have added (unless they as well do `capture: true`), so it can
        // `event.stopImmediatePropagation()`. Yes, it's only needed when
        // `onPlaybackRateChangeFromOtherScripts === 'prevent'`.
        capture: true,
        passive: true,
      }
      // TODO perf: we could be not attaching the listener at all if
      // `onPlaybackRateChangeFromOtherScripts === 'doNothing'`, and then attach it when
      // this gets changed.
      el.addEventListener('ratechange', ratechangeListener, listenerOptions);
      onDetach(
        () => el.removeEventListener('ratechange', ratechangeListener, listenerOptions)
      );
    }

    // TODO feat: don't require page reload for this settings change
    // to take effect.
    if (this.settings.badgeWhatSettingToDisplayByDefault === 'timeSaved') {
      void (async () => {
        const startSendingTimeSavedMessagesForBadge = (await import(
          /* webpackExports: ['startSendingTimeSavedMessagesForBadge'] */
          './badgeTimeSaved'
        )).startSendingTimeSavedMessagesForBadge;
        const tracker = await timeSavedTrackerPromise;
        if (!tracker) return;
        await requestIdlePromise({ timeout: 20_000 });
        if (!current()) return;

        await startSendingTimeSavedMessagesForBadge(
          el,
          this.settings!,
          addOnStorageChangedListener,
          Promise.resolve(tracker),
          onDetach
        );
      })();
    }

    if (!await controllerP) return;
    hotkeyListenerP && await hotkeyListenerP;
    await timeSavedTrackerPromise;

    if (!current()) return;
    this.ensureAddOnConnectListener();
    // Not doing this at the beginning of the function, beside `this.activeMediaElement = el;` because the popup
    // considers that `elementLastActivatedAt !== undefined` means that it's free to connect, but
    // `ensureAddOnConnectListener` can still have not been called. TODO refactor?
    this.elementLastActivatedAt = calledAt;
    this.broadcastStatus();
  }

  public async onNewMediaElements(...elements: HTMLMediaElement[]): Promise<void> {
    const settings = await this.basicSettingsP;
    if (this.destroyed) return;
    const eligible = elements.filter(el => el.isConnected
      && !isElementIneligibleBecauseMuted(el, settings)
      && el.readyState >= HTMLMediaElement.HAVE_METADATA);
    const active = eligible.find(el => !el.paused);
    if (active) {
      await this.ensureAttachToElement(active);
    } else if (!this.activeMediaElement) {
      const resumed = eligible.find(el => el.currentTime > 0 && el.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA);
      if (resumed) await this.ensureAttachToElement(resumed);
    }
  }
}
