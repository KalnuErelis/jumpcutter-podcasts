<!--
Copyright (C) 2020, 2021, 2022  WofWca <wofwca@protonmail.com>

This file is part of Jump Cutter Browser Extension.

Jump Cutter Browser Extension is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

Jump Cutter Browser Extension is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with Jump Cutter Browser Extension.  If not, see <https://www.gnu.org/licenses/>.
-->

<script lang="ts">
  import { browserOrChrome } from '@/webextensions-api-browser-or-chrome';
  import PodcastPanel from './PodcastPanel.svelte';
  import { changePodcast, currentPreset } from '@/settings/podcastPreferences';
  import { onDestroy } from 'svelte';
  import {
    addOnStorageChangedListener, getSettings, setSettings, Settings, settingsChanges2NewValues,
  } from '@/settings';
  import type { TelemetryMessage } from '@/entry-points/content/AllMediaElementsController';
  import {
    HotkeyAction_TOGGLE_PAUSE,
    HotkeyAction_REWIND,
    HotkeyAction_ADVANCE,
    HotkeyBinding,
    NonSettingsAction
  } from '@/hotkeys';
  import type createKeydownListener from './hotkeys';
  import throttle from 'lodash/throttle';

  let settings: Settings;
  const settingsPromise = getSettings();
  settingsPromise.then(s => {
    settings = s;
  });

  function assignNewSettings(newValues: Partial<Settings>) {
    settings = Object.assign(settings, newValues);
  }

  async function getTab() {
    // TODO but what about Kiwi browser? It always opens popup on a separate page. And in general, it's not always
    // guaranteed that there will be a tab, is it?
    const tabs = await browserOrChrome.tabs.query({ active: true, currentWindow: true, });
    return tabs[0];
  }
  const tabPromise = getTab();
  const tabLoadedPromise = (async () => {
    let tab = await tabPromise;
    if (tab.status !== 'complete') { // TODO it says `status` is optional? When is it missing?
      tab = await new Promise(r => {
        let pollTimeout: ReturnType<typeof setTimeout>;
        function finishIfComplete(tab: browser.tabs.Tab | chrome.tabs.Tab) {
          if (tab.status === 'complete') {
            r(tab);
            browserOrChrome.tabs.onUpdated.removeListener(onUpdatedListener);
            clearTimeout(pollTimeout);
            return true;
          }
        }
        const onUpdatedListener = (
          tabId: number,
          _: unknown,
          updatedTab: browser.tabs.Tab | chrome.tabs.Tab
        ) => {
          if (tabId !== tab.id) return;
          finishIfComplete(updatedTab);
        }
        browserOrChrome.tabs.onUpdated.addListener(onUpdatedListener);

        // Sometimes if you open the popup during page load, it would never resolve. I tried attaching the listener
        // before calling `browser.tabs.query`, but it didn't help either. This is a workaround. TODO.
        async function queryTabStatusAndScheduleAnotherIfNotFinished() {
          const tab = await getTab();
          const finished = finishIfComplete(tab);
          if (!finished) {
            pollTimeout = setTimeout(queryTabStatusAndScheduleAnotherIfNotFinished, 2000);
          }
        }
        pollTimeout = setTimeout(queryTabStatusAndScheduleAnotherIfNotFinished, 2000);
      });
    }
    return tab;
  })();

  let nonSettingsActionsPort: Omit<ReturnType<typeof browserOrChrome.tabs.connect>, 'postMessage'> & {
    postMessage: (actions: Array<HotkeyBinding<NonSettingsAction>> | { sleepMinutes: number }) => void;
  } | undefined;

  let latestTelemetryRecord: TelemetryMessage | undefined;
  let disconnect: undefined | (() => void);
  onDestroy(() => disconnect?.());
  $: if (settings?.enabled === false) disconnect?.();
  let considerConnectionFailed = false;
  let keydownListener: ReturnType<typeof createKeydownListener> | undefined;
  (async () => {
    const tab = await tabPromise;
    let elementLastActivatedAt: number | undefined;

    const onMessageListener = (
      message: any,
      sender: chrome.runtime.MessageSender | browser.runtime.MessageSender
    ) => {
      if (
        sender.tab?.id !== tab.id
        || message.type !== 'contentStatus' // TODO DRY message types.
      ) return;
      if (
        message.elementLastActivatedAt // Nullish if no element is active, see `content/main.ts`.
        && (!elementLastActivatedAt || message.elementLastActivatedAt > elementLastActivatedAt)
      ) {
        disconnect?.();

        const frameId = sender.frameId!;
        elementLastActivatedAt = message.elementLastActivatedAt;

        const telemetryPort = browserOrChrome.tabs.connect(tab.id!, { name: 'telemetry', frameId });
        const actionsPort = browserOrChrome.tabs.connect(tab.id!, { name: 'nonSettingsActions', frameId });
        nonSettingsActionsPort = actionsPort;
        let telemetryTimeoutId: ReturnType<typeof setTimeout>;
        const disconnectPorts = () => {
          if (disconnect !== disconnectPorts) return;
          disconnect = undefined;
          clearTimeout(telemetryTimeoutId);
          telemetryPort.disconnect();
          actionsPort.disconnect();
          nonSettingsActionsPort = undefined;
          latestTelemetryRecord = undefined;
          elementLastActivatedAt = undefined;
          considerConnectionFailed = true;
        };
        disconnect = disconnectPorts;
        telemetryPort.onDisconnect.addListener(disconnectPorts);
        actionsPort.onDisconnect.addListener(disconnectPorts);
        telemetryPort.onMessage.addListener(msg => {
          if (!msg || disconnect !== disconnectPorts) {
            return;
          }
          latestTelemetryRecord = msg as TelemetryMessage;
        });
        (function sendGetTelemetryAndScheduleAnother() {
          telemetryPort.postMessage(IS_DEV_MODE ? 'getTelemetry' : undefined);
          const delay = latestTelemetryRecord?.paused ? 175 : 60;
          telemetryTimeoutId = setTimeout(sendGetTelemetryAndScheduleAnother, delay);
        })();

        considerConnectionFailed = false; // In case it timed out at first, but then succeeded some time later.
      }
    };
    browserOrChrome.runtime.onMessage.addListener(onMessageListener);
    if ((await settingsPromise).enabled) {
      try {
        await browserOrChrome.tabs.sendMessage(tab.id!, 'checkContentStatus');
      } catch (error) {
        // Unsupported pages have no receiver. The tab-load check below handles that state.
        if (IS_DEV_MODE) console.debug('Content status unavailable', error);
      }
    }
  })();

  (async () => {
    if ((await settingsPromise).enableHotkeys) {
      const createKeydownListener = (await import(
        /* webpackExports: ['default'] */
        './hotkeys'
      )).default;
      keydownListener = createKeydownListener(
        nonSettingsActions => nonSettingsActionsPort?.postMessage(nonSettingsActions),
        () => ({ ...settings, ...currentPreset(settings, latestTelemetryRecord?.channel?.key) }),
        values => {
          const { soundedSpeed, ...rest } = values;
          const key = latestTelemetryRecord?.channel?.key;
          updateSettingsLocalCopyAndStorage(soundedSpeed === undefined ? values :
            { ...rest, ...changePodcast(settings, key, { soundedSpeed }) });
        },
      );
    }
  })();

  (async () => {
    await tabLoadedPromise;
    window.setTimeout(() => {
      if (!disconnect) {
        considerConnectionFailed = true;
      }
    }, 300);
  })();

  // This is to react to settings changes outside the popup. I think currently the only reasonable way they
  // can change from outside the popup while it's open is if you execute the `toggle_enabled` command (see
  // `initBrowserHotkeysListener.ts`).
  // Why debounce – because `addOnStorageChangedListener` also reacts to settings changes from inside this
  // (popup) script itself and sometimes when settings change rapidly, `onChanged` callback may lag behind so
  // the `settings` object's state begins jumping between the old and new state.
  // So we mitigate this by not updating the `settings` object with changes we got from `addOnStorageChangedListener`
  // until some time has passed since we last called `storage.set()`, to make sure that we have handled
  // these changes in the `addOnStorageChangedListener` callback.
  // TODO it's better to fix the root cause (i.e. not to react to same-source changes).
  let unhandledStorageChanges: Partial<Settings> | null = null;
  addOnStorageChangedListener(changes => {
    const newValues = settingsChanges2NewValues(changes);
    if (thisScriptRecentlyUpdatedStorage) {
      unhandledStorageChanges = { ...unhandledStorageChanges, ...newValues };
    } else {
      assignNewSettings(newValues);
    }
  });

  let thisScriptRecentlyUpdatedStorage = false;
  let thisScriptRecentlyUpdatedStorageTimeoud = -1;
  let settingsKeysToSaveToStorage = new Set<keyof typeof settings>();
  // `throttle` for performance, e.g. in case the user drags a slider (which makes the value change very often).
  const throttledSaveUnsavedSettingsToStorageAndTriggerCallbacks = throttle(() => {
    const newValues: Partial<typeof settings> = {};
    settingsKeysToSaveToStorage.forEach(key => {
      // @ts-expect-error 2322 they're both `Settings` or `Partial<Settings>` and the key is the same.
      newValues[key] = settings[key] as (typeof newValues)[typeof key];
    });
    setSettings(newValues);
    settingsKeysToSaveToStorage.clear();

    thisScriptRecentlyUpdatedStorage = true;
    clearTimeout(thisScriptRecentlyUpdatedStorageTimeoud);
    // TODO would `requestIdleCallback` work? Perhaps RIC + setTimeout?
    thisScriptRecentlyUpdatedStorageTimeoud = (setTimeout as typeof window.setTimeout)(
      () => {
        thisScriptRecentlyUpdatedStorage = false;
        if (unhandledStorageChanges) {
          assignNewSettings(unhandledStorageChanges);
          unhandledStorageChanges = null;
        }
      },
      500,
    );
  }, 50);
  function updateSettingsLocalCopyAndStorage(newValues: Partial<typeof settings>) {
    assignNewSettings(newValues);
    Object.keys(newValues).forEach(key => settingsKeysToSaveToStorage.add(key as keyof typeof newValues));
    throttledSaveUnsavedSettingsToStorageAndTriggerCallbacks();
  }

  function transport(seconds: number) {
    if (!seconds) {
      nonSettingsActionsPort?.postMessage([{ action: HotkeyAction_TOGGLE_PAUSE, keyCombination: { code: '' } }]);
      return;
    }
    nonSettingsActionsPort?.postMessage([{
      action: seconds < 0 ? HotkeyAction_REWIND : HotkeyAction_ADVANCE,
      actionArgument: Math.abs(seconds),
      keyCombination: { code: '' },
    }]);
  }
</script>

<svelte:window
  on:keydown={e => {
    if (e.target instanceof Element && e.target.closest('button,input,select')) return;
    keydownListener?.(e);
  }}
  on:pagehide={() => throttledSaveUnsavedSettingsToStorageAndTriggerCallbacks.flush()}
/>
{#await settingsPromise then _}
  <PodcastPanel {settings} record={latestTelemetryRecord} waiting={!considerConnectionFailed}
    update={updateSettingsLocalCopyAndStorage} {transport}
    setTimer={sleepMinutes => nonSettingsActionsPort?.postMessage({sleepMinutes})}/>
{/await}
