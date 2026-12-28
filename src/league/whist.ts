// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * German Whist in the league: the game, and its roster. Every fair agent
 * here is version 1 of the roster as it stood when the league began
 * (2026-10-06), and every oracle sees through one of them. All are frozen:
 * to change one's play, add `@2` beside it and keep `@1` as it is
 * (league.test.ts holds them to that, by their fingerprints).
 */
import { onPhoneBeat } from './beat';
import { agentFor, byMove, countAgent, hardFourAgent, hardThreeAgent, hardTwoAgent, hardTwoEndAgent, ismctsAgent, randomAgent, solverAgent, solverChoice, chartAgent } from '../ai/agents';
import { ENDGAME, ENDGAME_RACE } from '../ai/endgame';
import { blindChoice } from '../ai/blindPlayer';
import { COUNT } from '../ai/countSearch';
import { ISMCTS } from '../ai/ismcts';
import { chartChoice } from '../ai/chartWhist';
import { BLIND2_WEIGHTS, COUNT2_WEIGHTS, COUNT_RICH_WEIGHTS } from '../ai/eval/model';
import { EndSearch } from '../ai/endSearch';
import { heuristicChoice } from '../ai/heuristic';
import { blindPrices, count2Prices } from '../ai/mecha';
import { championCandidates } from '../ai/champions';
import { GERMAN_WHIST } from '../ai/germanWhist/knobs';
import { germanWhistPlayer } from '../ai/germanWhist/player';
import { gnetAgent } from '../ai/gnet';
import { gnetFromFile } from '../ai/gnetFile';
import { gsearchAgent } from '../ai/gsearch';
import { pricesFrom, solvedValue, SPLIT_ACQUIRE, SPLIT_SPEND, SPSA16, spsaValue } from '../ai/knowledge';
import { HARD_TWO, SETTLED } from '../ai/sampling';
import type { Agent } from '../ai/types';
import type { Card } from '../engine/cards';
import { newGame, playCard, viewFor, type GameState, type PlayerId, type PlayerView } from '../engine/germanWhist';
import { oracle, SIGHTS } from './oracles';
import type { League, LeagueAgent, LeagueGame } from './types';

export const whistGame: LeagueGame<GameState, PlayerView, Card> = {
  key: 'german-whist',
  seats: 2,
  deal: (seed) => newGame(seed, 0),
  turn: (s) => s.turn,
  over: (s) => s.phase === 'over',
  view: (s, seat) => viewFor(s, seat as PlayerId),
  apply: (s, card) => playCard(s, card),
  // Won by whoever takes seven scoring tricks; the margin is the scoring tricks between them.
  result: (s) => ({
    points: [0, 1].map((p) => (s.winner === p ? 1 : 0)),
    margin: [s.score[0] - s.score[1], s.score[1] - s.score[0]],
  }),
  record: (card) => ({ type: 'play', card }),
};

/** A roster agent from one of the app's own (German Whist's agents answer to `chooseCard`). */
/** Building by `build`, the scoring phase by Solve. */
const solving = (name: string, build: (view: PlayerView) => Card): Agent => ({
  name,
  chooseCard: (view) => (view.phase === 'build' ? build(view) : (solverChoice(view) ?? heuristicChoice(view))),
});

