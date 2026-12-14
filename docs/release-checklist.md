# Cadence for YouTube™ release checklist

## Build and evidence

- Record the upstream revision, modifications, release version and date. Include the AGPL text, translation credits, dependency notices, editable source, Rust build scripts and lockfile.
- Build from a clean source extraction. Compare both WebAssembly binaries and every extension file with the tested build. Check that `version` and `version_name` match the release.
- Run the checks in [PODCAST.md](../PODCAST.md). Keep regression results tied to their build. Use a disposable profile for manual testing. Record only the outcome, with no private tab or account data.
- Listen to several public YouTube conversations. Include a very soft speaker, background noise and long pauses. Switch channels without reloading. Verify the correct preset, playback speed and return to normal speed after a seek or mute.
- Check keyboard controls, partial loads, autoplay, a live broadcast, and a 5-minute timer with the popup closed. Check disabling and re-enabling, including on music. Confirm no duplicate active speed controller.
- Start from the preceding version with nondefault settings, update in place, confirm old preferences and keep an intact rollback. For 2.0.0, also run the v4, v5 and v6 upgrade checks.

## GitHub release and Chrome Web Store package

- [ ] ZIP the **contents** of `dist-chromium`, not the folder. Extract the ZIP and check that `manifest.json` is at the root. Exclude private recordings, profile data, local paths and credentials.
- [ ] Check the extracted manifest: `storage` only, no `scripting` or `host_permissions`. Static scripts and web-accessible resources must match only `https://www.youtube.com/*`. Expose only `content/SilenceDetectorProcessor.js`, `content/VoiceLevelProcessor.js` and `chunks/*.js`.
- [ ] Publish the same extension ZIP and its matching complete source archive together on [GitHub Releases](https://github.com/KalnuErelis/jumpcutter-podcasts/releases) under AGPL-3.0-or-later. Include the translations from `src/_locales`, which GitHub's automatic archives omit. Preserve WofWca's copyright headers and [Jump Cutter](https://github.com/WofWca/jumpcutter) attribution.
- [ ] Mark the verified release **Latest**, keep the previous release available and check that [both ZIPs](https://github.com/KalnuErelis/jumpcutter-podcasts/releases/latest) download without signing in.
- [ ] Check that [PRIVACY.md](https://github.com/KalnuErelis/jumpcutter-podcasts/blob/main/PRIVACY.md) is live, describes the shipped storage and sync behavior, and links to the [Cadence issue tracker](https://github.com/KalnuErelis/jumpcutter-podcasts/issues).
- [ ] Check all seven [store assets](chrome-web-store.md#graphic-assets) for PNG dimensions, transparent icon margins, full-bleed screenshots, current controls and absence of personal data.
- [ ] Upload the tested ZIP. Compare the [listing and privacy answers](chrome-web-store.md) with the package and follow the reviewer instructions before submitting. Avoid claims about speech isolation, battery life or guaranteed time savings.
- [ ] After publication, link the live listing from the [installation instructions](../README.md#install) and confirm the store version matches the GitHub release.
