# Cadence for YouTube™

Shorten long pauses, make quiet guests easier to hear and save a different playback speed for each YouTube channel. Audio processing runs on your device.

**[Download the latest Chrome release](https://github.com/KalnuErelis/jumpcutter-podcasts/releases/latest)** · [Install instructions](#install) · [Report a problem](https://github.com/KalnuErelis/jumpcutter-podcasts/issues)

Cadence is an independent Chromium extension. Rust compiled to WebAssembly detects pauses and levels voices. TypeScript handles playback and browser integration, and Svelte renders the controls.

<p>
  <img src="docs/podcast-light.png" width="344" alt="Light player with a live waveform, time saved, speed presets and listening controls">
  <img src="docs/podcast-dark.png" width="344" alt="The same player in dark mode">
</p>

## Try one show

1. Play an interview on YouTube. Open **Cadence** from the browser toolbar.
2. Choose **Remember for** before adjusting settings if you want changes to apply to just this channel. With no saved preset, you edit the shared defaults.
3. Start at **1×**. **Shorten pauses** waits for about 380 ms of quiet at the default setting, then speeds through the rest of the pause. Move toward **Gentle** to keep more space between thoughts. Switch it off for music.
4. Turn on **Level voices** if the speakers are hard to hear at the same volume. It can also raise background sound. It starts off.
5. Turn on **Rewind on resume** to hear the last five seconds again after a break of at least 30 seconds. A manual seek cancels that rewind.

The player shows time saved from pauses separately from your chosen speech speed. Go back 15 seconds, play or pause, skip ahead 30 seconds, or choose a sleep timer from 5 to 90 minutes. Closing the popup keeps the countdown running in this tab. Reloading the page, closing it or disabling the extension clears it.

Click **Saved for** to return to the shared settings. **Settings** opens a separate tab where you can review saved channels, forget a channel, undo removal, or change keyboard shortcuts.

<img src="docs/saved-channels.png" width="714" alt="Two saved channels with different speed and pause settings">

## Install

Disable other playback speed extensions, including [Jump Cutter](https://github.com/WofWca/jumpcutter) or another copy of Cadence. Two extensions changing the same player's speed can interfere with each other.

### Chrome Web Store (coming soon)

Once published, open the **Cadence for YouTube™** listing, click **Add to Chrome**, then **Add extension**. Refresh any open YouTube tabs. Until then, install the GitHub release below.

### GitHub release (unpacked)

1. Open the [latest release](https://github.com/KalnuErelis/jumpcutter-podcasts/releases/latest). Download the **Chrome extension** ZIP, not the source archive.
2. Unzip it into a folder you can keep. Chrome loads the extension from this folder.
3. Open `chrome://extensions`, turn on **Developer mode** and click **Load unpacked**. In Ardia, open **Settings → Profiles → Extensions** instead.
4. Select the folder containing `manifest.json`. Refresh YouTube and start a podcast.

**Updating?** Back up the old folder. Replace its contents with the new files, keep the same folder path, then click **Reload** on the extension and refresh YouTube. This keeps the extension ID and lets Chrome reuse your settings. Unpacked extensions do not update automatically. [Earlier releases](https://github.com/KalnuErelis/jumpcutter-podcasts/releases).

## Local processing and limits

- `storage` is the only requested permission. The content script is automatically injected only on `https://www.youtube.com/*`, including videos other than podcasts. The separate local player loads the same script only when opened and plays only files you select.
- Audio stays on your device. Cadence has no analytics service. The browser stores preferences and aggregate time-saved counters locally. **Settings → Upload settings to sync storage** copies general preferences and those counters to your browser's sync storage, excluding channel presets. See the [privacy policy](PRIVACY.md).
- A saved preset contains a channel handle or channel ID, speed, pause strength and three switches. It has no video title, URL, transcript or audio. A channel can be recognized only on a matching watch page with an owner link. A renamed handle may need a new preset.
- The leveler changes the gain of the whole mix. Very faint voices can remain quiet. Music, background noise and poor recordings can affect both effects. It provides sample peak control, with no voice separation or true-peak mastering.
- If WebAssembly is unavailable, the pause detector can fall back to TypeScript. If the leveler fails, the original audio stays connected. The popup shows the current detector when a player is connected.

## Build and check

Use Node.js 24 and Yarn Classic. Clone with `git clone --recurse-submodules https://github.com/KalnuErelis/jumpcutter-podcasts.git` and enter the project directory. Alternatively, download the **complete source** ZIP from the [latest release](https://github.com/KalnuErelis/jumpcutter-podcasts/releases/latest). It includes the translations that GitHub's automatic source archives omit.

Both WebAssembly modules and their Rust sources are included. To rebuild Rust, install the `wasm32-unknown-unknown` target and run `yarn build:rust` before bundling.

```sh
yarn install --frozen-lockfile --ignore-scripts
yarn build:chromium --env noreport
yarn test
```

Load `dist-chromium`. The [build and test notes](PODCAST.md) cover the Rust build, file checks, optional speech tests and historical v5 results. See [Contributing](CONTRIBUTING.md) for reporting playback problems and the [Chrome Web Store submission guide](docs/chrome-web-store.md) for listing text and reviewer instructions.

## Credits and license

Cadence is based on [WofWca’s Jump Cutter v1.32.2](https://github.com/WofWca/jumpcutter/tree/v1.32.2) and is licensed under the GNU Affero General Public License, version 3 or later (AGPL-3.0-or-later). See [COPYING](COPYING), the original source headers and the [translation credits](https://github.com/WofWca/jumpcutter/blob/d9939f0e4ab3b5be2383d4548dbc7d9a61c4365a/LICENSE_NOTICES).

Cadence is independent of the upstream project and Google. YouTube is a trademark of Google LLC. Use of this trademark is subject to Google Permissions.
