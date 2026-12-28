// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What each engine on Ninety-Nine's roster is (src/league/ninetyNine.ts): the same scheme as German Whist's
 * (taxonomy.ts), Search(Eval), in a file of its own because ids repeat between games (`hard@1` is a different player
 * in each).
 *
 * Pure data, imported by the lab's digest. An id this file does not know (a new agent, not yet classified) gets a
 * fallback row rather than an error, so a new agent can never take the digest down; taxonomyNinetyNine.test.ts holds
 * every roster id to an entry of its own, so it is classified when it is added all the same.
 */
import { notation, type Taxonomy } from './taxonomy';

const row = (kind: Taxonomy['kind'], search: string, evaluation: string, scoring: Taxonomy['scoring'], variant?: string): Taxonomy => ({ kind, search, evaluation, scoring, ...(variant ? { variant } : {}) });

/** Ninety-Nine's roster, by id. */
const ROWS: Record<string, Taxonomy> = {
  'random@1': row('engine', 'Bare', 'Random', 'Rules'),
  'chart@1': row('engine', 'Bare', 'Chart', 'Rules'),
  'easy@1': row('engine', 'Bare', 'Heuristic', 'Rules', 'static-count bid, noisy'),
  'medium@1': row('engine', 'PIMC', 'Heuristic playouts', 'Rules', '8 deals a bid, 10 a card'),
  'hard@1': row('engine', 'PIMC', 'Heuristic playouts', 'Rules', '20 deals a bid, 28 a card, declares'),
  'hard@3': row('engine', 'PIMC', 'Value network', 'Rules', 'hard@2, each deal judged ¼ by the value network, ¾ by a playout'),
  'hard@2': row('engine', 'PIMC', 'Policy playouts', 'Rules', 'nsearch: coherent, own points, 256 worlds, declares at 0.60, reveals at 0.85'),
  'engine@1': row('engine', 'PIMC', 'Policy playouts', 'Rules', "the shared engine at Ninety-Nine's Hard preset: hard@2 re-expressed"),
  'medium@2': row('engine', 'PIMC', 'Policy playouts', 'Rules', "the shared engine at Ninety-Nine's Medium preset: 24 deals a card, bids from 16 then 64, bids taken as 3, declares at 0.80, never reveals, slips 3"),
  'easy@2': row('engine', 'PIMC', 'Policy playouts', 'Rules', "the shared engine at Ninety-Nine's Easy preset: 8 deals a card and a bid, bids taken as 3, never declares or reveals, slips 4"),
  'hard@2+oldbid': row('engine', 'PIMC', 'Policy playouts', 'Rules', "hard@2, hard@1's bids"),
  'hard@2-coh': row('engine', 'PIMC', 'Policy playouts', 'Rules', 'hard@2, bids taken as 3'),
  'hard@2-decl': row('engine', 'PIMC', 'Policy playouts', 'Rules', 'hard@2, never offers'),
  'hard@2-rev': row('engine', 'PIMC', 'Policy playouts', 'Rules', 'hard@2, never reveals'),
  'hard@2+m05': row('engine', 'PIMC', 'Policy playouts', 'Rules', 'hard@2, match equity ×0.5'),
  'hard@2+heavy': row('engine', 'PIMC', 'Policy playouts', 'Rules', 'hard@2, 1,024 worlds, four times the bid deals'),
  'hard@2+val': row('engine', 'PIMC', 'Value network', 'Rules', 'hard@2, the value network after the trick'),
  'hard@2+val05': row('engine', 'PIMC', 'Value network', 'Rules', 'hard@2, half value network, half playout'),
  'hard@2+val+w64': row('engine', 'PIMC', 'Value network', 'Rules', 'hard@2, the value network, 64 worlds'),
  'hard@2+val025': row('engine', 'PIMC', 'Value network', 'Rules', 'hard@2, a quarter value network, three quarters playout'),
  'hard@2+val075': row('engine', 'PIMC', 'Value network', 'Rules', 'hard@2, three quarters value network, a quarter playout'),
  'hard@2+val05+w128': row('engine', 'PIMC', 'Value network', 'Rules', 'hard@2, half value network, half playout, 128 worlds'),
  'hard@2+vb': row('engine', 'PIMC', 'Policy playouts', 'Rules', "hard@2, the value network judging the bid's later rounds"),
  'hard@2+val+vb': row('engine', 'PIMC', 'Value network', 'Rules', 'hard@2, the value network for cards and bids'),
  'hard@2+val+vb+w64': row('engine', 'PIMC', 'Value network', 'Rules', 'hard@2, the value network for cards (64 worlds) and bids'),
  'hard@1+coherent': row('engine', 'PIMC', 'Heuristic playouts', 'Rules', 'hard@1, coherent deals'),
  'hard@1/sees-bids': { ...row('engine', 'PIMC', 'Heuristic playouts', 'Rules', 'hard@1'), sees: 'every bid' },
  'nsearch@0': row('engine', 'PIMC', 'Policy playouts', 'Solve', 'coherent, inference, relative, max-n end'),
  'nsearch@0-inf': row('engine', 'PIMC', 'Policy playouts', 'Solve', 'coherent, relative, max-n end'),
  'nsearch@0-coh': row('engine', 'PIMC', 'Policy playouts', 'Solve', 'bids taken as 3, relative, max-n end'),
  'nsearch@0+hit': row('engine', 'PIMC', 'Policy playouts', 'Rules', 'coherent, inference, hit rate'),
  'nsearch@0+points': row('engine', 'PIMC', 'Policy playouts', 'Rules', 'coherent, inference, own points'),
  'nsearch@0-end': row('engine', 'PIMC', 'Policy playouts', 'Rules', 'coherent, inference, relative'),
  'nsearch@0+e4': row('engine', 'PIMC', 'Policy playouts', 'Solve', 'max-n over four tricks'),
  'nsearch@0+w64': row('engine', 'PIMC', 'Policy playouts', 'Solve', '64 worlds'),
  'nsearch@0-decl': row('engine', 'PIMC', 'Policy playouts', 'Solve', 'never offers'),
  'nsearch@0+d80': row('engine', 'PIMC', 'Policy playouts', 'Solve', 'declares at 0.80'),
  'nsearch@0+d90': row('engine', 'PIMC', 'Policy playouts', 'Solve', 'declares at 0.90'),
  'nsearch@0+bidinf': row('engine', 'PIMC', 'Policy playouts', 'Solve', 'set-aside inference only'),
  'nsearch@0+soft': row('engine', 'PIMC', 'Policy playouts', 'Solve', 'softer inference'),
  ...Object.fromEntries(
    (
      [
        ['+hit', 'Rules', 'hit rate'],
        ['+points', 'Rules', 'own points'],
        ['-end', 'Rules', 'no exact end'],
        ['+w64', 'Solve', '64 worlds'],
        ['+oldbid', 'Solve', "hard@1's bids"],
        ['-decl', 'Solve', 'never offers'],
        ['+d80', 'Solve', 'declares at 0.80'],
        ['+d90', 'Solve', 'declares at 0.90'],
        ['-rev', 'Solve', 'never reveals'],
        ['+spoil', 'Solve', 'spoiling playouts'],
        ['+m05', 'Solve', 'match equity ×0.5'],
        ['+m1', 'Solve', 'match equity ×1'],
        ['+m2', 'Solve', 'match equity ×2'],
      ] as const
    ).map(([k, scoring, v]) => [`nsearch@0-inf${k}`, row('engine', 'PIMC', 'Policy playouts', scoring, `no inference, ${v}`)]),
  ),
  'nsearch@1': row('engine', 'PIMC', 'Policy playouts', 'Rules', 'coherent, own points, 64 worlds, declares at 0.80'),
  ...Object.fromEntries(
    (
      [
        ['+d70', 'Rules', 'declares at 0.70'],
        ['+d60', 'Rules', 'declares at 0.60'],
        ['+r90', 'Rules', 'reveals at 0.90'],
        ['+rel', 'Rules', 'relative score'],
        ['+end', 'Solve', 'max-n end'],
        ['+m05', 'Rules', 'match equity ×0.5'],
        ['+m1', 'Rules', 'match equity ×1'],
        ['+spoil', 'Rules', 'spoiling playouts'],
        ['+bid2x', 'Rules', 'twice the bid deals'],
        ['+w128', 'Rules', '128 worlds'],
        ['+w256', 'Rules', '256 worlds'],
        ['+nb8', 'Rules', 'bid network proposes 8'],
        ['+nb16', 'Rules', 'bid network proposes 16'],
        ['+nb1', 'Rules', "bid network's set-aside"],
        ['+np16', 'Rules', 'network playouts, 16 worlds'],
        ['+np32', 'Rules', 'network playouts, 32 worlds'],
        ['+nb8+np16', 'Rules', 'bid network proposes 8, network playouts'],
      ] as const
    ).map(([k, scoring, v]) => [`nsearch@1${k}`, row('engine', 'PIMC', v.includes('network playouts') ? 'Network playouts' : 'Policy playouts', scoring, `nsearch@1, ${v}`)]),
  ),
  'nsearch@2': row('engine', 'PIMC', 'Policy playouts', 'Rules', 'coherent, own points, 256 worlds, declares at 0.60, reveals at 0.90'),
  ...Object.fromEntries(
    (
      [
        ['+d50', 'Rules', 'declares at 0.50'],
        ['+d55', 'Rules', 'declares at 0.55'],
        ['+d65', 'Rules', 'declares at 0.65'],
        ['+d80', 'Rules', 'declares at 0.80'],
        ['+r85', 'Rules', 'reveals at 0.85'],
        ['+r80', 'Rules', 'reveals at 0.80'],
        ['+bid4x', 'Rules', 'four times the bid deals'],
        ['+w512', 'Rules', '512 worlds'],
        ['+end', 'Solve', 'max-n end'],
      ] as const
    ).map(([k, scoring, v]) => [`nsearch@2${k}`, row('engine', 'PIMC', 'Policy playouts', scoring, `nsearch@2, ${v}`)]),
  ),
  'nnet@1': row('engine', 'Bare', 'Network', 'Rules', 'iteration 1, offers as nsearch@1'),
  'hard@1/sees-all': { ...row('engine', 'PIMC', 'Heuristic playouts', 'Rules', 'hard@1'), sees: 'every hand and bid' },
};

/** Whether this file classifies the id itself (rather than the fallback). */
export const ninetyNineKnown = (id: string): boolean => id in ROWS;

/** What a Ninety-Nine engine is; an unknown id is an engine of unknown search and evaluation. */
export function taxonomyNinetyNine(id: string): Taxonomy {
  return ROWS[id] ?? row('engine', 'unknown', 'unknown', 'Rules');
}

/** The algorithm in the owner's notation; an unknown id's is the id. */
export function notationNinetyNine(id: string): string {
  return ninetyNineKnown(id) ? notation(ROWS[id]!) : id;
}