/** The tournament's fifteen, in the owner's naming (notebook Part I); Bare(Medium) is hard@1. */
function tournamentAgents(): LeagueAgent<GameState, PlayerView, Card>[] {
  const players: [string, (view: PlayerView) => Card][] = [
    ['medium', (v) => heuristicChoice(v)],
    ['chart', chartChoice],
    ['blind', (v) => blindChoice(v)],
  ];
  const out: LeagueAgent<GameState, PlayerView, Card>[] = [
    fair('bare/chart', 'Bare(Chart): Chart\'s rules while building, Solve after.', solving('bare/chart', chartChoice), false),
    fair('bare/blind', 'Bare(BlindCount): its own hand priced exactly, the opponent\'s by expectation, a one-trick look-ahead; Solve after.', solving('bare/blind', (v) => blindChoice(v)), true),
  ];
  for (const [name, policy] of players.slice(1))
    out.push(fair(`pimc/${name}`, `PIMC(32, Playout(${name})): the settled Hard v2 with ${name}'s blind playouts.`, hardTwoAgent({ ...SETTLED, policy }), false));
  for (const observer of ['single', 'multi'] as const) {
    const pre = observer === 'single' ? 'ismcts' : 'mo-ismcts';
    if (observer === 'multi') out.push(fair(pre, `ISMCTS(Count; 2000, 0.7, multi).`, ismctsAgent({ ...ISMCTS, observer }), false));
    for (const [name, policy] of players)
      // Frozen: the panel's MO-ISMCTS (docs/league.md, the ledger); one pair fingerprints it, it is slow.
      out.push(fair(`${pre}/${name}`, `ISMCTS(Playout(${name}); 2000, 0.7, ${observer}).`, ismctsAgent({ ...ISMCTS, observer, leaf: policy }), `${pre}/${name}` === 'mo-ismcts/medium', 1));
  }
  // BlindCount itself at the leaves, not playouts by it (notebook 105): the same searches, other parameters held.
  out.push(
    fair('blindcount/pimc', 'PIMC(32, BlindCount): each finished trick priced by BlindCount from my own view of the imagined deal.', countAgent({ ...COUNT, blind: true }), true),
    fair('blindcount/ismcts', 'ISMCTS(BlindCount; 2000, 0.7, single).', ismctsAgent({ ...ISMCTS, blind: true }), false),
    fair('blindcount/mo-ismcts', "ISMCTS(BlindCount; 2000, 0.7, multi): each tree scored by its own owner's BlindCount.", ismctsAgent({ ...ISMCTS, observer: 'multi', blind: true }), false),
  );
  // The count and BlindCount refitted by trick (notebook 107), in the searches that use them; and each with Hard v4's
  // end search for moves 12 and 13, the shape of a phone Hard.
  const end2 = { ...ENDGAME_RACE, worlds: 16, exhaustive: 16, depth: 2 };
  out.push(
    fair('count@2/pimc', 'PIMC(32, Count@2): the count refitted by trick. Frozen for the panel (notebook 119).', countAgent({ ...COUNT, weights: COUNT2_WEIGHTS })),
    fair('count@2/hard4', 'Hard v4 with Count@2: PIMC(32, Count@2), then PIMC(16, Solve) @12.', countAgent({ ...COUNT, weights: COUNT2_WEIGHTS }, end2), false),
    fair('blindcount/hard4', 'PIMC(32, BlindCount), then PIMC(16, Solve) @12.', countAgent({ ...COUNT, blind: true }, end2), false),
    fair('blindcount@2/pimc', 'PIMC(32, BlindCount@2): BlindCount refitted by trick on its own positions.', countAgent({ ...COUNT, blind: true, weights: BLIND2_WEIGHTS }), false),
    fair('blindcount@2/hard4', 'PIMC(32, BlindCount@2), then PIMC(16, Solve) @12.', countAgent({ ...COUNT, blind: true, weights: BLIND2_WEIGHTS }, end2), false),
    fair('blindcount@2/mo-ismcts', 'ISMCTS(BlindCount@2; 2000, 0.7, multi).', ismctsAgent({ ...ISMCTS, observer: 'multi', blind: true, weights: BLIND2_WEIGHTS }), false),
    // The refitted count in MO-ISMCTS's leaves (the owner's tournament of 2026-10-11): MOISMCTS-Count2-1.
    fair('count@2/mo-ismcts', 'ISMCTS(Count@2; 2000, 0.7, multi).', ismctsAgent({ ...ISMCTS, observer: 'multi', weights: COUNT2_WEIGHTS }), false),
    fair('blindcount@2/bare', 'Bare(BlindCount@2); Solve after.', solving('blindcount@2/bare', (v) => blindChoice(v, BLIND2_WEIGHTS)), false),
    // SolveNow (the owner's idea, notebook 115): judge a finished trick by the scoring phase solved as if building ended
    // there, its scoring tricks out of 13. Frozen for the panel's round robin of 2026-10-12 (notebook 118).
    fair('solvenow/pimc', 'PIMC(32, SolveNow): each card judged by finishing the trick against the worst reply, then the scoring tricks it would take if building ended there, solved exactly.', countAgent({ ...COUNT, solveNow: true }), true, 2),
    fair('solvenow/mo-ismcts', 'ISMCTS(SolveNow; 2000, 0.7, multi): each new node scored by the scoring tricks the root would take if building ended there, solved exactly.', ismctsAgent({ ...ISMCTS, observer: 'multi', solveNow: true }), true, 1),
    // The tree's rewards put right (notebook 120: tricks out of 13 too close together for its exploration constant):
    // the constant scaled to them, or the tricks made a chance, trick by trick (notebook 122).
    fair('solvenow/mo-ismcts+c28', 'ISMCTS(SolveNow; 2000, 0.28, multi): MOISMCTS-SolveNow-1 with its exploration constant scaled to its rewards.', ismctsAgent({ ...ISMCTS, c: 0.28, observer: 'multi', solveNow: true }), true, 1),
    fair('solvenow@2/mo-ismcts', "ISMCTS(SolveNow2; 2000, 0.7, multi): each new node scored by SolveNow's tricks made a chance of winning, by a fit for each trick.", ismctsAgent({ ...ISMCTS, observer: 'multi', solveNow: true, solveNowChance: true }), true, 1),
    // The owner's Mechas (notebook 123): the best tree, its first layer seeded by a cheap pricing, 60 visits a card.
    fair('mecha-blind/medium', 'Mecha: MOISMCTS-Playout(Medium)-1, each root card seeded with 60 visits at Bare-BlindCount-1\'s price.', ismctsAgent({ ...ISMCTS, observer: 'multi', leaf: (v) => heuristicChoice(v), prior: { visits: 60, values: (v, cs) => blindPrices(v, cs) } }), true, 1),
    fair('mecha-count2/medium', 'Mecha: MOISMCTS-Playout(Medium)-1, each root card seeded with 60 visits at PIMC-Count2-1\'s price.', ismctsAgent({ ...ISMCTS, observer: 'multi', leaf: (v) => heuristicChoice(v), prior: { visits: 60, values: count2Prices } }), true, 1),
    // And on the cheaper tree, level with the best in notebook 122 at a tenth of its time (notebook 124).
    fair('mecha-count2/blindcount', 'Mecha: MOISMCTS-BlindCount-1, each root card seeded with 60 visits at PIMC-Count2-1\'s price.', ismctsAgent({ ...ISMCTS, observer: 'multi', blind: true, prior: { visits: 60, values: count2Prices } }), true, 1),
  );
  // PIMC-SolveNow as the backbone (the owner's synthesis, notebook 127): with Hard v4's end search (Hard v5), a
  // teacher's longer exact end, more imagined deals, its deals averaged as chances; and the best Mecha for the
  // opening only, then PIMC-SolveNow-1, to find where the Mecha's edge lives.
  const solveNow = { ...COUNT, solveNow: true };
  const mecha = ismctsAgent({ ...ISMCTS, observer: 'multi', leaf: (v) => heuristicChoice(v), prior: { visits: 60, values: count2Prices } });
  out.push(
    fair('hard@5', "Hard v5: PIMC(32, SolveNow), then Hard v4's end search over at most 16 deals for moves 12 and 13.", countAgent(solveNow, end2)),
    fair('solvenow/pimc+end3', 'PIMC(32, SolveNow), then the exact end search over every deal for the last three building tricks: a teacher.', countAgent(solveNow, { ...ENDGAME_RACE, depth: 3 })),
    fair('solvenow/pimc+w64', 'PIMC-SolveNow-1 on 64 imagined deals.', countAgent({ ...solveNow, worlds: 64 }), true, 2),
    fair('solvenow/pimc+w128', 'PIMC-SolveNow-1 on 128 imagined deals.', countAgent({ ...solveNow, worlds: 128 }), true, 1),
    fair('solvenow@2/pimc', "PIMC(32, SolveNow2): SolveNow's tricks made a chance of winning by the fit for each trick, so the deals average as chances.", countAgent({ ...solveNow, solveNowChance: true }), true, 2),
    fair('mecha-count2→solvenow@5', 'Mecha-Playout(Medium)-1+count2 for tricks 1–4, PIMC-SolveNow-1 from trick 5.', byMove(mecha, countAgent(solveNow), 5), true, 1),
    fair('mecha-count2→solvenow@9', 'Mecha-Playout(Medium)-1+count2 for tricks 1–8, PIMC-SolveNow-1 from trick 9.', byMove(mecha, countAgent(solveNow), 9), true, 1),
  );
  // The champions' candidates (the owner's request, notebook 129): champions.ts builds them, for the app too.
  for (const [id, { about, agent, fingerprintPairs }] of Object.entries(championCandidates())) out.push(fair(id, about, agent, true, fingerprintPairs));
  // The shared engine (docs/plans/19-one-engine.md) at German Whist's Hard preset, its clock off as in every league agent.
  out.push(fair('engine@1', "The shared engine (engine/pimc.ts) at German Whist's Hard preset (germanWhist/knobs.ts), its clock off: Hard v6 re-expressed on it.", germanWhistPlayer('engine@1', { ...GERMAN_WHIST.presets.hard!, thinkMs: null }), true, 1));
  // The app's Hard as a 4× slower phone plays it, at Normal (beat.ts; notebook 180). Clocked, so never frozen.
  // Phase A, turn 3 (docs/plans/19-one-engine.md): Easy and Medium as presets of the same knobs, clocks off. Frozen:
  // a change to a preset ships as a new version.
  out.push(fair('easy@2', "Easy on the shared engine (germanWhist/knobs.ts): three deals judged by the card count, the table forgotten, the second half by the rules, slips between near-equal cards.", germanWhistPlayer('easy@2', { ...GERMAN_WHIST.presets.easy!, thinkMs: null }), true));
  out.push(fair('medium@2', 'Medium on the shared engine: eight deals judged by the card count, the table remembered, the second half by the rules, the odd slip.', germanWhistPlayer('medium@2', { ...GERMAN_WHIST.presets.medium!, thinkMs: null }), true));
  const onBeat = onPhoneBeat<PlayerView, Agent>((thinkMs) => germanWhistPlayer('beat@1', { ...GERMAN_WHIST.presets.hard!, thinkMs }), () => 'play');
  out.push(fair('beat@1', "engine@1 on the app's clock: each card in the time the app gives it at Normal (onBeat.ts), on a phone 4× slower than here.", { name: 'beat@1', chooseCard: (view, rng) => onBeat(view).chooseCard(view, rng) }, false));
  // German Whist's own network, and Hard v6's search with it playing out the building (notebook 147–).
  const scoring = (v: PlayerView) => solverChoice(v) ?? heuristicChoice(v);
  out.push(
    fair('gnet@1', "German Whist's own network, iteration 1 (256 × 256): distilled from Hard v6's chances of winning, card by card, over 40,000 games of its self-play.", gnetAgent('gnet@1', gnetFromFile('gnet1'), scoring), true, 2),
    fair('gnet-s@1', 'gnet@1 at 128 × 128, for playouts.', gnetAgent('gnet-s@1', gnetFromFile('gnet1s'), scoring), true, 2),
    fair('gnet@1L', 'gnet@1 at 512 × 256, trained 14 epochs on the same data.', gnetAgent('gnet@1L', gnetFromFile('gnet1L'), scoring), false),
    fair('gnet@2XL', 'Iteration 2: 512 × 512 × 256, 16 epochs on twice the Hard v6 teacher data (1.96 million records).', gnetAgent('gnet@2XL', gnetFromFile('gnet2XL'), scoring), false),
    fair('gsearch@2XL+w1', "Hard v6's face-up worst reply, then gnet@2XL plays 1 more building trick for both sides before SolveNow2 judges.", gsearchAgent('gsearch@2XL+w1', gnetFromFile('gnet2XL'), { worlds: 32, depth: 1, reply: 'worst' }, scoring, end2), false),
    fair('gsearch@2XL', 'gnet@2XL playing out the whole building after the candidate, the scoring phase solved: full playouts.', gsearchAgent('gsearch@2XL', gnetFromFile('gnet2XL'), { worlds: 32 }, scoring, end2), false),
    fair('gsearch@2XL+d1', "gnet@2XL replies and plays 1 more building trick for both sides before SolveNow2 judges.", gsearchAgent('gsearch@2XL+d1', gnetFromFile('gnet2XL'), { worlds: 32, depth: 1 }, scoring, end2), true, 1),
    fair('gsearch@3ft+d1', "Iteration 3: gnet@2XL fine-tuned 4 epochs on GT2, the search's own values (gsearch@2XL+d1 teaching, 19,840 games); as gsearch@2XL+d1 otherwise.", gsearchAgent('gsearch@3ft+d1', gnetFromFile('gnet3ft'), { worlds: 32, depth: 1 }, scoring, end2), false),
    fair('gsearch@3mix+d1', 'Iteration 3: gnet@2XL trained 6 more epochs on GT2 (counted twice) with GT1 and GT1b; as gsearch@2XL+d1 otherwise.', gsearchAgent('gsearch@3mix+d1', gnetFromFile('gnet3mix'), { worlds: 32, depth: 1 }, scoring, end2), false),
    fair('gsearch@2XL+d1/w16', "gsearch@2XL+d1 with 16 imagined deals, not 32: how it plays when a slow phone's 1.5 s clock cuts its deals (notebook 154).", gsearchAgent('gsearch@2XL+d1/w16', gnetFromFile('gnet2XL'), { worlds: 16, depth: 1 }, scoring, end2), false),
    fair('gsearch@2L+d1', "gnet@2L (512 × 256, 2M records) replies and plays 1 more building trick before SolveNow2 judges: a phone candidate.", gsearchAgent('gsearch@2L+d1', gnetFromFile('gnet2L'), { worlds: 32, depth: 1 }, scoring, end2), false),
    ...[1, 2].map((d) =>
      fair(`gsearch@1L+w${d}`, `Hard v6's face-up worst reply, then gnet@1L plays ${d} more building trick${d > 1 ? 's' : ''} for both sides before SolveNow2 judges the deal.`, gsearchAgent(`gsearch@1L+w${d}`, gnetFromFile('gnet1L'), { worlds: 32, depth: d, reply: 'worst' }, scoring, end2), false),
    ),
    fair('gsearch@1L+d1', 'gsearch@1+d1 with gnet@1L.', gsearchAgent('gsearch@1L+d1', gnetFromFile('gnet1L'), { worlds: 32, depth: 1 }, scoring, end2), false),
    fair('gsearch@1', "Hard v6's search with gnet-s@1 playing out the building for both sides (each from its own view) and the scoring phase solved: 32 deals; Hard v4's end search for moves 12 and 13.", gsearchAgent('gsearch@1', gnetFromFile('gnet1s'), { worlds: 32 }, scoring, end2), true, 1),
    fair('gsearch@1b', 'gsearch@1 with the bigger network (gnet@1) playing out the building.', gsearchAgent('gsearch@1b', gnetFromFile('gnet1'), { worlds: 32 }, scoring, end2), true, 1),
    ...[0, 1, 2].map((d) =>
      fair(`gsearch@1+d${d}`, `gsearch@1 playing out only ${d} more building tricks (the opponent's reply included) before SolveNow2 judges the deal, as Hard v6 judges.`, gsearchAgent(`gsearch@1+d${d}`, gnetFromFile('gnet1s'), { worlds: 32, depth: d }, scoring, end2), false),
    ),
  );
  return out;
}

