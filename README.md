# Jump Cutter for YouTube Podcasts

Speed through long pauses in YouTube interviews and podcasts without speeding up the whole conversation. At the default setting, speech plays at 1×. After about 380 ms of quiet, playback speeds up to 2.4× until speech returns.

**[Download v4 for Chrome](https://github.com/KalnuErelis/jumpcutter-podcasts/releases/download/v4/Jump-Cutter-Podcasts-v4.zip)** · [Release notes and source](https://github.com/KalnuErelis/jumpcutter-podcasts/releases/tag/v4)

This is an unofficial fork of [WofWca's Jump Cutter](https://github.com/WofWca/jumpcutter/tree/v1.32.2). The Chrome Web Store version is the original extension, not this fork.

## Install in Chrome

1. Unzip `Jump-Cutter-Podcasts-v4.zip` into a folder you can keep. Chrome loads the extension from that folder.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder that contains `manifest.json`.
4. Disable any other copy of Jump Cutter. Refresh your YouTube tab and play a podcast.
5. Open **Jump Cutter** from the Extensions menu. Look for **Rust** or **TypeScript** next to **Enable** during playback. Both use the same pause rules.

Start with the slider at **33**. If the first words after a pause sound rushed, move it toward **Skip less**. Turn it off for music or anything where timing matters.

This unpacked build does not update automatically. To remove it, click **Remove** on `chrome://extensions`.

## What v4 changes

The default player measures the audio level and detects pauses in a Rust module compiled to WebAssembly. A TypeScript detector takes over if WebAssembly is unavailable. The extension adapts to background noise and recovers after seeks, mute changes and player switches.

Audio analysis runs on your device. The extension requests site access only to `https://www.youtube.com/*`. It uses `storage` for settings and playback statistics, and `scripting` to run extension code on YouTube.

## Build

Use Node.js 24 and Yarn Classic 1.22. The repository pins the translations as a Git submodule. The [complete source ZIP](https://github.com/KalnuErelis/jumpcutter-podcasts/releases/download/v4/Jump-Cutter-Source-v4-Rust.zip) already includes them, so you can skip the clone and run the build commands in the extracted folder.

```sh
git clone --recurse-submodules --branch v4 https://github.com/KalnuErelis/jumpcutter-podcasts.git
cd jumpcutter-podcasts
yarn install --frozen-lockfile --ignore-scripts
yarn build:chromium --env noreport
node tests/check-v4.cjs dist-chromium
```

Load `dist-chromium` with **Load unpacked**. The check compares your build to the original v4 file hashes. Toolchain differences can change the bytes. See [the Rust build and test instructions](PODCAST.md) to rebuild the included WebAssembly module or inspect the measurements.

## Credits and license

WofWca and contributors created Jump Cutter. This fork modifies [v1.32.2](https://github.com/WofWca/jumpcutter/tree/v1.32.2) for YouTube podcasts. The v4 build dates to 13 December 2026. Its manifest version is `1.32.2.4`.

[GNU AGPL version 3 or later](COPYING) · [Translation credits and notices](https://github.com/WofWca/jumpcutter/blob/d9939f0e4ab3b5be2383d4548dbc7d9a61c4365a/LICENSE_NOTICES) · [Report an issue with this fork](https://github.com/KalnuErelis/jumpcutter-podcasts/issues)
