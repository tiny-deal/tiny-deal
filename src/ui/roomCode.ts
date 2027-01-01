// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Streamer-safe room codes (the owner, 2026-10-17: "audience can't join unless the streamer releases the code or join
 * link on purpose"). A code arrives in an invite link, `?room=CODE`, and leaves the address bar at once: this tab keeps
 * it (sessionStorage) and the address says only `?table`, so a reload comes back to the table and a glance at the
 * address bar, or a copied address, gives nobody the code. On screen it is hidden until tapped (TableSheet.tsx).
 * Releasing it is always deliberate: the invite link, copied or shared.
 */
const KEY = 'whimsy-whist:room';

/** The room this tab is at, if any, taken out of the address bar. */
export function takeRoomCode(): string | null {
  try {
    const params = new URLSearchParams(location.search);
    const given = params.get('room');
    if (given) {
      const code = given.toUpperCase();
      sessionStorage.setItem(KEY, code);
      params.delete('room');
      params.set('table', '');
      history.replaceState(null, '', `${location.pathname}?${params.toString().replace(/table=(&|$)/, 'table$1')}${location.hash}`);
      return code;
    }
    if (params.has('table')) {
      const kept = sessionStorage.getItem(KEY);
      if (kept) return kept;
      // An address copied from another tab: no code in it, so this is a table of one's own.
      params.delete('table');
      const rest = params.toString();
      history.replaceState(null, '', `${location.pathname}${rest ? `?${rest}` : ''}${location.hash}`);
    }
    return null;
  } catch {
    // No sessionStorage (a locked-down browser): keep the code in the address, as before.
    return new URLSearchParams(location.search).get('room')?.toUpperCase() ?? null;
  }
}

/** The table whose link this tab last let out (a QR code shown, a link copied): where a pretend friend comes (friend/index.ts). */
const SHARED_KEY = 'whimsy-whist:shared';
export function noteShared(code: string): void {
  try {
    sessionStorage.setItem(SHARED_KEY, code);
  } catch {
    // No storage: only a pretend friend would miss it.
  }
}
export function sharedCode(): string | null {
  try {
    return sessionStorage.getItem(SHARED_KEY);
  } catch {
    return null;
  }
}
