/**
 * @license
 * Copyright (C) 2020, 2021, 2022, 2023, 2024  WofWca <wofwca@protonmail.com>
 *
 * This file is part of Jump Cutter Browser Extension.
 *
 * Jump Cutter Browser Extension is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * Jump Cutter Browser Extension is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with Jump Cutter Browser Extension.  If not, see <https://www.gnu.org/licenses/>.
 */

// Media events do not bubble, so listen during capture. A timeupdate also
// discovers a player inserted after it started in a detached subtree.
export default function watchAllElements(
  tagNames: Array<'VIDEO' | 'AUDIO'>,
  onNewElements: (elements: HTMLMediaElement[]) => void,
): () => void {
  const seen = new WeakSet<HTMLMediaElement>();
  const muted = new WeakSet<HTMLMediaElement>();
  const initial = Array.from(document.querySelectorAll<HTMLMediaElement>(tagNames.join(',')));
  for (const el of initial) {
    seen.add(el);
    if (el.muted || el.volume === 0) muted.add(el);
  }
  if (initial.length) onNewElements(initial);

  const events = ['playing', 'volumechange', 'timeupdate'] as const;
  const onMedia = (event: Event) => {
    const el = event.target;
    if (!(el instanceof HTMLMediaElement) || !(tagNames as string[]).includes(el.tagName)) return;
    if (event.type === 'timeupdate' && seen.has(el)) return;
    const known = seen.has(el);
    seen.add(el);
    const unmuted = !el.muted && el.volume > 0 && muted.delete(el);
    if (el.muted || el.volume === 0) muted.add(el);
    if (!known || event.type === 'playing' || unmuted) onNewElements([el]);
  };
  for (const type of events) document.addEventListener(type, onMedia, true);
  return () => {
    for (const type of events) document.removeEventListener(type, onMedia, true);
  };
}
