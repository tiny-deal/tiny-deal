// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Has a newer build shipped since this tab loaded? The build writes `version.json` beside index.html, uncached
 * (vite.config.ts; the deploy uploads it with no-cache). This asks for it when the tab comes back into view and
 * every few minutes while it is open, and says so once the version differs, so the gear can offer a refresh.
 * Refreshing is always safe: a solo game resumes from its save and a room from the server. A local build ('dev')
 * never asks. Like every side feature, it can never take the game down: a failed fetch is simply no news.
 */
import { useSyncExternalStore } from 'react';
import { APP_VERSION } from '../version';

const EVERY_MS = 5 * 60_000;
let newer = false;
let started = false;
const listeners = new Set<() => void>();

async function check(): Promise<void> {
  if (newer || APP_VERSION === 'dev') return;
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const { version } = (await res.json()) as { version?: unknown };
    if (typeof version === 'string' && version !== APP_VERSION) {
      newer = true;
      for (const l of listeners) l();
    }
  } catch {
    // Offline, or the file is missing: no news.
  }
}

function start(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.setInterval(() => void check(), EVERY_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void check();
  });
  void check();
}

function subscribe(l: () => void): () => void {
  start();
  listeners.add(l);
  return () => listeners.delete(l);
}

/** True once a newer build than this tab's has shipped. */
export function useUpdate(): boolean {
  return useSyncExternalStore(subscribe, () => newer, () => false);
}

/** Load the newer build. */
export function refreshToUpdate(): void {
  location.reload();
}
