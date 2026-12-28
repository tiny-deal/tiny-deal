// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The lab's state in its address (docs/lab-dashboard.md): the tab, the league
 * table's view, the Vault's run, the game being analysed. Each part changes
 * only its own parameters; a tab or a game is a step Back can undo.
 */
import { useEffect, useState } from 'react';
import type { VaultGame } from './live';

const EVENT = 'lab:address';

export function setParams(updates: Record<string, string | null>, push = false): void {
  const p = new URLSearchParams(location.search);
  for (const [k, v] of Object.entries(updates)) {
    if (v === null || v === '') p.delete(k);
    else p.set(k, v);
  }
  const q = p.toString();
  // A sandboxed frame may refuse; the state then lives in the page alone.
  try {
    history[push ? 'pushState' : 'replaceState'](null, '', `${location.pathname}${q ? `?${q}` : ''}`);
  } catch {
    /* no address to keep it in */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useParam(key: string): string | null {
  const read = () => new URLSearchParams(location.search).get(key);
  const [value, setValue] = useState(read);
  useEffect(() => {
    const update = () => setValue(new URLSearchParams(location.search).get(key));
    window.addEventListener('popstate', update);
    window.addEventListener(EVENT, update);
    return () => {
      window.removeEventListener('popstate', update);
      window.removeEventListener(EVENT, update);
    };
  }, [key]);
  return value;
}

/** A game handed to the Analysis tab straight off the line, before the Vault has it under an id. */
let handed: VaultGame | null = null;
export const handedGame = () => handed;

/** Opens a game in the Analysis tab: by its Vault id, or the game itself when it has none yet; `south` the seat seen from (the first leader unless told). */
export function openGame(game: string | VaultGame, south = 0): void {
  handed = typeof game === 'string' ? null : game;
  setParams({ tab: 'analysis', game: typeof game === 'string' ? game : null, move: null, south: south ? String(south) : null }, true);
}
