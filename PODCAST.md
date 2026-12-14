# Jump Cutter for YouTube podcasts

This unofficial Chromium build was modified on 13 December 2026. It is based on [WofWca's Jump Cutter v1.32.2](https://github.com/WofWca/jumpcutter/tree/v1.32.2) at a789161717ab7253f6a4b08db3072034fbc001b0. It uses the translations at d9939f0e4ab3b5be2383d4548dbc7d9a61c4365a and retains the original license and notices. See [COPYING](COPYING) for the AGPL terms.

## Release 4

The display version is `1.32.2-podcast.4-rust`. The manifest version is `1.32.2.4`. See the [installation instructions](README.md#install-in-chrome). The extension runs on `https://www.youtube.com/*`, including music. Turn it off when timing matters. All audio analysis stays on the device. This unpacked extension has no automatic updater.

**Listening.** At 1× speech speed the default slider position of 33 preserves roughly 380 ms and targets 2.4× in longer pauses. The maximum setting uses about 140 ms and 3.4×. Speed changes also depend on your voice speed, audio analysis and browser scheduling. If a quiet word speeds up, move the slider toward Skip less. A level detector can mistake music or noise for speech. It does not normalize voices.

## What changed

The default stretching controller compiles one embedded Rust WebAssembly module per content script on demand. It passes the compiled module to the audio worklet. Each player gets its own instance. A reusable buffer receives the channels. Rust uses SIMD for the rolling level measurement and makes the pause decisions. Audible audio takes a separate path. No new permission, server, download or external library is required at playback time.

The v3 TypeScript detector handles unsupported WebAssembly, compile or transfer failures, and worklet instantiation errors. If Rust processing fails during fast playback, the worklet asks for normal speed on that block and continues with TypeScript. The browser applies the change asynchronously. The optional experimental cloning controller remains separate and has no Rust detector. It was outside the v4 verification.

The release retains the adaptive noise floor, volume compensation, seek and mute recovery, and audible-player selection. A manual threshold is available in advanced mode. The production build and test measurements are recorded in `tests/results-v4.json`. The v3 and earlier results and their scripts are historical.

## Rebuild

The release used Node.js 24.19.0, Yarn Classic 1.22.22 and rustc 1.98.0. The archive includes translations, the Rust source and a precompiled `rust/detector.wasm`. To compile the module yourself, install the [Rust target](https://doc.rust-lang.org/rustc/platform-support/wasm32-unknown-unknown.html) and run the first two commands. To reuse the included module, start at the Yarn commands.

```sh
rustup target add wasm32-unknown-unknown
bash rust/build.sh
yarn install --frozen-lockfile --ignore-scripts
yarn build:chromium --env noreport
node tests/check-v4.cjs dist-chromium
```

The check recalculates the saved medians, compares every saved voice transition, checks the embedded binary and verifies all installed file hashes. Different toolchains can change the bytes. A new installation uses the unpacked `dist-chromium` directory. Do not load a duplicate alongside the existing copy.

## Reproduce the tests

The recovery, detector, gain and volume checks only need v4. The comparison benchmarks and historical offscreen runner also require the original v3 build, which is not part of this release. For those checks, set `V3` to the directory that contains its `manifest.json`.

```sh
node tests/rust-recovery.cjs dist-chromium
node tests/detector.cjs dist-chromium
node tests/gain.cjs dist-chromium
node tests/volume.cjs dist-chromium
```

With the v3 build available:

```sh
node tests/rust-equivalence.cjs "$V3" dist-chromium rust/detector.wasm
node tests/bench.cjs "$V3" dist-chromium
SOAK=1 node tests/bench.cjs "$V3" dist-chromium
```

The optional speech checks use local macOS speech synthesis and FFmpeg. Use an empty scratch directory. The five configurations reuse eight sentences with different levels, room noise, low rumble and slider settings. The files include the exact event arrays for comparison. Reference activity is measured in 128-frame blocks at 48 kHz where the clean voice exceeds 10% of its RMS level. The score applies a decision to the following block. The simulated audio clock omits browser delays.

```sh
bash tests/setup-voices.sh scratch/voices
bash tests/setup-holdout.sh scratch/rumble
node tests/voices.cjs scratch/voices "$V3" dist-chromium
HOLDOUT=1 node tests/voices.cjs scratch/rumble "$V3" dist-chromium
MAXIMUM=1 node tests/voices.cjs scratch/voices "$V3" dist-chromium
MAXIMUM=1 HOLDOUT=1 node tests/voices.cjs scratch/rumble "$V3" dist-chromium
MAXIMUM=1 LOUD_ROOM=1 node tests/voices.cjs scratch/voices "$V3" dist-chromium
```

## Offscreen checks

Use the standalone headless shell. This runner rejects regular browser applications. It serves the production files on a temporary loopback origin, mutes output and removes its temporary profile. The playback tests run the packaged content script, popup and audio processor against real media elements. They simulate browser extension storage, messaging and tab APIs. They do not test a signed-in YouTube page or the complete extension host. Some historical scripts in this archive can launch a desktop browser. Use only the v4 runner below for offscreen checks.

```sh
export HEADLESS_SHELL=/path/to/chrome-headless-shell
for mode in graph playback popup popupFallback strong blocked clone fault
do
  node tests/headless.cjs "$mode" "$V3" dist-chromium
done
mkdir -p scratch/speech
(cd scratch/speech && bash ../../tests/setup-audio.sh)
export QUIET_B64="$PWD/scratch/speech/quiet.b64"
node tests/headless.cjs voice "$V3" dist-chromium
node tests/headless.cjs voiceRestricted "$V3" dist-chromium
```

The voice modes use a generated quiet sentence with an RMS level of 0.001 mixed over 0.0009 RMS noise. One local page permits WebAssembly and the other blocks it with a content security policy. The playback log measures speed against the known voice in 10 ms intervals. It cannot measure perceived speech quality.

The graph and Node benchmarks use three fresh batches each for the recorded numbers. The graph check alternates direct audio, v3, v4 Rust and v4 fallback. It compares all speed messages and samples both output channels. The Node check alternates the order of the v3 and Rust worklets. Inspect `tests/rust-graph.js` and `tests/bench.cjs` for the precise timing boundaries.
