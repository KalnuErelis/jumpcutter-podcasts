// SPDX-License-Identifier: AGPL-3.0-or-later
import { sleepIntervals } from '@/settings/podcastPreferences';

// The countdown belongs to this page, not to the popup or to one media element.
// It survives YouTube's in-page navigation and cannot affect a different tab.
export default class SleepTimer {
  end?: number;
  private timeout?: number;
  constructor(private readonly current: () => HTMLMediaElement | undefined) {}

  schedule(minutes: number) {
    if (!sleepIntervals.some(n => n === minutes)) return;
    this.cancel();
    if (!minutes) return;
    this.end = Date.now() + minutes * 60_000;
    this.timeout = window.setTimeout(this.expire, minutes * 60_000);
    // Media events also cover a delayed background timeout or the Mac waking up.
    document.addEventListener('timeupdate', this.check, true);
    document.addEventListener('visibilitychange', this.check);
  }

  private check = () => {
    if (this.end && Date.now() >= this.end) this.expire();
  };

  private expire = () => {
    if (!this.end) return;
    this.cancel();
    this.current()?.pause();
  };

  cancel() {
    clearTimeout(this.timeout);
    this.end = this.timeout = undefined;
    document.removeEventListener('timeupdate', this.check, true);
    document.removeEventListener('visibilitychange', this.check);
  }
}
