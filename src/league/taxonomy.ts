// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What each engine on German Whist's roster is (docs/league.md, engines and
 * alloys; the owner's ruling, 2026-10-10).
 *
 * An **engine** is an end-to-end implementation of one algorithm: for us so
 * far, one search over one evaluation, from the owner's base toolkit
 * (Search(Eval): Bare, PIMC(n, E), ISMCTS(E; …), MO-ISMCTS(E; …); E one of
 * Count, BlindCount, Playout(P), Solve…). An **alloy** adjusts the search or
 * the evaluation along the way, at a fixed move or by some other criterion:
 * Hard v4 is PIMC(32, Count) → PIMC(16, Solve) @12. Alloys are a higher
 * level of synthesis, and are sometimes left out when the base toolkit is
 * measured.
 *
 * Solving the scoring phase once the stock is gone is not what makes an
 * alloy: the game is decided at the end of building (the owner's rule), so
 * that is the engine's `scoring`, beside its building algorithm.
 *
 * Pure data, imported by the lab's digest. taxonomy.test.ts holds every
 * roster id to having an entry here, so a new engine is classified when it
 * is added.
 */

export type EngineKind = 'engine' | 'alloy';

export interface Taxonomy {
  kind: EngineKind;
  /** The building search, in the owner's naming; an alloy's is its first part's. */
  search: string;
  /** The building evaluation (or policy, for Bare); an alloy's is its first part's. */
  evaluation: string;
  /** An alloy's parts in order, and when it switches between them. */
  parts?: readonly string[];
  switchAt?: string;
  /** The scoring phase: solved exactly, or played by the policy's own rules. */
  scoring: 'Solve' | 'Rules';
  /** The engine's settings beyond Search(Eval), in a few words. */
  variant?: string;
  /** An oracle (privileged): what it sees that a player cannot. */
  sees?: string;
}

type Row = [kind: EngineKind, search: string, evaluation: string, scoring: 'Solve' | 'Rules', more?: Partial<Taxonomy>];
const E = (search: string, evaluation: string, more: Partial<Taxonomy> = {}, scoring: 'Solve' | 'Rules' = 'Solve'): Row => ['engine', search, evaluation, scoring, more];
/** An alloy: its search and evaluation are its first part's, read from the notation ("PIMC(32, Count)"). */
const A = (parts: string[], switchAt: string, more: Partial<Taxonomy> = {}): Row => {
  const m = /^([A-Za-z]+)\((.*)\)$/.exec(parts[0]!);
  const evaluation = (m?.[2] ?? '').replace(/^\d+, /, '').replace(/;.*$/, '');
  return ['alloy', m?.[1] ?? parts[0]!, evaluation, 'Solve', { parts, switchAt, ...more }];
};
const END = (k: number) => `last ${k} trick${k > 1 ? 's' : ''}`;

const SETTLED = 'PIMC(32, Playout(Medium))';

/** German Whist's roster (src/league/whist.ts), by id. Oracles are their base engine plus what they see. */
const ROWS: Record<string, Row> = {
  // Bare: no search; the policy picks the card.
  'random@1': E('Bare', 'Random', {}, 'Rules'),
  'chart@1': E('Bare', 'Chart', {}, 'Rules'),
  'easy@1': E('Bare', 'Medium', { variant: '30% random cards' }, 'Rules'),
  'medium@1': E('Bare', 'Medium', {}, 'Rules'),
  'medium@1+solved': E('Bare', 'Medium', { variant: 'card prices from the solver' }, 'Rules'),
  'medium@1+spsa': E('Bare', 'Medium', { variant: 'card prices tuned by SPSA' }, 'Rules'),
  'medium@1+spsa16': E('Bare', 'Medium', { variant: 'one price table, SPSA 16k steps' }, 'Rules'),
  'medium@1+split': E('Bare', 'Medium', { variant: 'acquiring and spending priced apart' }, 'Rules'),
  'hard@1': E('Bare', 'Medium'),
  'hard@1+spsa': E('Bare', 'Medium', { variant: 'SPSA prices' }),
  'bare/chart': E('Bare', 'Chart'),
  'bare/blind': E('Bare', 'BlindCount', { variant: 'a one-trick look-ahead' }),
  'blindcount@2/bare': E('Bare', 'BlindCount2', { variant: 'a one-trick look-ahead' }),

  // PIMC over Medium's playouts: Hard v2 and its workshop.
  'hard@2': E('PIMC', 'Playout(Medium)', { variant: '16 worlds' }),
  'hard@2+reads': E('PIMC', 'Playout(Medium)', { variant: '16 worlds, void reads' }),
  'hard@2+playout': E('PIMC', 'Playout(Medium)', { variant: '16 worlds, clairvoyant playouts' }),
  'hard@2+both': E('PIMC', 'Playout(Medium)', { variant: '16 worlds, reads, clairvoyant playouts' }),
  'hard@2+w32': E('PIMC', 'Playout(Medium)', { variant: '32 worlds' }),
  'hard@2+margin': E('PIMC', 'Playout(Medium)', { variant: '16 worlds, ties broken on tricks' }),
  'hard@2+touching': E('PIMC', 'Playout(Medium)', { variant: '16 worlds, touching cards' }),
  'hard@2+prune': E('PIMC', 'Playout(Medium)', { variant: '16 worlds, pruning' }),
  'hard@2+lean32': E('PIMC', 'Playout(Medium)', { variant: '32 worlds, touching, prune' }),
  'hard@2+full': E('PIMC', 'Playout(Medium)', { variant: '32 worlds, touching, prune, margin, reads' }),
  'hard@2+full-reads': E('PIMC', 'Playout(Medium)', { variant: '32 worlds, touching, prune, margin' }),
  'hard@2+full+w64': E('PIMC', 'Playout(Medium)', { variant: '64 worlds, touching, prune, margin, reads' }),
  'hard@2+full+playout': E('PIMC', 'Playout(Medium)', { variant: 'full, clairvoyant playouts' }),
  'hard@2+settled': E('PIMC', 'Playout(Medium)', { variant: '32 worlds, touching, prune, reads (settled)' }),
  'hard@2+settled+spsa': E('PIMC', 'Playout(Medium)', { variant: 'settled, SPSA prices in the playouts' }),
  'pimc/chart': E('PIMC', 'Playout(Chart)', { variant: 'settled' }),
  'pimc/blind': E('PIMC', 'Playout(BlindCount)', { variant: 'settled' }),

  // PIMC over the count.
  count: E('PIMC', 'Count', { variant: '32 worlds' }),
  'count-rich': E('PIMC', 'Count (rich)', { variant: '32 worlds' }),
  'count+w16': E('PIMC', 'Count', { variant: '16 worlds' }),
  'count+w64': E('PIMC', 'Count', { variant: '64 worlds' }),
  'count+w128': E('PIMC', 'Count', { variant: '128 worlds' }),
  'count+d2': E('PIMC', 'Count, 2 tricks on', { variant: 'each deal played on 2 tricks by the count first' }),
  'count+d3': E('PIMC', 'Count, 3 tricks on', { variant: 'each deal played on 3 tricks by the count first' }),
  'count+d4': E('PIMC', 'Count, 4 tricks on', { variant: 'each deal played on 4 tricks by the count first' }),
  'count+d5': E('PIMC', 'Count, 5 tricks on', { variant: 'each deal played on 5 tricks by the count first' }),
  'count+playout': E('PIMC', 'Playout(Count), open', { variant: 'played out to the end of building, seeing the imagined deal' }),
  'count@2/pimc': E('PIMC', 'Count2'),
  'blindcount/pimc': E('PIMC', 'BlindCount'),
  'blindcount@2/pimc': E('PIMC', 'BlindCount2'),

  // ISMCTS, one tree or one per player.
  ismcts: E('ISMCTS', 'Count', { variant: '2000, 0.7' }),
  'ismcts/medium': E('ISMCTS', 'Playout(Medium)', { variant: '2000, 0.7' }),
  'ismcts/chart': E('ISMCTS', 'Playout(Chart)', { variant: '2000, 0.7' }),
  'ismcts/blind': E('ISMCTS', 'Playout(BlindCount)', { variant: '2000, 0.7' }),
  'blindcount/ismcts': E('ISMCTS', 'BlindCount', { variant: '2000, 0.7' }),
  'mo-ismcts': E('MOISMCTS', 'Count', { variant: '2000, 0.7' }),
  'mo-ismcts/medium': E('MOISMCTS', 'Playout(Medium)', { variant: '2000, 0.7' }),
  'mo-ismcts/chart': E('MOISMCTS', 'Playout(Chart)', { variant: '2000, 0.7' }),
  'mo-ismcts/blind': E('MOISMCTS', 'Playout(BlindCount)', { variant: '2000, 0.7' }),
  'blindcount/mo-ismcts': E('MOISMCTS', 'BlindCount', { variant: '2000, 0.7' }),
  'blindcount@2/mo-ismcts': E('MOISMCTS', 'BlindCount2', { variant: '2000, 0.7' }),
  'count@2/mo-ismcts': E('MOISMCTS', 'Count2', { variant: '2000, 0.7' }),
  'solvenow/pimc': E('PIMC', 'SolveNow', { variant: '32 worlds' }),
  'solvenow/mo-ismcts': E('MOISMCTS', 'SolveNow', { variant: '2000, 0.7' }),
  'solvenow/mo-ismcts+c28': E('MOISMCTS', 'SolveNow', { variant: '2000, 0.28' }),
  'solvenow@2/mo-ismcts': E('MOISMCTS', 'SolveNow2', { variant: '2000, 0.7' }),
  'mecha-blind/medium': E('Mecha', 'Playout(Medium)', { variant: 'MOISMCTS 2000, 0.7; root seeded by BlindCount, 60 visits' }),
  'mecha-count2/medium': E('Mecha', 'Playout(Medium)', { variant: 'MOISMCTS 2000, 0.7; root seeded by PIMC-Count2, 60 visits' }),
  'mecha-count2/blindcount': E('Mecha', 'BlindCount', { variant: 'MOISMCTS 2000, 0.7; root seeded by PIMC-Count2, 60 visits' }),
  'solvenow/pimc+w64': E('PIMC', 'SolveNow', { variant: '64 worlds' }),
  'solvenow/pimc+w128': E('PIMC', 'SolveNow', { variant: '128 worlds' }),
  'solvenow@2/pimc': E('PIMC', 'SolveNow2', { variant: '32 worlds' }),
  'gnet@1': E('Bare', 'GNet', { variant: '256 × 256, distilled from Hard v6' }),
  'gnet-s@1': E('Bare', 'GNet', { variant: '128 × 128, distilled from Hard v6' }),
  'gnet@1L': E('Bare', 'GNet', { variant: '512 × 256, 14 epochs, distilled from Hard v6' }),
  'gnet@2XL': E('Bare', 'GNet', { variant: '512 × 512 × 256, distilled from Hard v6, 2M records' }),

  // The app's Easy and Medium (plan 19, turn 3): the shared engine at its lighter presets.
  'medium@2': E('PIMC', 'Count', { variant: 'the shared engine at the Medium preset: 8 deals, slips 0.02, the second half by the rules' }, 'Rules'),
  'easy@2': E('PIMC', 'Count', { variant: 'the shared engine at the Easy preset: 3 deals that forget what the table showed, slips 0.08, the second half by the rules' }, 'Rules'),

  // Alloys: a switch along the way.
  'hard@4': A(['PIMC(32, Count)', 'PIMC(16, Solve)'], '@12'),
  'hard@5': A(['PIMC(32, SolveNow)', 'PIMC(16, Solve)'], '@12'),
  'solvenow@2/pimc+end3': A(['PIMC(32, SolveNow2)', 'PIMC(Solve)'], END(3)),
  'solvenow@2/pimc+end4': A(['PIMC(32, SolveNow2)', 'PIMC(Solve)'], END(4)),
  'solvenow@2/pimc+end5': A(['PIMC(32, SolveNow2)', 'PIMC(Solve)'], END(5)),
  'sn2/mecha5-9+sn2/end4': A(['PIMC(32, SolveNow2)', 'Mecha(Playout(Medium); 2000, 0.7, seeded by PIMC-SolveNow2)', 'PIMC(Solve)'], '@5, last 4 tricks'),
  'sn2/mecha5-8+sn2/end5': A(['PIMC(32, SolveNow2)', 'Mecha(Playout(Medium); 2000, 0.7, seeded by PIMC-SolveNow2)', 'PIMC(Solve)'], '@5, last 5 tricks'),
  'sn2/mecha5-10x4+sn2/end3': A(['PIMC(32, SolveNow2)', 'Mecha(Playout(Medium); 8000, 0.7, seeded by PIMC-SolveNow2)', 'PIMC(Solve)'], '@5, last 3 tricks'),
  'sn2/mecha5-8/hard4': A(['PIMC(32, SolveNow2)', 'Mecha(Playout(Medium); 2000, 0.7, seeded by PIMC-Count2)', 'PIMC(32, SolveNow2)', 'PIMC(16, Solve)'], '@5, @9, @12'),
  'sn2/mecha1000-5-8/hard4': A(['PIMC(32, SolveNow2)', 'Mecha(Playout(Medium); 1000, 0.7, seeded by PIMC-Count2)', 'PIMC(32, SolveNow2)', 'PIMC(16, Solve)'], '@5, @9, @12'),
  'solvenow@2/hard4': A(['PIMC(32, SolveNow2)', 'PIMC(16, Solve)'], '@12'),
  'engine@1': A(['PIMC(32, SolveNow2)', 'PIMC(16, Solve)'], '@12', { variant: 'the shared engine at the Hard preset: Hard v6 re-expressed' }),
  'beat@1': A(['PIMC(32, SolveNow2)', 'PIMC(16, Solve)'], '@12', { variant: "engine@1 on the app's clock, at a 4× slower phone's speed" }),
  'solvenow@2/hard4+w16': A(['PIMC(16, SolveNow2)', 'PIMC(16, Solve)'], '@12'),
  'gsearch@1': A(['PIMC(32, Playout(GNet))', 'PIMC(16, Solve)'], '@12'),
  'gsearch@1b': A(['PIMC(32, Playout(GNet, big))', 'PIMC(16, Solve)'], '@12'),
  'gsearch@2XL+w1': A(['PIMC(32, worst reply, Playout(GNet-XL, 1 trick), SolveNow2)', 'PIMC(16, Solve)'], '@12'),
  'gsearch@2XL': A(['PIMC(32, Playout(GNet-XL))', 'PIMC(16, Solve)'], '@12'),
  'gsearch@2XL+d1': A(['PIMC(32, Playout(GNet-XL, 1 trick), SolveNow2)', 'PIMC(16, Solve)'], '@12'),
  'gsearch@2L+d1': A(['PIMC(32, Playout(GNet-L2, 1 trick), SolveNow2)', 'PIMC(16, Solve)'], '@12'),
  'gsearch@3ft+d1': A(['PIMC(32, Playout(GNet-3ft, 1 trick), SolveNow2)', 'PIMC(16, Solve)'], '@12'),
  'gsearch@3mix+d1': A(['PIMC(32, Playout(GNet-3mix, 1 trick), SolveNow2)', 'PIMC(16, Solve)'], '@12'),
  'gsearch@2XL+d1/w16': A(['PIMC(16, Playout(GNet-XL, 1 trick), SolveNow2)', 'PIMC(16, Solve)'], '@12'),
  'gsearch@1L+w1': A(['PIMC(32, worst reply, Playout(GNet-L, 1 trick), SolveNow2)', 'PIMC(16, Solve)'], '@12'),
  'gsearch@1L+w2': A(['PIMC(32, worst reply, Playout(GNet-L, 2 tricks), SolveNow2)', 'PIMC(16, Solve)'], '@12'),
  'gsearch@1L+d1': A(['PIMC(32, Playout(GNet-L, 1 trick), SolveNow2)', 'PIMC(16, Solve)'], '@12'),
  'gsearch@1+d0': A(['PIMC(32, GNet reply, SolveNow2)', 'PIMC(16, Solve)'], '@12'),
  'gsearch@1+d1': A(['PIMC(32, Playout(GNet, 1 trick), SolveNow2)', 'PIMC(16, Solve)'], '@12'),
  'gsearch@1+d2': A(['PIMC(32, Playout(GNet, 2 tricks), SolveNow2)', 'PIMC(16, Solve)'], '@12'),
  'sn2/mecha5-8/end3': A(['PIMC(32, SolveNow2)', 'Mecha(Playout(Medium); 2000, 0.7, seeded by PIMC-Count2)', 'PIMC(32, SolveNow2)', 'PIMC(Solve)'], '@5, @9, last 3 tricks'),
  'sn2/mecha5-8+sn2/end3': A(['PIMC(32, SolveNow2)', 'Mecha(Playout(Medium); 2000, 0.7, seeded by PIMC-SolveNow2)', 'PIMC(32, SolveNow2)', 'PIMC(Solve)'], '@5, @9, last 3 tricks'),
  'sn2/mecha5-10+sn2/end3': A(['PIMC(32, SolveNow2)', 'Mecha(Playout(Medium); 2000, 0.7, seeded by PIMC-SolveNow2)', 'PIMC(Solve)'], '@5, last 3 tricks'),
  'sn2/mecha5-8x4+sn2/end3': A(['PIMC(32, SolveNow2)', 'Mecha(Playout(Medium); 8000, 0.7, seeded by PIMC-SolveNow2)', 'PIMC(32, SolveNow2)', 'PIMC(Solve)'], '@5, @9, last 3 tricks'),
  'sn2/mechabc5-8/hard4': A(['PIMC(32, SolveNow2)', 'Mecha(BlindCount; 2000, 0.7, seeded by PIMC-Count2)', 'PIMC(32, SolveNow2)', 'PIMC(16, Solve)'], '@5, @9, @12'),
  'sn2/mechabc5-8+sn2/hard4': A(['PIMC(32, SolveNow2)', 'Mecha(BlindCount; 2000, 0.7, seeded by PIMC-SolveNow2)', 'PIMC(32, SolveNow2)', 'PIMC(16, Solve)'], '@5, @9, @12'),
  'sn2/mecha500-5-8/hard4': A(['PIMC(32, SolveNow2)', 'Mecha(Playout(Medium); 500, 0.7, seeded by PIMC-Count2)', 'PIMC(32, SolveNow2)', 'PIMC(16, Solve)'], '@5, @9, @12'),
  'solvenow/pimc+end3': A(['PIMC(32, SolveNow)', 'PIMC(Solve)'], END(3)),
  'mecha-count2→solvenow@5': A(['Mecha(Playout(Medium); 2000, 0.7, seeded by PIMC-Count2)', 'PIMC(32, SolveNow)'], '@5'),
  'mecha-count2→solvenow@9': A(['Mecha(Playout(Medium); 2000, 0.7, seeded by PIMC-Count2)', 'PIMC(32, SolveNow)'], '@9'),
  'count@2/hard4': A(['PIMC(32, Count2)', 'PIMC(16, Solve)'], '@12'),
  'blindcount/hard4': A(['PIMC(32, BlindCount)', 'PIMC(16, Solve)'], '@12'),
  'blindcount@2/hard4': A(['PIMC(32, BlindCount2)', 'PIMC(16, Solve)'], '@12'),
  'count+end2': A(['PIMC(32, Count)', 'PIMC(Solve)'], END(2)),
  'count+end2/w16': A(['PIMC(32, Count)', 'PIMC(16, Solve)'], END(2)),
  'count+end3': A(['PIMC(32, Count)', 'PIMC(Solve)'], END(3)),
  'count+end3/w16': A(['PIMC(32, Count)', 'PIMC(16, Solve)'], END(3)),
  'count+d2+end3': A(['PIMC(32, Count, 2 tricks on)', 'PIMC(Solve)'], END(3)),
  'count+d3+end3': A(['PIMC(32, Count, 3 tricks on)', 'PIMC(Solve)'], END(3)),
  'count+d5+end3': A(['PIMC(32, Count, 5 tricks on)', 'PIMC(Solve)'], END(3)),
  'count+playout+end3': A(['PIMC(32, Playout(Count), open)', 'PIMC(Solve)'], END(3)),
  'count→ismcts@7': A(['PIMC(32, Count)', 'ISMCTS(Count; 2000, 0.7)'], '@7'),
  'count→ismcts@10': A(['PIMC(32, Count)', 'ISMCTS(Count; 2000, 0.7)'], '@10'),
  'count→hard2@7': A(['PIMC(32, Count)', SETTLED], '@7'),
  'count→hard2@10': A(['PIMC(32, Count)', SETTLED], '@10'),
  'hard@3': A([SETTLED, 'PIMC(Solve)'], END(3)),
  'hard@2+settled+end1': A([SETTLED, 'PIMC(Solve)'], END(1)),
  'hard@2+settled+end2': A([SETTLED, 'PIMC(Solve)'], END(2)),
  'hard@2+settled+end3': A([SETTLED, 'PIMC(Solve)'], END(3)),
  'hard@2+settled+end4': A([SETTLED, 'PIMC(Solve)'], END(4)),
};

/**
 * Each engine's name, in the owner's scheme (2026-10-11): Search-Eval-Version, the order fixed, everywhere
 * the lab shows an engine. MOISMCTS is MO-ISMCTS without its hyphen, which is the scheme's separator. A
 * version names a settled engine; an old workshop variant of one keeps its version and adds a +tag. An
 * alloy names its parts and the switch: first>second@move (or @L3, the last three building tricks). The
 * roster's ids stay as they are, frozen with their fingerprints; the league's command line takes either.
 */
const NAMES: Record<string, string> = {
  'random@1': 'Bare-Random-1',
  'chart@1': 'Bare-Chart-1',
  'bare/chart': 'Bare-Chart-2',
  'easy@1': 'Bare-MediumNoisy-1',
  'medium@1': 'Bare-Medium-1',
  'hard@1': 'Bare-Medium-2',
  'medium@1+solved': 'Bare-Medium-1+solved',
  'medium@1+spsa': 'Bare-Medium-1+spsa',
  'medium@1+spsa16': 'Bare-Medium-1+spsa16',
  'medium@1+split': 'Bare-Medium-1+split',
  'hard@1+spsa': 'Bare-Medium-2+spsa',
  'bare/blind': 'Bare-BlindCount-1',
  'blindcount@2/bare': 'Bare-BlindCount2-1',

  'hard@2': 'PIMC-Playout(Medium)-1',
  'hard@2+reads': 'PIMC-Playout(Medium)-1+reads',
  'hard@2+playout': 'PIMC-Playout(Medium)-1+clairvoyant',
  'hard@2+both': 'PIMC-Playout(Medium)-1+both',
  'hard@2+w32': 'PIMC-Playout(Medium)-1+w32',
  'hard@2+margin': 'PIMC-Playout(Medium)-1+margin',
  'hard@2+touching': 'PIMC-Playout(Medium)-1+touching',
  'hard@2+prune': 'PIMC-Playout(Medium)-1+prune',
  'hard@2+lean32': 'PIMC-Playout(Medium)-1+lean32',
  'hard@2+full': 'PIMC-Playout(Medium)-1+full',
  'hard@2+full-reads': 'PIMC-Playout(Medium)-1+full-reads',
  'hard@2+full+w64': 'PIMC-Playout(Medium)-1+full+w64',
  'hard@2+full+playout': 'PIMC-Playout(Medium)-1+full+clairvoyant',
  'hard@2+settled': 'PIMC-Playout(Medium)-2',
  'hard@2+settled+spsa': 'PIMC-Playout(Medium)-2+spsa',
  'pimc/chart': 'PIMC-Playout(Chart)-1',
  'pimc/blind': 'PIMC-Playout(BlindCount)-1',
  count: 'PIMC-Count-1',
  'count-rich': 'PIMC-CountRich-1',
  'count+w16': 'PIMC-Count-1+w16',
  'count+w64': 'PIMC-Count-1+w64',
  'count+w128': 'PIMC-Count-1+w128',
  'medium@2': 'PIMC-Count-1+w8+slips',
  'easy@2': 'PIMC-Count-1+w3+forgets+slips',
  'count+d2': 'PIMC-Count-1+d2',
  'count+d3': 'PIMC-Count-1+d3',
  'count+d4': 'PIMC-Count-1+d4',
  'count+d5': 'PIMC-Count-1+d5',
  'count+playout': 'PIMC-Playout(Count)-1',
  'count@2/pimc': 'PIMC-Count2-1',
  'blindcount/pimc': 'PIMC-BlindCount-1',
  'blindcount@2/pimc': 'PIMC-BlindCount2-1',

  ismcts: 'ISMCTS-Count-1',
  'ismcts/medium': 'ISMCTS-Playout(Medium)-1',
  'ismcts/chart': 'ISMCTS-Playout(Chart)-1',
  'ismcts/blind': 'ISMCTS-Playout(BlindCount)-1',
  'blindcount/ismcts': 'ISMCTS-BlindCount-1',
  'mo-ismcts': 'MOISMCTS-Count-1',
  'count@2/mo-ismcts': 'MOISMCTS-Count2-1',
  'solvenow/pimc': 'PIMC-SolveNow-1',
  'solvenow/mo-ismcts': 'MOISMCTS-SolveNow-1',
  'solvenow/mo-ismcts+c28': 'MOISMCTS-SolveNow-2',
  'solvenow@2/mo-ismcts': 'MOISMCTS-SolveNow2-1',
  'mecha-blind/medium': 'Mecha-Playout(Medium)-1+blind',
  'mecha-count2/medium': 'Mecha-Playout(Medium)-1+count2',
  'mecha-count2/blindcount': 'Mecha-BlindCount-1+count2',
  'solvenow/pimc+w64': 'PIMC-SolveNow-1+w64',
  'solvenow/pimc+w128': 'PIMC-SolveNow-1+w128',
  'solvenow@2/pimc': 'PIMC-SolveNow2-1',
  'mo-ismcts/medium': 'MOISMCTS-Playout(Medium)-1',
  'mo-ismcts/chart': 'MOISMCTS-Playout(Chart)-1',
  'mo-ismcts/blind': 'MOISMCTS-Playout(BlindCount)-1',
  'blindcount/mo-ismcts': 'MOISMCTS-BlindCount-1',
  'blindcount@2/mo-ismcts': 'MOISMCTS-BlindCount2-1',

  'hard@4': 'PIMC-Count-1>PIMC16-Solve@12',
  'hard@5': 'PIMC-SolveNow-1>PIMC16-Solve@12',
  'solvenow@2/pimc+end3': 'PIMC-SolveNow2-1>PIMC-Solve@L3',
  'solvenow@2/pimc+end4': 'PIMC-SolveNow2-1>PIMC-Solve@L4',
  'solvenow@2/pimc+end5': 'PIMC-SolveNow2-1>PIMC-Solve@L5',
  'sn2/mecha5-9+sn2/end4': 'PIMC-SolveNow2-1>Mecha-Playout(Medium)-1+sn2@5>PIMC-Solve@L4',
  'sn2/mecha5-8+sn2/end5': 'PIMC-SolveNow2-1>Mecha-Playout(Medium)-1+sn2@5>PIMC-Solve@L5',
  'sn2/mecha5-10x4+sn2/end3': 'PIMC-SolveNow2-1>Mecha-Playout(Medium)-1+sn2+x4@5>PIMC-Solve@L3',
  'sn2/mecha5-8/hard4': 'PIMC-SolveNow2-1>Mecha-Playout(Medium)-1+count2@5>PIMC-SolveNow2-1@9>PIMC16-Solve@12',
  'sn2/mecha1000-5-8/hard4': 'PIMC-SolveNow2-1>Mecha-Playout(Medium)-1+count2+1000@5>PIMC-SolveNow2-1@9>PIMC16-Solve@12',
  'solvenow@2/hard4': 'PIMC-SolveNow2-1>PIMC16-Solve@12',
  'engine@1': 'Engine-SolveNow2-1>PIMC16-Solve@12',
  'beat@1': 'Engine-SolveNow2-1+beat>PIMC16-Solve@12',
  'solvenow@2/hard4+w16': 'PIMC-SolveNow2-1+w16>PIMC16-Solve@12',
  'gsearch@1': 'PIMC-Playout(GNet)-1>PIMC16-Solve@12',
  'gsearch@1b': 'PIMC-Playout(GNet)-1+big>PIMC16-Solve@12',
  'gsearch@2XL+w1': 'PIMC-Playout(GNet)-2+xl+w1>PIMC16-Solve@12',
  'gsearch@2XL': 'PIMC-Playout(GNet)-2+xl>PIMC16-Solve@12',
  'gsearch@2XL+d1': 'PIMC-Playout(GNet)-2+xl+d1>PIMC16-Solve@12',
  'gsearch@2L+d1': 'PIMC-Playout(GNet)-2+large+d1>PIMC16-Solve@12',
  'gsearch@3ft+d1': 'PIMC-Playout(GNet)-3+ft+d1>PIMC16-Solve@12',
  'gsearch@3mix+d1': 'PIMC-Playout(GNet)-3+mix+d1>PIMC16-Solve@12',
  'gsearch@2XL+d1/w16': 'PIMC16-Playout(GNet)-2+xl+d1>PIMC16-Solve@12',
  'gsearch@1L+w1': 'PIMC-Playout(GNet)-1+large+w1>PIMC16-Solve@12',
  'gsearch@1L+w2': 'PIMC-Playout(GNet)-1+large+w2>PIMC16-Solve@12',
  'gsearch@1L+d1': 'PIMC-Playout(GNet)-1+large+d1>PIMC16-Solve@12',
  'gsearch@1+d0': 'PIMC-Playout(GNet)-1+d0>PIMC16-Solve@12',
  'gsearch@1+d1': 'PIMC-Playout(GNet)-1+d1>PIMC16-Solve@12',
  'gsearch@1+d2': 'PIMC-Playout(GNet)-1+d2>PIMC16-Solve@12',
  'gnet@1': 'Bare-GNet-1',
  'gnet-s@1': 'Bare-GNet-1+small',
  'gnet@1L': 'Bare-GNet-1+large',
  'gnet@2XL': 'Bare-GNet-2+xl',
  'sn2/mecha5-8/end3': 'PIMC-SolveNow2-1>Mecha-Playout(Medium)-1+count2@5>PIMC-SolveNow2-1@9>PIMC-Solve@L3',
  'sn2/mecha5-8+sn2/end3': 'PIMC-SolveNow2-1>Mecha-Playout(Medium)-1+sn2@5>PIMC-SolveNow2-1@9>PIMC-Solve@L3',
  'sn2/mecha5-10+sn2/end3': 'PIMC-SolveNow2-1>Mecha-Playout(Medium)-1+sn2@5>PIMC-Solve@L3',
  'sn2/mecha5-8x4+sn2/end3': 'PIMC-SolveNow2-1>Mecha-Playout(Medium)-1+sn2+x4@5>PIMC-SolveNow2-1@9>PIMC-Solve@L3',
  'sn2/mechabc5-8/hard4': 'PIMC-SolveNow2-1>Mecha-BlindCount-1+count2@5>PIMC-SolveNow2-1@9>PIMC16-Solve@12',
  'sn2/mechabc5-8+sn2/hard4': 'PIMC-SolveNow2-1>Mecha-BlindCount-1+sn2@5>PIMC-SolveNow2-1@9>PIMC16-Solve@12',
  'sn2/mecha500-5-8/hard4': 'PIMC-SolveNow2-1>Mecha-Playout(Medium)-1+count2+500@5>PIMC-SolveNow2-1@9>PIMC16-Solve@12',
  'solvenow/pimc+end3': 'PIMC-SolveNow-1>PIMC-Solve@L3',
  'mecha-count2→solvenow@5': 'Mecha-Playout(Medium)-1+count2>PIMC-SolveNow-1@5',
  'mecha-count2→solvenow@9': 'Mecha-Playout(Medium)-1+count2>PIMC-SolveNow-1@9',
  'count@2/hard4': 'PIMC-Count2-1>PIMC16-Solve@12',
  'blindcount/hard4': 'PIMC-BlindCount-1>PIMC16-Solve@12',
  'blindcount@2/hard4': 'PIMC-BlindCount2-1>PIMC16-Solve@12',
  'count+end2': 'PIMC-Count-1>PIMC-Solve@L2',
  'count+end2/w16': 'PIMC-Count-1>PIMC16-Solve@L2',
  'count+end3': 'PIMC-Count-1>PIMC-Solve@L3',
  'count+end3/w16': 'PIMC-Count-1>PIMC16-Solve@L3',
  'count+d2+end3': 'PIMC-Count-1+d2>PIMC-Solve@L3',
  'count+d3+end3': 'PIMC-Count-1+d3>PIMC-Solve@L3',
  'count+d5+end3': 'PIMC-Count-1+d5>PIMC-Solve@L3',
  'count+playout+end3': 'PIMC-Playout(Count)-1>PIMC-Solve@L3',
  'count→ismcts@7': 'PIMC-Count-1>ISMCTS-Count-1@7',
  'count→ismcts@10': 'PIMC-Count-1>ISMCTS-Count-1@10',
  'count→hard2@7': 'PIMC-Count-1>PIMC-Playout(Medium)-2@7',
  'count→hard2@10': 'PIMC-Count-1>PIMC-Playout(Medium)-2@10',
  'hard@3': 'PIMC-Playout(Medium)-2>PIMC-Solve@L3',
  'hard@2+settled+end1': 'PIMC-Playout(Medium)-2>PIMC-Solve@L1',
  'hard@2+settled+end2': 'PIMC-Playout(Medium)-2>PIMC-Solve@L2',
  'hard@2+settled+end3': 'PIMC-Playout(Medium)-2>PIMC-Solve@L3+dup',
  'hard@2+settled+end4': 'PIMC-Playout(Medium)-2>PIMC-Solve@L4',
};

/** An engine's name in the owner's scheme; an oracle is its base's, and what it sees. Null for an id the roster lacks. */
export function engineName(id: string): string | null {
  const oracle = /^(.+)\/sees-(consolation|stock|hand|all)(\+end(\d))?$/.exec(id);
  if (oracle) {
    const base = NAMES[oracle[1]!];
    return base ? `${base}/sees-${oracle[2]}${oracle[3] ? `>Solve@L${oracle[4]}` : ''}` : null;
  }
  return NAMES[id] ?? null;
}

/** The roster id an engine goes by, from its id or its name. */
export function engineId(idOrName: string): string {
  if (NAMES[idOrName] !== undefined) return idOrName;
  // An oracle: its base by either, and what it sees (an exact end written either way).
  const oracle = /^(.+?)\/sees-(consolation|stock|hand|all)(?:\+end(\d)|>Solve@L(\d))?$/.exec(idOrName);
  if (oracle) {
    const end = oracle[3] ?? oracle[4];
    return `${engineId(oracle[1]!)}/sees-${oracle[2]}${end ? `+end${end}` : ''}`;
  }
  const hit = Object.entries(NAMES).find(([, n]) => n.toLowerCase() === idOrName.toLowerCase());
  return hit ? hit[0] : idOrName;
}

const SEES: Record<string, string> = { consolation: 'the consolation cards', stock: 'the stock, in order', hand: "the opponent's hand", all: 'everything' };

/** What an engine is, by its roster id; null for an id this file does not know (a test keeps that from happening). */
export function taxonomy(id: string): Taxonomy | null {
  const oracle = /^(.+)\/sees-(consolation|stock|hand|all)(\+end(\d))?$/.exec(id);
  if (oracle) {
    const base = taxonomy(oracle[1]!);
    if (!base) return null;
    const sees = SEES[oracle[2]!];
    if (!oracle[3]) return { ...base, sees };
    // Seeing everything, and searching exactly at the end: an alloy, whatever its base.
    const k = Number(oracle[4]);
    const first = base.parts?.[0] ?? `${base.search}(${base.evaluation})`;
    return { ...base, kind: 'alloy', parts: [first, 'Solve, seeing all'], switchAt: END(k), sees };
  }
  const row = ROWS[id];
  if (!row) return null;
  const [kind, search, evaluation, scoring, more] = row;
  return { kind, search, evaluation, scoring, ...more };
}

/** The algorithm in the owner's notation: Search(Eval), or an alloy's parts and switch. */
export function notation(t: Taxonomy): string {
  if (t.kind === 'alloy' && t.parts) return `${t.parts.join(' → ')} ${t.switchAt?.startsWith('@') ? t.switchAt : `for the ${t.switchAt}`}`;
  return `${t.search}(${t.evaluation})`;
}
