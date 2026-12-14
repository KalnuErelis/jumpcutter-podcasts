// SPDX-License-Identifier: AGPL-3.0-or-later
export type Channel = { key: string, name: string };

function readChannel(element: HTMLMediaElement): Channel | undefined {
  // Scope to the actual watch player. Home page previews and a stale previous
  // watch page must never pick up the visible page's channel settings.
  if (location.pathname !== '/watch' || !element.closest('#movie_player')) return;
  const watch = element.closest('ytd-watch-flexy[video-id]');
  if (!watch || watch.getAttribute('video-id') !== new URL(location.href).searchParams.get('v')) return;
  // A watch page can put an empty avatar link before the channel name.
  const owner = watch.querySelector<HTMLAnchorElement>(
    'ytd-watch-metadata #owner #channel-name a[href], #owner ytd-channel-name a[href]'
  ) ?? watch.querySelector<HTMLAnchorElement>('ytd-video-owner-renderer a[href]');
  if (!owner || owner.origin !== location.origin) return;
  let path;
  try { path = decodeURIComponent(owner.pathname).replace(/\/$/, ''); } catch { return; }
  if (!/^\/(?:@[^/\s?#]+|channel\/UC[\w-]+)$/.test(path)) return;
  const key = path.startsWith('/@') ? path.slice(1).toLowerCase() : path.slice(1);
  return { key, name: owner.textContent?.trim() || key };
}

export function followChannel(element: HTMLMediaElement, change: (channel?: Channel) => void) {
  let navigating = false;
  const observer = new MutationObserver(() => refresh());
  let watched: Element | null = null;
  let metadata: Element | null = null;
  let owner: Element | null = null;
  const refresh = () => {
    const next = element.closest('ytd-watch-flexy');
    const info = next?.querySelector('ytd-watch-metadata') ?? null;
    const author = (info ?? next)?.querySelector('#owner') ?? null;
    if (watched !== next || metadata !== info || owner !== author) {
      observer.disconnect();
      watched = next;
      metadata = info;
      owner = author;
      // The URL, video ID and owner can arrive in separate updates. Once
      // resolved, avoid watching changing view counts, comments or playback.
      if (watched) observer.observe(watched, {
        attributes: true, attributeFilter: ['video-id'], childList: !info && !author, subtree: !info && !author,
      });
      if (info) observer.observe(info, { childList: true, subtree: !author });
      if (author) {
        if (author.parentElement && ![info, next].includes(author.parentElement)) {
          observer.observe(author.parentElement, { childList: true });
        }
        observer.observe(author, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
      }
    }
    change(navigating ? undefined : readChannel(element));
  };
  const start = () => {
    navigating = true;
    change();
  };
  const finish = () => {
    navigating = false;
    refresh();
  };
  const { signal, abort } = bindLifetime();
  document.addEventListener('yt-navigate-start', start, { signal });
  document.addEventListener('yt-navigate-finish', finish, { signal });
  document.addEventListener('yt-page-data-updated', refresh, { signal });
  element.addEventListener('loadedmetadata', refresh, { signal });
  element.addEventListener('playing', refresh, { signal });
  refresh();
  return { refresh, stop: () => { abort(); observer.disconnect(); } };
}

function bindLifetime() {
  const life = new AbortController();
  return { signal: life.signal, abort: () => life.abort() };
}

// Offer a few seconds of context after a real break. Never override a scrub,
// episode change, live broadcast, ended video or seek outside the current range.
export function rewindAfterBreak(element: HTMLMediaElement, enabled: () => boolean) {
  let pause: { at: number; position: number; src: string; url: string } | undefined;
  const { signal, abort } = bindLifetime();
  const clear = () => { pause = undefined; };
  const eligible = () => enabled() && !element.ended && !element.seeking && !element.muted
    && element.volume > 0 && Number.isFinite(element.duration) && location.pathname === '/watch'
    && !element.closest('.ad-showing, .ad-interrupting, .ytp-live');
  element.addEventListener('pause', () => {
    pause = eligible() ? {
      at: Date.now(), position: element.currentTime, src: element.currentSrc, url: location.href,
    } : undefined;
  }, { signal });
  for (const event of ['emptied', 'ended', 'seeking', 'loadstart']) element.addEventListener(event, clear, { signal });
  document.addEventListener('yt-navigate-start', clear, { signal });
  element.addEventListener('play', () => {
    const previous = pause;
    clear();
    if (!previous || !eligible() || Date.now() - previous.at < 30_000 || previous.url !== location.href
      || previous.src !== element.currentSrc || Math.abs(previous.position - element.currentTime) > .25) return;
    const ranges = element.seekable;
    for (let i = 0; i < ranges.length; ++i) {
      if (previous.position > ranges.start(i) && previous.position <= ranges.end(i)) {
        element.currentTime = Math.max(ranges.start(i), previous.position - 5);
        return;
      }
    }
  }, { signal });
  return abort;
}
