// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { gameLabel, gameOfArgs, nameOf, participantsOf, projectHours, runGame, signed, stateOf, withLive, type Digest, type LiveStatus, type Run } from './digest';

const run = (over: Partial<Run>): Run => ({
  id: '20261010-000000-1', at: '2026-10-10T00:00:00Z', script: 'league', command: 'table', args: 'table a b --pairs 100', game: 'german-whist', shards: 10, commit: 'abc',
  state: 'done', jobs: null, purpose: null, entry: null, participants: ['a', 'b'], games: 400, vcpuHours: 10, minutes: 20, ratings: null, final: true, ...over,
});
type Jobs = LiveStatus['runs'][number]['jobs'];
const job = (name: string, status: string, summary: Record<string, number> | null = null): Jobs[number] => ({ name, status, summary, size: null, createdAt: 0, stoppedAt: 60_000 });

describe('the lab dashboard', () => {
  it('reads a run’s state from its jobs', () => {
    expect(stateOf([job('league-x', 'RUNNING', { SUCCEEDED: 3, RUNNING: 2, RUNNABLE: 5 })], true)).toMatchObject({ state: 'running', jobs: { succeeded: 3, running: 2, pending: 5, failed: 0 } });
    expect(stateOf([job('league-x', 'RUNNABLE', { RUNNABLE: 10 })], true).state).toBe('queued');
    // The shards are done but the merge has not started: still running.
    expect(stateOf([job('league-x', 'SUCCEEDED', { SUCCEEDED: 10 })], true).state).toBe('running');
    expect(stateOf([job('league-x', 'SUCCEEDED', { SUCCEEDED: 10 }), job('league-x-merge', 'SUCCEEDED')], true)).toMatchObject({ state: 'done', minutes: 1 });
    expect(stateOf([job('eval-lab-x', 'SUCCEEDED', { SUCCEEDED: 10 })], false).state).toBe('unmerged');
    expect(stateOf([job('league-x', 'FAILED', { SUCCEEDED: 7, FAILED: 3 })], true).state).toBe('failed');
  });

  it('lays the live status over the digest, never over a final run', () => {
    const digest = [run({ id: 'r1' }), run({ id: 'r2', state: 'running', final: false, vcpuHours: null })];
    const live: LiveStatus = {
      at: '',
      runs: [
        { id: 'r3', meta: { script: 'league', args: 'gauntlet a b c --pairs 50', shards: 4, merge: 'merge', commit: 'def', at: '2026-10-10T01:00:00Z' }, jobs: [job('league-r3', 'RUNNABLE', { RUNNABLE: 4 })] },
        { id: 'r2', meta: { script: 'league', args: 'table a b', shards: 10, merge: 'merge', commit: 'abc', at: '' }, jobs: [job('league-r2', 'SUCCEEDED', { SUCCEEDED: 10 }), job('league-r2-merge', 'SUCCEEDED')] },
        { id: 'r1', meta: { script: 'league', args: 'table a b', shards: 10, merge: 'merge', commit: 'abc', at: '' }, jobs: [job('league-r1', 'RUNNING', { RUNNING: 10 })] },
      ],
    };
    const out = withLive(digest, live);
    expect(out.map((r) => [r.id, r.state])).toEqual([['r3', 'queued'], ['r2', 'done'], ['r1', 'done']]);
    expect(out[0]!.participants).toEqual(['a', 'b', 'c']);
    expect(withLive(digest, null)).toEqual([...digest].reverse());
  });

  it('projects a run’s hours from a finished one like it', () => {
    const done = run({ id: 'r1', args: 'table a b c --pairs 100', participants: ['a', 'b', 'c'], vcpuHours: 30 });
    const next = run({ id: 'r2', args: 'table a b c --pairs 200', participants: ['a', 'b', 'c'], vcpuHours: null, final: false, state: 'queued' });
    expect(projectHours(next, [done, next])).toBeCloseTo(60);
    expect(projectHours(run({ id: 'r3', command: 'trickgames', script: 'eval-lab', final: false, vcpuHours: null }), [done])).toBeNull();
  });

  it('names a command’s agents, and signs ratings', () => {
    expect(participantsOf('league', 'table a b --pairs 160 --anchor x=0 c')).toEqual(['a', 'b', 'c']);
    expect(participantsOf('eval-lab', 'trickgames --games 10')).toEqual([]);
    expect([signed(5), signed(-5), signed(0)]).toEqual(['+5', '−5', '0']);
  });

  it('reads a run’s game from its arguments, German Whist unless told', () => {
    expect(gameOfArgs('table hard@1 medium@1 --pairs 100')).toBe('german-whist');
    expect(gameOfArgs('table elnet@1 hard@1 --game euchre --pairs 500 --seed 1 --anchor hard@1=0')).toBe('euchre');
    expect(gameOfArgs('--game euchre table a b')).toBe('euchre');
    expect(runGame({ args: 'table a b --game euchre' })).toBe('euchre');
    expect(runGame({ game: 'german-whist', args: 'table a b --game euchre' })).toBe('german-whist');
    expect([gameLabel('german-whist'), gameLabel('euchre'), gameLabel('hearts'), gameLabel('hearts-standard'), gameLabel('schnapsen')]).toEqual(['German Whist', 'Euchre', 'Hearts', 'Hearts (standard rules)', 'schnapsen']);
    expect(gameOfArgs('table hard@1 --game hearts-standard --pairs 5')).toBe('hearts-standard');
  });

  it('gives a run seen only live its game, and projects hours from runs of the same game', () => {
    const live: LiveStatus = { at: '', runs: [{ id: 'r9', meta: { script: 'league', args: 'table a b --game euchre --pairs 50', shards: 4, merge: 'merge', commit: 'x', at: '2026-10-12T00:00:00Z' }, jobs: [job('league-r9', 'RUNNABLE', { RUNNABLE: 4 })] }] };
    expect(withLive([], live)[0]!.game).toBe('euchre');
    const whist = run({ id: 'r1', vcpuHours: 30 });
    const euchre = run({ id: 'r2', game: 'euchre', args: 'table a b --game euchre --pairs 100', vcpuHours: 90 });
    const next = (game: string) => run({ id: 'r3', game, args: `table a b --pairs 100${game === 'euchre' ? ' --game euchre' : ''}`, vcpuHours: null, final: false, state: 'queued' });
    expect(projectHours(next('euchre'), [whist, euchre])).toBeCloseTo(90);
    expect(projectHours(next('german-whist'), [whist, euchre])).toBeCloseTo(30);
  });

  it('names an engine within its game, since an id like hard@1 is a player in each', () => {
    const digest = { engines: [{ id: 'hard@1', game: 'german-whist', name: 'Bare-Medium-1' }, { id: 'hard@1', game: 'euchre', name: 'hard@1' }, { id: 'old@1', name: 'Old-1' }] } as unknown as Digest;
    expect(nameOf(digest, 'hard@1')).toBe('Bare-Medium-1');
    expect(nameOf(digest, 'hard@1', 'euchre')).toBe('hard@1');
    expect(nameOf(digest, 'old@1')).toBe('Old-1');
    expect(nameOf(digest, 'elnet@1', 'euchre')).toBe('elnet@1');
  });
});
