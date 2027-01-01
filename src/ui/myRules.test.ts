// SPDX-License-Identifier: AGPL-3.0-or-later
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadMyRules, saveMyRules } from './myRules';

const KEY = 'whimsy-whist:my-rules:v1';

describe('my house rules', () => {
  let kept: Map<string, string>;
  beforeEach(() => {
    kept = new Map();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
    return () => vi.unstubAllGlobals();
  });

  it('are the usual ones until you change some, and each game has its own', () => {
    expect(loadMyRules('hearts')).toEqual({});
    saveMyRules('hearts', { to: 100, jack: true });
    expect(loadMyRules('hearts')).toEqual({ to: 100 });
    expect(loadMyRules('spades')).toEqual({});
    saveMyRules('spades', { to: 500 });
    expect(loadMyRules('hearts')).toEqual({ to: 100 });
  });

  it('go back to the usual when a rule does, and never keep the pace', () => {
    saveMyRules('hearts', { to: 100 });
    saveMyRules('hearts', { to: 50, pace: 'fast' });
    expect(JSON.parse(kept.get(KEY)!)).toEqual({ hearts: {} });
  });

  it('read nothing they do not know: another build’s rule, a choice no longer offered, somebody else’s data', () => {
    kept.set(KEY, JSON.stringify({ hearts: { to: 51, jack: false, moon: 'blue' }, spades: { to: 200 } }));
    expect(loadMyRules('hearts')).toEqual({ jack: false });
    expect(loadMyRules('spades')).toEqual({});
    for (const junk of ['null', '3', '{"hearts":7}', 'not json']) {
      kept.set(KEY, junk);
      expect(loadMyRules('hearts')).toEqual({});
    }
  });

  it('do without storage', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('locked'); }, setItem: () => { throw new Error('locked'); } });
    expect(() => saveMyRules('hearts', { to: 100 })).not.toThrow();
    expect(loadMyRules('hearts')).toEqual({});
  });
});
