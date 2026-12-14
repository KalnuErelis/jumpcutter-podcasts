# Contributing to Jump Cutter for YouTube Podcasts

Use [this fork's issue tracker](https://github.com/KalnuErelis/jumpcutter-podcasts/issues) for problems with the podcast build. Include your browser version, the detector shown in the popup, your slider setting and steps to reproduce the problem. Keep private recordings and browsing history out of public reports.

For development, clone the default branch with `--recurse-submodules`. Run `yarn install --frozen-lockfile --ignore-scripts`, then `yarn serve:chromium`. Load `dist-chromium` as an unpacked extension. After a rebuild, reload the extension on `chrome://extensions` and refresh the YouTube tab.

For Rust changes, rebuild `rust/detector.wasm` with `bash rust/build.sh` before you build the extension. See [PODCAST.md](PODCAST.md) for the toolchain and playback checks. The saved v4 hashes describe the released build, not a modified build.

Open a pull request against `main` with the change in playback behavior and the checks you ran.
