// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A browser that belongs to someone working on the game (`?tester`, Tester.tsx): its visits are not counted, and its
 * games stay in the records, linked by Keep stats as anyone's may be. Kept apart from the privacy levels, since
 * Private would keep it out of the visits by losing its games too. Nothing about it is sent.
 */
const KEY = 'whimsy-whist:tester:v1';

export function isTester(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function setTester(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    // No storage: nothing is kept, and nothing is counted under a note that can't be kept either.
  }
}

/**
 * What a Keep-stats ID is called outside this browser: the start of the hash the records keep it by (src/rooms/ids.ts).
 * It finds that ID's games for whoever can read the records, and can't be turned back into the ID or act as it.
 */
export async function deviceCode(id: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id)));
  return [...digest.slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('').replace(/(.{4})(?!$)/g, '$1-');
}
