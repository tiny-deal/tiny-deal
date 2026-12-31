// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The usage dashboard's numbers (docs/lab-dashboard.md, Usage; ADR 0019), made when the page asks, from the records and
 * the visit totals, which are one table. Nothing is written anywhere: they are held in this function's memory for a few
 * minutes, so a game its player deletes or unlinks is gone the next time they are made.
 */
import { handsOf, namesOf, numbered, rulesOf, strengthNumbers, usageOf, type PulledRecord } from '../league/usage';
import type { StoredRecord } from '../rooms/records';
import { usageProblems } from '../ui/lab/privacy';
import type { Usage } from '../ui/lab/usage';

/** One item of the records table, whichever kind it is. */
export type Item = { pk: string; sk: string } & Record<string, unknown>;

export interface UsageSource {
  /** Every item in the records table. */
  everything(): Promise<Item[]>;
  /** Which of the owner's own browsers a Keep-stats hash is, or -1. */
  mine(hash: string): number;
  /** What the strength dashboard's row for a player in a game is found by: scripts/records-pull.mjs's `refOf`. */
  ref(hash: string, game: string): string;
  /** The name the owner has given a player, by their Keep-stats hash. */
  nameOf?(hash: string): string | undefined;
}

/** Made again at most this often, however many pages ask. */
const FRESH_MS = 5 * 60_000;

export function usageNow({ everything, mine, ref, nameOf = () => undefined }: UsageSource): (now: number) => Promise<Usage> {
  // Counting a game's hands plays it through, so a game that hasn't changed is counted once.
  let counted = new Map<string, { moves: number; hands: number; rules: string[] }>();
  let latest: { at: number; usage: Promise<Usage> } | null = null;

  const make = async (now: number): Promise<Usage> => {
    const records: PulledRecord[] = [];
    const visits: Record<string, Record<string, number>> = {};
    for (const { pk, sk, ...rest } of await everything()) {
      if (pk === 'visits#prod') visits[sk] = rest as Record<string, number>;
      if (!pk.startsWith('rec#')) continue;
      const r = rest as unknown as StoredRecord;
      records.push({
        ...r,
        result: { score: [...r.result.score], winner: r.result.winner },
        actions: [...r.actions],
        seats: r.seats.map((s): PulledRecord['seats'][number] => {
          if (s.kind === 'ai') return s;
          if (!s.playerHash) return { kind: 'human' };
          const own = mine(s.playerHash);
          return own >= 0 ? { kind: 'human', player: 'me', own: { code: own, player: s.playerHash } } : { kind: 'human', player: s.playerHash, ref: ref(s.playerHash, r.game) };
        }),
      });
    }
    const next: typeof counted = new Map();
    for (const r of records) {
      const had = counted.get(r.id);
      next.set(r.id, had?.moves === r.actions.length ? had : { moves: r.actions.length, hands: handsOf(r), rules: rulesOf(r) });
    }
    counted = next;
    const usage = usageOf(records, visits, new Date(now).toISOString(), (r) => next.get(r.id)!.hands, (r) => next.get(r.id)!.rules);
    usage.strength = strengthNumbers(records);
    usage.names = namesOf(numbered(records), nameOf);
    const problems = usageProblems(usage);
    if (problems.length) throw new Error(`usage refused: ${problems.slice(0, 5).join('; ')}`);
    return usage;
  };

  return (now) => {
    if (!latest || now - latest.at >= FRESH_MS) {
      const made = { at: now, usage: make(now) };
      latest = made;
      made.usage.catch(() => {
        if (latest === made) latest = null;
      });
    }
    return latest.usage;
  };
}
