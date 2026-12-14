# Privacy Policy — Cadence for YouTube™

Effective date: 14 December 2026

## No data collection

Cadence does not collect, sell, share or transmit personal data, browsing history, audio, analytics or telemetry. Cadence has no external servers, sends nothing to the developers and runs no remote code.

## On-device audio processing

Pause detection and optional voice leveling run inside your browser. Cadence packages both audio worklets with Rust code compiled to WebAssembly. If WebAssembly is unavailable, the pause detector can use a local TypeScript fallback. Cadence does not record or upload audio.

## Storage and optional sync

Cadence saves listening settings, per-channel presets and aggregate time-saved counters in your browser profile using `chrome.storage.local`. A preset associates a channel handle or ID with your listening preferences. It does not contain a list of videos you watched. You can remove individual presets in **Settings**.

Only when you click **Upload settings to sync storage** in **Settings** does Cadence copy general listening settings and aggregate time-saved counters to your browser's own sync storage (`chrome.storage.sync`). Your browser handles synchronization through your account. Per-channel presets (`channelPresets`) and internal update state (`__lastHandledUpdateToVersion`) stay local. The developers have no access to your sync account.

## Permissions and site access

Cadence requests only the `storage` permission. Its content script is automatically injected only on `https://www.youtube.com/*` to control playback and match the current channel to a saved preset. The optional local player is a separate extension page that loads the same playback script only when opened and plays only files you select manually.

## Source and contact

The [full source code](https://github.com/KalnuErelis/jumpcutter-podcasts) is available under GNU AGPL-3.0-or-later. For questions or concerns, [open an issue](https://github.com/KalnuErelis/jumpcutter-podcasts/issues). Issues are public; do not include private links or account information.
