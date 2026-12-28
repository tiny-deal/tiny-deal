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

/**
 * When this tab last let the table's link out (a QR code shown, a link copied), as the number of games the table had
 * begun by then. A Table you are alone at goes back to being your own at Ready (the owner, 2026-10-26, D1 A), but not
 * if a link went out since its last game ended: someone may be on their way.
 */
const SHARED_KEY = 'whimsy-whist:shared';
export function noteShared(code: string, games: number): void {
  try {
    sessionStorage.setItem(SHARED_KEY, `${code}:${games}`);
  } catch {
    // No storage: the table stays a Table, the safe way to be wrong.
  }
}
export function sharedSince(code: string, games: number): boolean {
  try {
    const [at, n] = (sessionStorage.getItem(SHARED_KEY) ?? '').split(':');
    return at === code && Number(n) >= games;
  } catch {
    return true;
  }
}

/** Leave the room behind: this tab's table is its own again, and the address says so. */
export function dropRoomCode(): void {
  try {
    sessionStorage.removeItem(KEY);
    sessionStorage.removeItem(SHARED_KEY);
  } catch {
    // Nothing kept, nothing to drop.
  }
  const params = new URLSearchParams(location.search);
  params.delete('table');
  params.delete('room');
  const rest = params.toString();
  history.replaceState(null, '', `${location.pathname}${rest ? `?${rest}` : ''}${location.hash}`);
}
