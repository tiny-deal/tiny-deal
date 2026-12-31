// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Where this page is (phase F): the home address, `/`, opens the splash (Splash.tsx), unless it carries a table, a
 * deal or a scene. Read once, as the app starts: leaving the splash is always a navigation.
 */
import { STAGE } from './stage';

/** This page's path in the site, without its slashes at either end. */
export function pathHere(): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  const path = location.pathname.startsWith(base) ? location.pathname.slice(base.length) : location.pathname;
  return path.replace(/^\/+|\/+$/g, '');
}

export const pathIs = (name: string): boolean => pathHere() === name;

function atHome(): boolean {
  try {
    if (!pathIs('')) return false;
    const q = new URLSearchParams(location.search);
    return !q.has('room') && !q.has('table') && !q.has('seed') && STAGE === null;
  } catch {
    return false;
  }
}

/** This page is the splash. Nothing is played or recorded on it, so the privacy notice waits for the first table. */
export const AT_HOME: boolean = atHome();
