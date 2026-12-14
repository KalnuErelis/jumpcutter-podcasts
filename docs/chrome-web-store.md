# Cadence for YouTube™ — Chrome Web Store submission

Use the [release checklist](release-checklist.md) to prepare the 2.0.0 ZIP. The dashboard reads the name and summary from `manifest.json`.

## Store listing tab

**Name:** Cadence for YouTube™

**Summary (116 characters):**

```text
Shorten podcast pauses, level quiet voices, and save listening settings per YouTube channel. Local audio processing.
```

**Detailed description:**

```text
Listen to a YouTube interview at your preferred speed. Cadence speeds through long pauses, then returns to that pace when speech resumes.

• Choose how much silence remains between thoughts.
• Turn on Level voices to balance quiet guests and louder hosts. This affects the whole mix, including background noise.
• Save speed and pause settings for each channel.
• See time saved from shorter gaps, separate from faster speech.
• Set a sleep timer or automatically replay the last five seconds after breaks of 30 seconds or more.

Audio processing runs entirely in your browser. Cadence never records or uploads sound. There are no analytics. Settings and counters stay local unless you choose browser sync. Channel presets never sync.

Independent extension based on WofWca’s Jump Cutter: https://github.com/WofWca/jumpcutter
Source (GNU AGPLv3 or later): https://github.com/KalnuErelis/jumpcutter-podcasts

YouTube is a trademark of Google LLC. Use of this trademark is subject to Google Permissions.
```

- **Category:** Productivity
- **Language:** English
- **Homepage URL:** https://github.com/KalnuErelis/jumpcutter-podcasts
- **Support URL:** https://github.com/KalnuErelis/jumpcutter-podcasts/issues

### Graphic assets

Upload the PNGs from [docs/store/](store/). Use the four full-bleed screenshots in this order.

- [ ] Store icon, 128×128: `docs/store/icon-128.png` (96×96 artwork centered with a 16px transparent margin on each side)
- [ ] Screenshot 1, 1280×800: `docs/store/01-shorten-pauses-light.png`
- [ ] Screenshot 2, 1280×800: `docs/store/02-dark-mode-voice-level.png`
- [ ] Screenshot 3, 1280×800: `docs/store/03-channel-presets.png`
- [ ] Screenshot 4, 1280×800: `docs/store/04-on-device-rust.png`
- [ ] Small promo tile, 440×280: `docs/store/promo-small-440x280.png`
- [ ] Marquee promo tile, 1400×560: `docs/store/promo-marquee-1400x560.png`

## Privacy practices tab

**Single purpose:**

```text
Cadence improves spoken-word playback on YouTube with local pause shortening, optional voice leveling and per-channel speed presets.
```

**Permission justification — `storage`:**

```text
Cadence uses chrome.storage.local for listening settings, per-channel presets and aggregate time-saved counters. Only when the user clicks "Upload settings to sync storage" in Settings does it copy general listening settings and aggregate time-saved counters to the user's own browser account via chrome.storage.sync. Channel presets (channelPresets) and internal update state (__lastHandledUpdateToVersion) are excluded. Nothing is sent to a developer server.
```

**Site access:**

```text
The static content script is automatically injected only on https://www.youtube.com/* to control playback, process audio locally and identify the current channel for saved presets. An optional local-file player extension page loads the same playback script only when opened and plays only files selected by the user. Cadence requests neither scripting nor explicit host_permissions.
```

**Remote code:** No, I am not using remote code.

**Data usage:** Leave all collected data types unchecked. Certify all three Limited Use statements:

- [ ] I do not sell or transfer user data to third parties, outside of the approved use cases.
- [ ] I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- [ ] I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** https://github.com/KalnuErelis/jumpcutter-podcasts/blob/main/PRIVACY.md

## Test instructions tab

```text
No Cadence account or sign-in is required. Disable any other playback speed extension first.

1. Open or reload any public video on www.youtube.com/watch and start playback with sound. An interview with pauses works best.
2. Open Cadence from the toolbar. Select 1× and toggle Shorten pauses. With it on, long quiet gaps pass faster while speech returns to the selected speed.
3. Toggle Level voices and replay a quiet passage at the same player volume to compare.
4. Click Remember for next to the channel name, then select 1.25×. Reload the video, start playback and reopen Cadence. Confirm Saved for and 1.25× appear.
5. Open Settings to find the saved channel. Remove its preset to return to the shared settings.
```
