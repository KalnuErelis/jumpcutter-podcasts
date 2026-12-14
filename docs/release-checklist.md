# Before sharing a release

## Build and evidence

- Record the upstream revision, modifications, release version and date. Include the AGPL text, translation credits, dependency notices, editable source, Rust build scripts and lockfile.
- Build from a clean source extraction. Compare both WebAssembly binaries and every extension file with the tested build. Check the version and permission scope in the packaged manifest.
- Run the checks in [PODCAST.md](../PODCAST.md). Keep regression results tied to their build. Use a disposable profile for manual testing. Record only the outcome, with no private tab or account data.
- Listen to several public YouTube conversations. Include a very soft speaker, background noise and long pauses. Switch channels without reloading. Verify the correct preset, playback speed and return to normal speed after a seek or mute.
- Check keyboard controls, partial loads, autoplay, a live broadcast, and a 5-minute timer with the popup closed. Check disabling and re-enabling, including on music. Confirm no duplicate active speed controller.
- Start from the preceding version with nondefault settings, update in place, confirm old preferences and keep an intact rollback.

## Release material

Publish the newest verified build as **Latest**. Keep the previous release available for rollback. Share [the latest release](https://github.com/KalnuErelis/jumpcutter-podcasts/releases/latest) in announcements rather than a version-specific link. Confirm that it opens the intended release and both ZIPs download without signing in.

Describe this as a YouTube podcast fork of Jump Cutter with a Rust detector and voice leveler. The browser integration uses TypeScript and Svelte. Label the offscreen fixtures and comparisons with the exact input and settings. Avoid claiming all-Rust implementation, speech isolation, gains in battery life, a universal percentage of time saved or parity with another app’s mastering algorithm.

Make the matching source easy to find next to the installable ZIP. Check public links, an independent support route and screenshots before announcing a release. Keep private recordings, profile data, local paths and developer credentials out of the release.
