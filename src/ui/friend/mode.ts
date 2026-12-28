// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Whether this tab plays with a pretend friend (docs/multiplayer.md, *A pretend friend*): a table with somebody else at it,
 * all of it in this page, for judging how the table behaves while another person is thinking, dithering or gone.
 * Pre-release only. `?friend` turns it on, `?friend=<script>` with something for them to do (script.ts), `?friend=off`
 * turns it off; the tab remembers, so going Home and into another game keeps it.
 */
import { APP_CHANNEL } from '../../version';
import { DEMO_SAM } from '../demo/mode';

const KEY = 'whimsy-whist:friend';

function read(): string | null {
  if (APP_CHANNEL === 'prod') return null;
  try {
    const params = new URLSearchParams(location.search);
    // A staged scene is a picture, and an invite link is a real table.
    if (params.has('stage') || params.has('room')) return null;
    const asked = params.get('friend');
    // A demo sits Sam at every other table itself.
    if (asked === null && DEMO_SAM !== null) return DEMO_SAM ? '' : null;
    if (asked === null) return sessionStorage.getItem(KEY);
    if (asked === 'off') {
      sessionStorage.removeItem(KEY);
      return null;
    }
    sessionStorage.setItem(KEY, asked);
    return asked;
  } catch {
    // No address or no storage (a test, a worker): nobody.
    return null;
  }
}

/** The script this page's friend starts with ('' for the usual one), or null when there is no friend. Read once. */
export const FRIEND: string | null = read();

/** Turn the mode on or off and start the page again: a table is one or the other from its first moment. */
export function setFriend(on: boolean): void {
  const url = new URL(location.href);
  for (const key of ['friend', 'table', 'go', 'seed']) url.searchParams.delete(key);
  url.searchParams.set('friend', on ? '' : 'off');
  location.assign(url);
}
