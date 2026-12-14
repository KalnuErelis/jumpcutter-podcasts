# Cadence for YouTube™ 2.0.0 — build and validation

Modified on 14 December 2026. This independent Chromium extension is based on [WofWca’s Jump Cutter v1.32.2](https://github.com/WofWca/jumpcutter/tree/v1.32.2) at `a789161717ab7253f6a4b08db3072034fbc001b0`. It includes the translations at `d9939f0e4ab3b5be2383d4548dbc7d9a61c4365a` and the original license and notices. See [COPYING](COPYING) for the GNU AGPL-3.0-or-later terms.

## Podcast controls

Cadence has one popup. **Settings** opens a separate tab with saved channels, keyboard shortcuts and the local file player. Version 2.0.0 removes the cloning controller and the stored `advancedMode`, `experimentalControllerType` and `oppositeDayMode` keys. Upgrading from Advanced mode or the cloning controller restores the pause detector from the saved slider position and sets pause speed relative to speech speed. Speech speed, channel presets and time saved are preserved.

The only permission is `storage`. A static content script runs on `https://www.youtube.com/*`; neither `scripting` nor explicit `host_permissions` are requested. Both Rust modules ship in JavaScript chunks and run on the device.

- The detector computes a rolling level and adaptive noise floor. Once playback is active, it waits about 380 ms at the default setting and accelerates longer gaps at 2.4 times the speech setting. Gentle waits about 500 ms, Tight about 140 ms. Music, breath noises, audience sounds and quiet word onsets can confuse this heuristic. Turning pause shortening off restores the requested rate.
- When switching rates, the inherited playback controller requests 1.002 for the 1× setting to avoid repeatedly crossing the normal-speed audio path. The displayed time saved from pauses excludes this small adjustment and ordinary speech speed changes.
- The leveler is opt-in. The browser loads its worklet and compiles the second module when first requested. It measures the louder channel, follows changes at several time scales and applies the same gain to all channels. The RMS envelope, noise checks and sample peak control have no lookahead. They are separate from the pause detector.
- The original audio stays connected. A parallel worklet contributes just the difference between processed and original samples. Bypassing the leveler fades its contribution over about 12 ms. A failed worklet leaves the original audio path intact. If the detector cannot use WebAssembly, it can recover with the TypeScript detector.
- Presets are local to the browser profile. The content script checks the URL, watch player, video ID and same-origin channel link. A late owner link or video ID can resolve after in-page navigation. The shared settings stay in effect when the channel is unknown.
- A countdown belongs to the page. It survives the popup closing and YouTube’s in-page navigation. Browser suspension or a sleeping device can delay a timer. Rewind on resume skips manual seeks, ended media, source changes and recognized live or ad playback.

## Rebuild

Use Node.js 24 and Yarn Classic. Start with the complete source archive or clone with `--recurse-submodules` to include the translations. To rebuild both modules from Rust, install the [WebAssembly target](https://doc.rust-lang.org/rustc/platform-support/wasm32-unknown-unknown.html) as shown below. To use the packaged modules, start at `yarn install`.

```sh
rustup target add wasm32-unknown-unknown
bash rust/build.sh
bash rust/build-voice.sh
yarn install --frozen-lockfile --ignore-scripts
yarn build:chromium --env noreport
yarn test
```

Run `yarn test` after bundling. It tests pause detection, gain and volume handling, detector recovery and voice leveling. It also checks the built manifest, referenced assets and bundled WebAssembly in `dist-chromium`. Prior releases are not required for these checks. To regenerate the PNG icons from editable SVGs, use `chores/podcast-icons.sh` with ImageMagick.

### Regression checks

Use separate, unmodified copies of v4 (`1.32.2.4`), v5 (`1.32.2.5`) and v6 (`1.32.2.6`). For an in-place update, use the backup, not the replaced installation folder. `tests/update.cjs` runs each earlier worker and the 2.0.0 worker in isolated Node contexts with simulated browser storage.

```sh
V4=/path/to/unpacked-v4
node tests/update.cjs "$V4" dist-chromium
node tests/update.cjs /path/to/unpacked-v5 dist-chromium
node tests/update.cjs /path/to/unpacked-v6 dist-chromium
```

Check fresh installs, removal of retired settings, restoration of the pause curve, preserved preferences and counters, restarts and toolbar icons. For optional detector comparisons and leveler timings, run:

```sh
node tests/rust-equivalence.cjs "$V4" dist-chromium rust/detector.wasm
SOAK=1 node tests/bench.cjs "$V4" dist-chromium
node tests/voice-cost.cjs dist-chromium
```

The equivalence test compares the TypeScript fallback with Rust across 76,764 audio blocks. The soak test runs two simulated hours at 48 kHz.

The optional leveler cost test executes the packaged stereo worklet on repeated four-second signals. It includes copying, mixing and reused output buffers. Nine one-minute batches and one two-hour run follow warmup. Its timings exclude decoding, the rest of the browser and the page. They cannot establish a battery-life improvement or a whole-browser speedup.

## Historical v5 benchmarks

These results describe **v5 (1.32.2.5), not Cadence 2.0.0**. Run `node tests/check-v5.cjs /path/to/unpacked-v5` with the original v5 files to compare SHA-256 digests and recalculate the measurements from [saved results](tests/results-v5.json). The v4 and v5 soak runs each produced 7,199 transitions. The commands below use `dist-chromium` to repeat the experiments on a new build; record those results separately.

### Recorded speech

The optional recorded input is [OpenSLR 12, LibriSpeech test-clean](https://www.openslr.org/12/), distributed by Vassil Panayotov and collaborators under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The recordings originate in LibriVox audiobooks. This package contains measurements and clip IDs only. See Panayotov, Chen, Povey and Khudanpur, *LibriSpeech, an ASR corpus based on public domain audio books*, ICASSP 2015. The script expects the original archive, Python 3.11 or later, Node and FFmpeg. It reads the archive a batch at a time and removes its temporary audio files.

```sh
python3 tests/corpus.py dist-chromium /path/to/test-clean.tar.gz > recorded-results.json
```

The test decodes every clip to 48 kHz mono. It compares two copies of that clip at a fixed 8.3 to 1 amplitude ratio, about 18.38 dB. The nominal RMS values are 0.010 and 0.083. Both copies are attenuated together if the louder copy would peak above 0.95. Each pass starts with a fresh leveler. This controls for differences in words and delivery. A subset was used for tuning, so this is a regression set.

| Measurement | Historical v5 result |
| --- | --- |
| Input | 2,620 clips, 40 speakers, 5.40 hours |
| Median change to the quieter copy | +5.91 dB RMS |
| Median change to the louder copy | −0.67 dB RMS |
| Median gap after processing | 11.77 dB |
| Clips in which the gap narrowed | 2,620 of 2,620 |
| Quiet input, active blocks with a fast decision | 587 of 5,350,207 |
| Longest uninterrupted overlap in the block-level test | 40 ms |

For the last two rows the quiet copy follows a calibration tone and 1.6 seconds of silence. A second 1.6-second gap follows it. A 128-sample block is active when its clean RMS exceeds 10% of the clip’s RMS. The test applies each speed decision to the following block. This proxy omits browser scheduling and decoding. It measures neither words lost nor intelligibility. These are recordings of read speech, with gain adjusted for the test. They do not measure results on actual YouTube shows.

### Synthetic material

The speech fixtures use local macOS speech synthesis and FFmpeg. The five configurations reuse eight sentences at different levels and with seeded noise, rumble and pause settings. The 304 paired v4 and v5 cases matched on every transition, including 1,714 speed changes. The independent voice tests also check stereo balance, player volume, peak handling, filtered noise, mixed voices and a hard handoff to a louder speaker.

```sh
bash tests/setup-voices.sh scratch/voices
bash tests/setup-holdout.sh scratch/rumble
node tests/voice-core.cjs scratch/voices scratch/rumble
node tests/voices.cjs scratch/voices "$V4" dist-chromium
HOLDOUT=1 node tests/voices.cjs scratch/rumble "$V4" dist-chromium
MAXIMUM=1 node tests/voices.cjs scratch/voices "$V4" dist-chromium
MAXIMUM=1 HOLDOUT=1 node tests/voices.cjs scratch/rumble "$V4" dist-chromium
MAXIMUM=1 LOUD_ROOM=1 node tests/voices.cjs scratch/voices "$V4" dist-chromium
```

## Offscreen checks

Use the standalone headless shell for the commands below. The runner rejects desktop applications. It serves the production files on a temporary loopback origin, mutes output and removes its temporary profile. Run one media session at a time to avoid audio contention. The older `popup.cjs`, `scans.cjs` and `lifecycle.cjs` scripts use a separate desktop browser workflow and are excluded from these checks.

The harness supplies the actual worker’s installation defaults and simulates browser storage, messaging and tabs. A small watch-page fixture exercises the compiled content script, popup, options and real media elements. It includes a late owner link, unrelated origin and stale video ID. The startup probe adds one timing field to the existing detector events to measure the worklet’s own clock. A separate Web Audio test deliberately crashes a copy of the voice processor. These checks do not cover the complete extension host or a signed-in YouTube session.

```sh
export HEADLESS_SHELL=/path/to/chrome-headless-shell
for mode in options panel panelFault panelFallback panelIdle startup voiceGraph playback blocked clone fault strong popup popupFallback
do
  node tests/headless.cjs "$mode" "$V4" dist-chromium
done
# This one takes five real minutes with the popup closed.
node tests/headless.cjs panelTimer "$V4" dist-chromium
mkdir -p scratch/speech
(cd scratch/speech && bash ../../tests/setup-audio.sh)
export QUIET_B64="$PWD/scratch/speech/quiet.b64"
node tests/headless.cjs voice "$V4" dist-chromium
node tests/headless.cjs voiceRestricted "$V4" dist-chromium
export VOICE_FOLDER="$PWD/scratch/voices"
export LISTEN_DIR="$PWD/scratch/demo"
node tests/headless.cjs listening "$V4" dist-chromium
python3 tests/measure-demo.py scratch/demo
```

The two noisy playback tests mix a very quiet voice at RMS 0.001 with stationary noise at 0.0009. One page permits WebAssembly and the other blocks it. A speed change is asynchronous. A small part of a word may play faster before the normal speed returns. The test counts active 10 ms intervals, so even a short delay can be visible.

The listening fixture captures the audible output of the packaged controller and the leveler with synthetic local speech. It saves a host, a deliberately quiet guest and a reply. The script trims the recording setup, preserves the two internal pauses and leaves 300 ms of silence at either end. The measurement script splits the three voices at the two longest gaps. Timing varies by machine and audio buffering.

## Historical v5 playback variability

In the first release playback run, 140 ms of the 3,680 ms of active signal overlapped an accelerated rate on the unusually quiet, noisy sentence. The same overlap appeared with the TypeScript fallback. In six follow-up runs, alternating v4 and v5 in the order v4, v5, v5, v4, v4, v5, each measured 20 ms. Those runs measured the requested speed as well as asynchronous rate-change events. Both agreed. The change between runs remains unexplained. A separate earlier popup test paused unexpectedly. It did not repeat in three subsequent complete popup runs. These are reasons to try ordinary episodes before making broad reliability claims.
