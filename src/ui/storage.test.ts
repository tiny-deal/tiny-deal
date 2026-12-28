// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A saved table is read at the boundary (docs/design.md, the owner,
 * 2026-10-14): a stored Random or Chart loads as Medium, and what is stored
 * is left as it was.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from './storage';

function withStorage(saved: unknown): () => string {
  const data = new Map<string, string>([['k', JSON.stringify(saved)]]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  });
  return () => data.get('k')!;
}

afterEach(() => vi.unstubAllGlobals());

describe('a saved session', () => {
  const store = sessionStore('k', 3, () => ({}));

  it('loads a stored Chart or Random as Medium, seat by seat', () => {
    const raw = withStorage({ seed: 1, dealer: 0, actions: [], difficulty: 'chart', levels: [null, 'random', 'hard'], tally: [] });
    const before = raw();
    const s = store.load()!;
    expect(s.difficulty).toBe('medium');
    expect(s.levels).toEqual([null, 'medium', 'hard']);
    expect(raw()).toBe(before);
  });

  it('keeps Easy, Medium and Hard as they are', () => {
    withStorage({ seed: 1, dealer: 0, actions: [], difficulty: 'easy', levels: ['hard', null, 'easy'], tally: [] });
    const s = store.load()!;
    expect(s.difficulty).toBe('easy');
    expect(s.levels).toEqual(['hard', null, 'easy']);
  });

  it('still refuses a level that was never one', () => {
    withStorage({ seed: 1, dealer: 0, actions: [], difficulty: 'grandmaster', tally: [] });
    expect(store.load()).toBeNull();
  });
});