function fair(id: string, about: string, agent: Agent, frozen = true, fingerprintPairs?: number): LeagueAgent<GameState, PlayerView, Card> {
  return { id, about, frozen, privileged: false, fingerprintPairs, act: ({ view, rng }) => agent.chooseCard(view, rng) };
}

/** Every Hard v2 feature that helped or cost nothing: 32 worlds, touching, prune, margin, reads. */
const FULL = { ...HARD_TWO, worlds: 32, touching: true, prune: true, margin: true, reads: true };

/**
 * The settled Hard v2 seeing everything, and searching exactly once `depth`
 * or fewer building tricks remain (docs/notebook.md, entry 41): its one-ply
 * choice stands unless that choice cannot force a won scoring phase and
 * another card can. Against an imperfect opponent a position lost to perfect
 * defence is not lost, so then the one-ply choice stands too.
 */
function deepOracle(depth: number): LeagueAgent<GameState, PlayerView, Card> {
  const base = oracle('hard@2+settled', hardTwoAgent(SETTLED), 'all', false);
  return {
    ...base,
    id: `hard@2+settled/sees-all+end${depth}`,
    about: `hard@2+settled seeing everything, searching the last ${depth} building tricks exactly.`,
    act: (input) => {
      const pick = base.act(input);
      const s = input.state!;
      if (s.phase !== 'build' || s.stock.length / 2 > depth) return pick;
      return new EndSearch(input.seat as PlayerId).winningCard(s, [pick]) ?? pick;
    },
  };
}

