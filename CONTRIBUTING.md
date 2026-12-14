# Contributing to the YouTube podcast fork

This is an independent fork. Report problems with podcast controls and Rust processing in [this project's issue tracker](https://github.com/KalnuErelis/jumpcutter-podcasts/issues), not to the upstream maintainer.

## Report a playback problem

Share the browser version, reported engine, chosen speed, pause setting and whether leveling was on. Describe what you heard and what you expected. If the video is public, a short timestamp and link can help. Leave private links, cookies, account information and exported settings out of reports.

For a quiet speaker, compare the same passage with **Level voices** on and off at the same player volume. For a missed syllable, compare **Gentle** and the default pause setting. A minimal synthetic fixture is particularly useful.

## Work on the code

Follow [the build guide](PODCAST.md) and run `yarn test` after building. Include a passing example and a regression case for behavior changes. For Rust edits, rebuild both modules from their sources and confirm the packaged bytes. For popup changes, review the light, dark, connecting and failure states.

Preserve the separate original audio path. Avoid per-sample allocations, logging, or messages across the worklet boundary. Keep saved preferences local and avoid collecting new personal data. Use the offscreen runner for browser checks and an isolated profile for any manual checks.

The historical v3 and v4 test reports describe those versions. New results should identify the exact build, settings, input material, units and limitations. A faster detector benchmark alone cannot establish whole-browser speed, battery life or listening quality.