/**
 * The reference panel (docs/league.md, the ledger; the owner's rule, 2026-10-10): frozen agents spanning the
 * field, rated together in compute run 20261012-140243-38260007761 (notebook 119), Elo with Hard v2 = 0. Every new
 * engine is rated by `challenge` against these, held fixed.
 */
const PANEL: Record<string, number> = { 'hard@4': 30, 'mo-ismcts/medium': 32, 'count@2/pimc': 12, 'bare/blind': 0, 'hard@2+settled': 0 };

export const whistLeague: League = {
  game: whistGame,
  panel: PANEL,
  agents: Object.fromEntries(
    [
      fair('random@1', 'Any legal card, at random.', randomAgent),
      fair('chart@1', 'The six-step flowchart (src/ai/chart.ts).', chartAgent),
      fair('easy@1', 'Medium, with a random card 30% of the time.', agentFor('easy')),
      fair('medium@1', 'Rules for both phases, with perfect memory.', agentFor('medium')),
      fair('hard@1', "Medium's building; the exact solver once the stock is gone.", solverAgent),
      // The settled Hard v2, the app's Hard since 2026-10-07 (docs/notebook.md, entry 61), frozen. Two fingerprint pairs, ~10 s.
      fair('hard@2+settled', "hard@2 at 32 worlds, with touching, prune and void reads: the app's Hard until Hard v4.", hardTwoAgent(SETTLED), true, 2),
      // PIMC by the card count (docs/notebook.md, entries 71-73): the owner's candidate for Hard v4. Live.
      fair('count', 'Hard v2\'s guessing; each card judged by finishing the trick against the worst reply, then the card count.', countAgent(), false),
      fair('count+end3', 'count, with the exact end search for the last three building tricks.', countAgent(undefined, { ...ENDGAME_RACE, depth: 3 }), false),
      fair('count+end3/w16', 'count+end3 trying at most 16 deals in the end search (every deal when there are 16 or fewer): notebook 90.', countAgent(undefined, { ...ENDGAME_RACE, worlds: 16, exhaustive: 16, depth: 3 }), false),
      fair('count+end2', 'count, with the exact end search for the last two building tricks: notebook 91.', countAgent(undefined, { ...ENDGAME_RACE, depth: 2 }), false),
      fair('count+end2/w16', 'count+end2 trying at most 16 deals in the end search: notebook 91.', countAgent(undefined, { ...ENDGAME_RACE, worlds: 16, exhaustive: 16, depth: 2 }), false),
      fair('count-rich', 'count on the rich card count (docs/notebook.md, entry 78).', countAgent({ ...COUNT, weights: COUNT_RICH_WEIGHTS }), false),
      // Entry 82's sweeps, without end3: the count's imagined deals, and how far each is played on before the count scores it.
      ...[16, 64, 128].map((w) => fair(`count+w${w}`, `count with ${w} imagined deals.`, countAgent({ ...COUNT, worlds: w }), false)),
      ...[2, 3, 4, 5].map((d) => fair(`count+d${d}`, `count, each imagined deal played on for ${d} tricks by the count's own rule before it scores.`, countAgent({ ...COUNT, depth: d }), false)),
      fair('count+playout', "count playing each imagined deal out to the end of building by its own rule, then the solver: Hard v2 with the count in Medium's place.", countAgent({ ...COUNT, depth: Infinity }), false),
      // ISMCTS on the card count (docs/notebook.md, entry 84): one tree for the decision, not one search per imagined deal.
      fair('ismcts', 'ISMCTS: one tree over imagined deals, UCB1 with availability, the card count at the leaves, the solver after building.', ismctsAgent(), false),
      // Entry 85: the count for the first moves, another engine from move 7 or 10 on.
      ...[7, 10].flatMap((m) => [
        fair(`count→ismcts@${m}`, `the count for moves 1–${m - 1}, ISMCTS from move ${m}.`, byMove(countAgent(), ismctsAgent(), m), false),
        fair(`count→hard2@${m}`, `the count for moves 1–${m - 1}, the settled Hard v2 from move ${m}.`, byMove(countAgent(), hardTwoAgent(SETTLED), m), false),
      ]),
      ...([2, 3, 5, Infinity] as const).map((d) => {
        const id = d === Infinity ? 'count+playout+end3' : `count+d${d}+end3`;
        return fair(id, `${id.replace('+end3', '')}, with the exact end search for the last three building tricks.`, countAgent({ ...COUNT, depth: d }, { ...ENDGAME_RACE, depth: 3 }), false);
      }),
      // The teacher (docs/notebook.md, entry 56): hard@2+settled+end3, frozen. One fingerprint pair is ~10 s.
      fair('hard@3', 'hard@2+settled, searching the last 3 building tricks exactly in every deal they could be.', hardThreeAgent(), true, 1),
      // The ingredients tournament (docs/notebook.md, entries 95-96): every search with every evaluation, all
      // playing the scoring phase by Solve. Live.
      ...tournamentAgents(),
      // Hard v4 (docs/notebook.md, entries 92-94): PIMC(32, Count) → PIMC(16, Solve) @12, the app's Hard. Frozen.
      fair('hard@4', "PIMC(32, Count), then the exact end search over at most 16 deals for moves 12 and 13: the app's Hard.", hardFourAgent(), true, 2),
      // Experiments on a version are `version+tweak`; a version number is kept for what is settled and frozen.
      // Medium's rules weighing cards by their solved worth, and as tuned by SPSA (knowledge.ts). Live.
      fair('medium@1+solved', "medium@1's rules, pricing cards by what the solver says they are worth.", { name: 'medium@1+solved', chooseCard: (view) => heuristicChoice(view, solvedValue) }, false),
      fair('medium@1+spsa', "medium@1's rules, pricing cards as tuned for winning by SPSA.", { name: 'medium@1+spsa', chooseCard: (view) => heuristicChoice(view, spsaValue) }, false),
      fair('medium@1+spsa16', "medium@1's rules, one price table tuned by SPSA for 16,000 steps (the control).", { name: 'medium@1+spsa16', chooseCard: (view) => heuristicChoice(view, pricesFrom(SPSA16)) }, false),
      fair('medium@1+split', "medium@1's rules, pricing acquiring and spending apart, both tuned by SPSA.", { name: 'medium@1+split', chooseCard: (view) => heuristicChoice(view, pricesFrom(SPLIT_ACQUIRE), pricesFrom(SPLIT_SPEND)) }, false),
      fair('hard@1+spsa', "hard@1 building by medium@1+spsa's prices.", { name: 'hard@1+spsa', chooseCard: (view) => solverChoice(view) ?? heuristicChoice(view, spsaValue) }, false),
      // Live while it is tuned (src/ai/sampling.ts); frozen once it is settled.
      fair('hard@2', "Builds by simulation: imagines the unseen cards, plays each card out, solves the scoring phase; scores like hard@1.", hardTwoAgent(), false),
      // Hard v2's candidate improvements, each alone and together (docs/league.md).
      fair('hard@2+reads', 'hard@2, reading the opponent\'s voids when it imagines their hand.', hardTwoAgent({ ...HARD_TWO, reads: true }), false),
      fair('hard@2+playout', 'hard@2, its playouts seeing the whole imagined deal.', hardTwoAgent({ ...HARD_TWO, playout: 'clairvoyant' }), false),
      fair('hard@2+both', 'hard@2 with both: reads and clairvoyant playouts.', hardTwoAgent({ ...HARD_TWO, reads: true, playout: 'clairvoyant' }), false),
      fair('hard@2+w32', 'hard@2, imagining 32 deals a decision instead of 16.', hardTwoAgent({ ...HARD_TWO, worlds: 32 }), false),
      fair('hard@2+margin', 'hard@2, breaking ties on scoring tricks.', hardTwoAgent({ ...HARD_TWO, margin: true }), false),
      fair('hard@2+touching', 'hard@2, trying one of two touching cards.', hardTwoAgent({ ...HARD_TWO, touching: true }), false),
      fair('hard@2+prune', 'hard@2, dropping clearly losing cards halfway.', hardTwoAgent({ ...HARD_TWO, prune: true }), false),
      fair('hard@2+lean32', 'hard@2 at 32 worlds, with touching and prune to pay for them.', hardTwoAgent({ ...HARD_TWO, worlds: 32, touching: true, prune: true }), false),
      // The roundup (docs/league.md): everything that helped or was free, then each switched off (or on) in turn.
      ...Object.entries({
        full: FULL,
        'full-reads': { ...FULL, reads: false },
        'full+w64': { ...FULL, worlds: 64 },
        'full+playout': { ...FULL, playout: 'clairvoyant' as const },
        // The settled configuration, its playouts and tie-breaks priced as medium@1+spsa.
        'settled+spsa': { ...SETTLED, prices: spsaValue },
      }).map(([k, opt]) => fair(`hard@2+${k}`, `hard@2's roundup: ${k}.`, hardTwoAgent(opt), false)),
      // The settled Hard v2 with exact endings (docs/notebook.md, entry 47): the fair counterparts of the deep oracles.
      ...[1, 2, 3, 4].map((depth) =>
        fair(`hard@2+settled+end${depth}`, `hard@2+settled, searching the last ${depth} building tricks exactly in every deal they could be.`, hardTwoEndAgent(SETTLED, { ...ENDGAME, depth }), false),
      ),
      // The oracles (oracles.ts), each against its fair twin. Chart never looks at what is unseen, so a Chart oracle would be Chart.
      ...SIGHTS.map((sight) => oracle('medium@1', agentFor('medium'), sight)),
      ...SIGHTS.map((sight) => oracle('hard@1', solverAgent, sight)),
      ...SIGHTS.map((sight) => oracle('hard@2', hardTwoAgent(), sight, false)),
      // The information bound (docs/notebook.md, entry 36): the settled Hard v2, seeing more.
      ...SIGHTS.map((sight) => oracle('hard@2+settled', hardTwoAgent(SETTLED), sight, false)),
      ...[1, 2, 3, 4, 5, 6].map(deepOracle),
    ].map((a) => [a.id, a]),
  ),
};
