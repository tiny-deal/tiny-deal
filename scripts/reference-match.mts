// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A game's reference match (docs/plans/21-reference-matches.md): plays the app's own AIs in every seat over many
 * seeds and keeps the match that holds every decision type the game has (seen from your seat, 0), reaches the most
 * crowded table, and is shortest. Writes src/ui/<game>/reference.json: the match (seed, first Dealer, actions), the
 * first step of each decision type, and the most crowded step. A step is the table after that many actions.
 *
 *   npx tsx scripts/reference-match.mts oh-sht [seeds=200]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { mulberry32 } from '../src/engine/rng';
import { entryToDeal } from '../src/engine/houseRules';
import { ohShtSpec } from '../src/engine/specs';
import { forbiddenBid, handSizes, OH_SHT_HOUSE, ohShtView, trumpOf, type Action as OhShtAction, type OhShtState, type Seat } from '../src/engine/ohSht';
import { cardName, suitOf } from '../src/engine/cards';
import { ohShtLevel } from '../src/ai/ohSht/agent';
import * as H from '../src/engine/hearts';
import { easyHearts, mediumHearts } from '../src/ai/hearts/agent';
import * as W from '../src/engine/germanWhist';
import { blunderingAgent, heuristicAgent } from '../src/ai/agents';
import * as E from '../src/engine/euchre';
import { euchreAgentFor } from '../src/ai/euchre/agent';
import * as N from '../src/engine/ninetyNine';
import { easyNinetyNine, ninetyNineAt } from '../src/ai/ninetyNine/agent';
import * as O from '../src/engine/oceans';
import { isWild } from '../src/engine/poker';
import { oceansAgentFor } from '../src/ai/oceans/agent';
import { gameFolder } from '../src/gameFiles';
import { isGameKey } from '../src/rooms/protocol';
import type { Referee } from '../src/ui/referee';

const YOU: Seat = 0;
/** The names the replay draws (src/ui/ohSht/stage.ts, AI_NAMES). */
const OH_SHT_NAMES = ['You', 'Leslie', 'Theresa', 'Bonnie', 'Brenda'] as const;

const OH_SHT_KINDS = [
  'Your bid',
  'Your bid as the stuck Dealer',
  'Your lead',
  'You follow suit',
  'You trump in',
  'You throw off',
  'You make your bid',
  'You miss your bid',
  'You deal',
  'The game ends',
] as const;

/** Today's rules, which open its log as they do a table's (src/engine/houseRules.ts). */
const OH_SHT_RULES = entryToDeal(OH_SHT_HOUSE, {}) as unknown as OhShtAction;

function ohSht(): Referee<OhShtState, OhShtAction> {
  const agents = { 0: ohShtLevel('easy'), 1: ohShtLevel('medium'), 2: ohShtLevel('easy'), 3: ohShtLevel('medium'), 4: ohShtLevel('easy') } as const;
  return {
    out: 'src/ui/ohSht/reference.json',
    page: 'public/design/review/oh-sht/match.json',
    label(b, a, after) {
      if (a === OH_SHT_RULES) return 'Hands from three cards up';
      const who = (seat: Seat) => (seat === YOU ? 'You' : OH_SHT_NAMES[seat]);
      if (a.type === 'bid') return `${who(b.turn)} bid${b.turn === YOU ? '' : 's'} ${a.bid}`;
      if (a.type === 'play') return `${who(b.turn)} play${b.turn === YOU ? '' : 's'} ${cardName(a.card)}`;
      return `${who(after.dealer)} deal${after.dealer === YOU ? '' : 's'} hand ${after.handIndex + 1}`;
    },
    hand: (s) => s.handIndex + 1,
    kinds: OH_SHT_KINDS,
    start: (seed) => ({ state: ohShtSpec.newGame(seed, 4), dealer: 4 }),
    over: (s) => s.phase === 'over',
    act: (s, rng) => (s.rules.version === undefined ? OH_SHT_RULES : s.phase === 'handOver' ? { type: 'next' } : agents[s.turn].act(ohShtView(s, s.turn), rng)),
    apply: ohShtSpec.apply,
    kindsOf(b, a, after) {
      const out: { kind: string; at: 'before' | 'after' }[] = [];
      const mine = (kind: string) => out.push({ kind, at: 'before' });
      const seen = (kind: string) => out.push({ kind, at: 'after' });
      if (a.type === 'bid' && b.turn === YOU) mine(b.dealer === YOU && forbiddenBid(b) !== null ? 'Your bid as the stuck Dealer' : 'Your bid');
      if (a.type === 'play' && b.turn === YOU) {
        if (b.trick.length === 0) mine('Your lead');
        else {
          const led = suitOf(b.trick[0]!.card);
          if (suitOf(a.card) === led) mine('You follow suit');
          else mine(suitOf(a.card) === trumpOf(b) ? 'You trump in' : 'You throw off');
        }
      }
      if (after.results.length > b.results.length) {
        const r = after.results[after.results.length - 1]!.seats[YOU]!;
        seen(r.bid === r.tricks ? 'You make your bid' : 'You miss your bid');
      }
      if (a.type === 'next' && after.dealer === YOU) mine('You deal');
      if (after.phase === 'over') seen('The game ends');
      return out;
    },
    // The last hand, ten cards each, with a trick just completed (lying in the middle): the more seats with tricks on
    // their strips, and the more cards still in your hand, the more crowded.
    clutter(s) {
      if (s.handIndex !== handSizes(s.rules).length - 1 || s.phase !== 'play' || s.trick.length !== 0 || s.tricks.length === 0) return 0;
      const won = s.tricksWon.filter((n) => n > 0).length;
      return won * 100 + s.hands[YOU].length;
    },
  };
}


/** The names Hearts' replay draws (src/ui/hearts/stage.ts). */
const HEARTS_NAMES = ['You', 'Leslie', 'Theresa', 'Bonnie'] as const;

const HEARTS_KINDS = [
  'Your pass to the left',
  'Your pass to the right',
  'Your pass across',
  'A hand with no pass',
  'You lead the 2♣',
  'Your lead',
  'You follow suit',
  'You throw off a heart',
  'You throw off the queen',
  'You throw off something else',
  'You take the queen',
  'Someone shoots the moon',
  'You deal',
  'The game ends',
] as const;

function hearts(): Referee<H.HeartsState, H.Action> {
  const agents = [easyHearts, mediumHearts, easyHearts, mediumHearts] as const;
  const who = (seat: H.Seat) => HEARTS_NAMES[seat];
  return {
    out: 'src/ui/hearts/reference.json',
    page: 'public/design/review/hearts/match.json',
    kinds: HEARTS_KINDS,
    start: (seed) => ({ state: H.newHeartsGame(seed, 3), dealer: 3 }),
    over: (s) => s.phase === 'over',
    act: (s, rng) => (s.phase === 'handOver' ? { type: 'next' } : agents[s.turn].act(H.heartsView(s, s.turn), rng)),
    apply: H.applyAction,
    kindsOf(b, a, after) {
      const out: { kind: string; at: 'before' | 'after' }[] = [];
      const mine = (kind: string) => out.push({ kind, at: 'before' });
      const seen = (kind: string) => out.push({ kind, at: 'after' });
      if (a.type === 'pass' && b.turn === YOU) mine(b.direction === 'left' ? 'Your pass to the left' : b.direction === 'right' ? 'Your pass to the right' : 'Your pass across');
      if (a.type === 'next' && after.direction === 'hold') seen('A hand with no pass');
      if (a.type === 'play' && b.turn === YOU) {
        if (b.trick.length === 0) mine(a.card === H.OPENING_CARD ? 'You lead the 2♣' : 'Your lead');
        else if (suitOf(a.card) === suitOf(b.trick[0]!.card)) mine('You follow suit');
        else mine(suitOf(a.card) === 'H' ? 'You throw off a heart' : a.card === H.QUEEN_OF_SPADES ? 'You throw off the queen' : 'You throw off something else');
      }
      if (a.type === 'play' && after.tricks.length > b.tricks.length) {
        const t = after.tricks[after.tricks.length - 1]!;
        if (t.winner === YOU && t.plays.some((p) => p.card === H.QUEEN_OF_SPADES)) seen('You take the queen');
      }
      if (after.results.length > b.results.length && after.results[after.results.length - 1]!.shooter !== null) seen('Someone shoots the moon');
      if (a.type === 'next' && after.dealer === YOU) mine('You deal');
      if (after.phase === 'over') seen('The game ends');
      return out;
    },
    // A trick just won, lying in the middle: the more chips on the piles (hearts, the queen, the jack), the more crowded.
    clutter(s) {
      if (s.phase !== 'play' || s.trick.length !== 0 || s.tricks.length === 0) return 0;
      let chips = 0;
      for (const taken of s.taken) {
        if (taken.some((c) => suitOf(c) === 'H')) chips++;
        if (taken.includes(H.QUEEN_OF_SPADES)) chips++;
        if (taken.includes(H.JACK_OF_DIAMONDS)) chips++;
      }
      const piles = s.taken.filter((t) => t.length > 0).length;
      return chips * 100 + piles * 10 + s.hands[YOU].length;
    },
    label(b, a, after) {
      const me = (seat: H.Seat) => seat === YOU;
      if (a.type === 'pass') return me(b.turn) ? `You pass ${a.cards.map(cardName).join(' ')}` : `${who(b.turn)} chooses three`;
      if (a.type === 'play') return `${who(b.turn)} play${me(b.turn) ? '' : 's'} ${cardName(a.card)}`;
      return `${who(after.dealer)} deal${me(after.dealer) ? '' : 's'} hand ${after.handIndex + 1}`;
    },
    hand: (s) => s.handIndex + 1,
  };
}


const WHIST_KINDS = [
  'Your lead for the face-up card',
  'You follow for it',
  'You trump for it',
  'You throw off for it',
  'You win the face-up card',
  'You take the face-down card',
  'The stock runs out: turn your tricks over',
  'Your lead for points',
  'You follow suit for points',
  'You trump in for points',
  'You throw off for points',
  'The deal ends',
] as const;

function germanWhist(): Referee<W.GameState, W.Action> {
  // You play the heuristic with a slip now and then; the other chair plays it straight.
  const agents = [blunderingAgent(0.15), heuristicAgent] as const;
  const who = (p: W.PlayerId) => (p === 0 ? 'You' : 'Leslie');
  return {
    out: 'src/ui/whistReference.json',
    page: 'public/design/review/german-whist/match.json',
    kinds: WHIST_KINDS,
    start: (seed) => ({ state: W.newGame(seed, 0), dealer: 0 }),
    over: (s) => s.phase === 'over',
    act: (s, rng) => ({ type: 'play', card: agents[s.turn].chooseCard(W.viewFor(s, s.turn), rng) }),
    apply: W.applyAction,
    kindsOf(b, a, after) {
      const out: { kind: string; at: 'before' | 'after' }[] = [];
      const mine = (kind: string) => out.push({ kind, at: 'before' });
      const seen = (kind: string) => out.push({ kind, at: 'after' });
      const build = b.phase === 'build';
      if (b.turn === 0) {
        if (b.trick.length === 0) mine(build ? 'Your lead for the face-up card' : 'Your lead for points');
        else {
          const led = suitOf(b.trick[0]!);
          const mineSuit = suitOf(a.card);
          const k = mineSuit === led ? 'follow' : mineSuit === b.trump ? 'trump' : 'throw';
          if (build) mine(k === 'follow' ? 'You follow for it' : k === 'trump' ? 'You trump for it' : 'You throw off for it');
          else mine(k === 'follow' ? 'You follow suit for points' : k === 'trump' ? 'You trump in for points' : 'You throw off for points');
        }
      }
      if (build && after.tricks.length > b.tricks.length) seen(after.tricks[after.tricks.length - 1]!.winner === 0 ? 'You win the face-up card' : 'You take the face-down card');
      if (b.phase === 'build' && after.phase !== 'build') seen('The stock runs out: turn your tricks over');
      if (after.phase === 'over') seen('The deal ends');
      return out;
    },
    // A build trick just won: the more evenly the build tricks are shared, the more groups pinned on both sides.
    clutter(s) {
      if (s.trick.length !== 0 || s.tricks.length === 0 || s.tricks.length > 13) return 0;
      const mine = s.tricks.filter((t) => t.winner === 0).length;
      return Math.min(mine, s.tricks.length - mine) * 100 + s.tricks.length;
    },
    label(b, a) {
      return `${who(b.turn)} play${b.turn === 0 ? '' : 's'} ${cardName(a.card)}`;
    },
    hand: () => 1,
  };
}


/** The names Euchre's replay draws (src/ui/euchre/stage.ts). */
const EUCHRE_NAMES = ['You', 'Leslie', 'Theresa', 'Bonnie'] as const;

const EUCHRE_KINDS = [
  'Round one: order it up, or pass',
  'Round one as Dealer: pick it up, or pass',
  'Round two: name trump, or pass',
  'Round two, stuck as Dealer',
  'Your discard as Dealer',
  'You go alone',
  'You sit out: your partner goes alone',
  'Your lead',
  'You follow suit',
  'You trump in',
  'You throw off',
  'Your side makes it',
  'A march: all five tricks',
  'A side is euchred',
  'You deal',
  'The game ends',
] as const;

function euchre(): Referee<E.EuchreState, E.Action> {
  // Your seat plays Medium, which goes alone when its hand earns it; the others play Easy, quick to play out.
  const agents = [euchreAgentFor('medium'), euchreAgentFor('easy'), euchreAgentFor('easy'), euchreAgentFor('easy')] as const;
  const who = (seat: E.Seat) => EUCHRE_NAMES[seat];
  return {
    out: 'src/ui/euchre/reference.json',
    page: 'public/design/review/euchre/match.json',
    kinds: EUCHRE_KINDS,
    start: (seed) => ({ state: E.newEuchreGame(seed, 3), dealer: 3 }),
    over: (s) => s.phase === 'over',
    act: (s, rng) => (s.phase === 'handOver' ? { type: 'next' } : agents[s.turn].act(E.euchreView(s, s.turn), rng)),
    apply: E.applyAction,
    kindsOf(b, a, after) {
      const out: { kind: string; at: 'before' | 'after' }[] = [];
      const mine = (kind: string) => out.push({ kind, at: 'before' });
      const seen = (kind: string) => out.push({ kind, at: 'after' });
      if (b.turn === YOU) {
        if (b.phase === 'bid1') mine(b.dealer === YOU ? 'Round one as Dealer: pick it up, or pass' : 'Round one: order it up, or pass');
        if (b.phase === 'bid2') mine(b.dealer === YOU ? 'Round two, stuck as Dealer' : 'Round two: name trump, or pass');
        if (b.phase === 'discard') mine('Your discard as Dealer');
        if ((a.type === 'orderUp' || a.type === 'call') && a.alone) mine('You go alone');
        if (a.type === 'play' && b.trump) {
          if (b.trick.length === 0) mine('Your lead');
          else {
            const led = E.effectiveSuit(b.trick[0]!.card, b.trump);
            const mineSuit = E.effectiveSuit(a.card, b.trump);
            mine(mineSuit === led ? 'You follow suit' : mineSuit === b.trump ? 'You trump in' : 'You throw off');
          }
        }
      }
      if (after.sittingOut === YOU && b.sittingOut !== YOU) seen('You sit out: your partner goes alone');
      if (after.results.length > b.results.length) {
        const r = after.results[after.results.length - 1]!;
        if (r.euchred) seen('A side is euchred');
        if (r.tricks[0] === 5 || r.tricks[1] === 5) seen('A march: all five tricks');
        if (!r.euchred && E.teamOf(r.maker) === 0) seen('Your side makes it');
      }
      if (a.type === 'next' && after.dealer === YOU) mine('You deal');
      if (after.phase === 'over') seen('The game ends');
      return out;
    },
    // A trick just won, lying in the middle: the more seats with tricks on their piles, the more crowded; a loner's
    // chips (the maker's, *loner*, *sits out*) count too.
    clutter(s) {
      if (s.phase !== 'play' || s.trick.length !== 0 || s.tricks.length === 0) return 0;
      const piles = new Set(s.tricks.map((t) => t.winner)).size;
      return piles * 100 + (s.alone ? 50 : 0) + s.hands[YOU].length;
    },
    label(b, a, after) {
      const me = b.turn === YOU;
      switch (a.type) {
        case 'pass':
          return `${who(b.turn)} pass${me ? '' : 'es'}`;
        case 'orderUp':
          return `${who(b.turn)} ${b.dealer === b.turn ? (me ? 'pick it up' : 'picks it up') : me ? 'order it up' : 'orders it up'}${a.alone ? ', alone' : ''}`;
        case 'call':
          return `${who(b.turn)} call${me ? '' : 's'} ${SUIT_WORD[a.suit]}${a.alone ? ', alone' : ''}`;
        case 'discard':
          return `${who(b.turn)} discard${me ? '' : 's'} ${me ? cardName(a.card) : 'a card'}`;
        case 'play':
          return `${who(b.turn)} play${me ? '' : 's'} ${cardName(a.card)}`;
        default:
          return `${who(after.dealer)} deal${after.dealer === YOU ? '' : 's'} hand ${after.handIndex + 1}`;
      }
    },
    hand: (s) => s.handIndex + 1,
  };
}

const SUIT_WORD: Record<string, string> = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };


/** The names Ninety-Nine's replay draws (src/ui/ninetyNine/stage.ts). */
const NN_NAMES = ['You', 'Leslie', 'Theresa'] as const;

const NN_KINDS = [
  'Your bid: three cards set aside',
  'The declaration round: declare, reveal, or pass',
  'You declare',
  'You reveal',
  'Another declares',
  'Another reveals: their hand on the table',
  'A deal with no trump',
  'Your lead',
  'You follow suit',
  'You trump in',
  'You throw off',
  'You make your bid',
  'You miss your bid',
  'You deal',
  'The game ends',
] as const;

function ninetyNine(): Referee<N.NinetyNineState, N.Action> {
  // Four imagined deals give odds in quarters: a half declares, three quarters reveal (yours), certainty reveals (the bold one's).
  // Your seat bids on a few imagined deals and offers readily, so the match holds a declaration and a revelation of
  // yours; the others play Easy, quick to play out, with a bolder one beside it.
  const you = ninetyNineAt('reference', { bidSamples: 4, playSamples: 4, declareAt: 0.5, revealAt: 0.75, slip: 0 });
  const bold = ninetyNineAt('bold', { bidSamples: 4, playSamples: 4, declareAt: 0.5, revealAt: 1, slip: 0.05 });
  const agents = [you, bold, easyNinetyNine] as const;
  const who = (seat: N.Seat) => NN_NAMES[seat];
  return {
    out: 'src/ui/ninetyNine/reference.json',
    page: 'public/design/review/ninety-nine/match.json',
    kinds: NN_KINDS,
    start: (seed) => ({ state: N.newNinetyNineGame(seed, 2), dealer: 2 }),
    over: (s) => s.phase === 'over',
    act: (s, rng) => (s.phase === 'handOver' ? { type: 'next' } : agents[s.turn].act(N.ninetyNineView(s, s.turn), rng)),
    apply: N.applyAction,
    kindsOf(b, a, after) {
      const out: { kind: string; at: 'before' | 'after' }[] = [];
      const mine = (kind: string) => out.push({ kind, at: 'before' });
      const seen = (kind: string) => out.push({ kind, at: 'after' });
      if (b.turn === YOU) {
        if (a.type === 'bid') mine('Your bid: three cards set aside');
        if (a.type === 'offer' || a.type === 'decline') mine('The declaration round: declare, reveal, or pass');
        if (a.type === 'play') {
          if (b.trick.length === 0) mine('Your lead');
          else {
            const led = suitOf(b.trick[0]!.card);
            mine(suitOf(a.card) === led ? 'You follow suit' : suitOf(a.card) === b.trump ? 'You trump in' : 'You throw off');
          }
        }
      }
      if (b.phase === 'declare' && after.phase === 'play') {
        if (after.declarer === YOU) seen(after.declaration === 'reveal' ? 'You reveal' : 'You declare');
        else if (after.declarer !== null) seen(after.declaration === 'reveal' ? 'Another reveals: their hand on the table' : 'Another declares');
        if (after.trump === null) seen('A deal with no trump');
      }
      if (after.results.length > b.results.length) {
        const r = after.results[after.results.length - 1]!.seats[YOU]!;
        seen(r.made ? 'You make your bid' : 'You miss your bid');
      }
      if (a.type === 'next' && after.dealer === YOU) mine('You deal');
      if (after.phase === 'over') seen('The game ends');
      return out;
    },
    // A trick just won, lying in the middle, with another's hand revealed on the table and every seat's tricks on its pile.
    clutter(s) {
      if (s.phase !== 'play' || s.trick.length !== 0 || s.tricks.length === 0) return 0;
      const piles = s.tricksWon.filter((n) => n > 0).length;
      const revealed = s.declaration === 'reveal' && s.declarer !== YOU ? 1 : 0;
      return revealed * 200 + piles * 100 + s.hands[YOU].length;
    },
    label(b, a, after) {
      const me = b.turn === YOU;
      switch (a.type) {
        case 'bid':
          return me ? `You set aside ${a.cards.map(cardName).join(' ')} (bid ${N.bidOf(a.cards)})` : `${who(b.turn)} sets three aside`;
        case 'offer':
          return `${who(b.turn)} ${a.declaration === 'reveal' ? (me ? 'reveal' : 'reveals') : me ? 'declare' : 'declares'}`;
        case 'decline':
          return `${who(b.turn)} pass${me ? '' : 'es'}`;
        case 'play':
          return `${who(b.turn)} play${me ? '' : 's'} ${cardName(a.card)}`;
        default:
          return `${who(after.dealer)} deal${after.dealer === YOU ? '' : 's'} hand ${after.handIndex + 1}`;
      }
    },
    hand: (s) => s.handIndex + 1,
  };
}


const OCEANS_KINDS = [
  'Your choice: draw, or fold',
  'You fold',
  'You draw and pull ahead',
  'Level rows: both flip',
  'A wild two turns up',
  'A row past five cards: its best hand lifted',
  'Leslie folds',
  'You must draw: Leslie is on five',
  'You say you are ready to flip',
  'The game ends',
] as const;

function oceans(): Referee<O.OceansState, O.Action> {
  const agents = [oceansAgentFor('medium'), oceansAgentFor('easy')] as const;
  const who = (seat: O.Seat) => (seat === 0 ? 'You' : 'Leslie');
  const added = (b: O.OceansState, a: O.OceansState, seat: O.Seat) => (a.handIndex === b.handIndex ? a.rows[seat].slice(b.rows[seat].length) : a.rows[seat]);
  return {
    out: 'src/ui/oceans/reference.json',
    page: 'public/design/review/oceans-eleven/match.json',
    kinds: OCEANS_KINDS,
    start: (seed) => ({ state: O.newOceansGame(seed, 1), dealer: 1 }),
    over: (s) => s.phase === 'over',
    act: (s, rng) => (O.bothOwe(s.phase) ? { type: 'flip' } : agents[s.turn].act(O.oceansView(s, s.turn), rng)),
    apply: O.applyAction,
    kindsOf(b, a, after) {
      const out: { kind: string; at: 'before' | 'after' }[] = [];
      const mine = (kind: string) => out.push({ kind, at: 'before' });
      const seen = (kind: string) => out.push({ kind, at: 'after' });
      if (b.phase === 'play' && b.turn === YOU) {
        if (O.mayConcede(b)) mine('Your choice: draw, or fold');
        else mine('You must draw: Leslie is on five');
        if (a.type === 'concede') mine('You fold');
        if (a.type === 'deal' && (after.results.length > b.results.length ? after.results[b.results.length]!.winner === YOU : after.phase === 'play' && after.turn !== YOU)) seen('You draw and pull ahead');
      }
      if (b.phase === 'play' && b.turn === 1 && a.type === 'concede') seen('Leslie folds');
      if (b.phase === 'flip' && a.type === 'flip' && added(b, after, 0).length > 0 && added(b, after, 1).length > 0) seen('Level rows: both flip');
      if ([0, 1].some((seat) => added(b, after, seat as O.Seat).some(isWild))) seen('A wild two turns up');
      if (after.rows.some((r) => r.length > 5)) seen('A row past five cards: its best hand lifted');
      if (a.type === 'flip' && b.turn === YOU) mine('You say you are ready to flip');
      if (after.phase === 'over') seen('The game ends');
      return out;
    },
    // In play, both rows long: the shorter row first (up to nine, as long as a row commonly gets; a freak row of
    // thirty is not the table to sign off on), then both together.
    clutter(s) {
      if (s.phase !== 'play') return 0;
      return Math.min(s.rows[0].length, s.rows[1].length, 9) * 100 + Math.min(s.rows[0].length + s.rows[1].length, 20);
    },
    label(b, a, after) {
      if (a.type === 'concede') return `${who(b.turn)} fold${b.turn === YOU ? '' : 's'}`;
      const cards = ([0, 1] as O.Seat[]).flatMap((seat) => added(b, after, seat).map((c) => `${seat === YOU ? '' : 'L:'}${cardName(c)}`));
      if (a.type === 'flip') {
        if (cards.length === 0) return `${who(b.turn)} ${b.turn === YOU ? 'are' : 'is'} ready`;
        return `${b.phase === 'handOver' ? `Hand ${after.handIndex + 1}` : 'Both flip'} · ${cards.join(' ')}`;
      }
      return `${who(b.turn)} draw${b.turn === YOU ? '' : 's'} · ${cards.join(' ')}`;
    },
    hand: (s) => s.handIndex + 1,
  };
}

// Each game's referee is typed to its own state and actions; the runner below treats them alike.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const REFEREES: Record<string, () => Referee<any, any>> = { 'oceans-eleven': oceans, 'oh-sht': ohSht, hearts, 'german-whist': germanWhist, euchre, 'ninety-nine': ninetyNine };

const [game = 'oh-sht', seedsArg = '200'] = process.argv.slice(2);
/** A game made by `npm run new-game` keeps its referee beside its table, and names no places: they follow its key. */
async function refereeOf(key: string) {
  if (REFEREES[key]) return REFEREES[key]();
  if (!isGameKey(key)) throw new Error(`no game ${key}`);
  const folder = gameFolder(key);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { referee } = (await import(`../src/ui/${folder}/referee.ts`)) as { referee: Omit<Referee<any, any>, 'out' | 'page'> };
  return { ...referee, out: `src/ui/${folder}/reference.json`, page: `public/design/review/${key}/match.json` };
}
const ref = await refereeOf(game);

interface Played {
  seed: number;
  dealer: number;
  actions: unknown[];
  firsts: Record<string, number>;
  crowded: { step: number; score: number };
}

function play(seed: number): Played {
  const rng = mulberry32(seed * 7919 + 17);
  const start = ref.start(seed);
  const dealer = start.dealer;
  let state = start.state;
  const actions: unknown[] = [];
  const firsts: Record<string, number> = {};
  let crowded = { step: 0, score: -1 };
  while (!ref.over(state)) {
    const a = ref.act(state, rng);
    const after = ref.apply(state, a);
    actions.push(a);
    for (const k of ref.kindsOf(state, a, after)) firsts[k.kind] ??= k.at === 'before' ? actions.length - 1 : actions.length;
    const c = ref.clutter(after);
    if (c > crowded.score) crowded = { step: actions.length, score: c };
    state = after;
  }
  return { seed, dealer, actions, firsts, crowded };
}

const t0 = performance.now();
let best: Played | null = null;
const n = Number(seedsArg);
for (let seed = 1; seed <= n; seed++) {
  const p = play(seed);
  const covered = ref.kinds.filter((k) => p.firsts[k] !== undefined).length;
  const bestCovered = best ? ref.kinds.filter((k) => best!.firsts[k] !== undefined).length : -1;
  const better =
    !best ||
    covered > bestCovered ||
    // Crowding counts in hundreds (the chips and piles showing); within the same crowding, the shorter match wins.
    (covered === bestCovered &&
      (Math.floor(p.crowded.score / 100) > Math.floor(best.crowded.score / 100) ||
        (Math.floor(p.crowded.score / 100) === Math.floor(best.crowded.score / 100) &&
          (p.actions.length < best.actions.length || (p.actions.length === best.actions.length && p.crowded.score > best.crowded.score)))));
  if (better) best = p;
  if (seed % 20 === 0) process.stderr.write(`\r  ${seed}/${n} matches`);
}
process.stderr.write('\n');
const missing = ref.kinds.filter((k) => best!.firsts[k] === undefined);
const out = {
  game,
  chosen: `the best of ${n} matches by the app's AIs: every decision type${missing.length ? ` but ${missing.join(', ')}` : ''}, the most crowded table, the fewest steps`,
  seed: best!.seed,
  dealer: best!.dealer,
  steps: best!.actions.length,
  kinds: ref.kinds.filter((k) => best!.firsts[k] !== undefined).map((k) => ({ kind: k, step: best!.firsts[k] })),
  crowded: best!.crowded.step,
  actions: best!.actions,
};
for (const file of [ref.out, ref.page]) mkdirSync(dirname(file), { recursive: true });
writeFileSync(ref.out, JSON.stringify(out) + '\n');

// The page's summary: every step's label, where each hand starts, the decision types and the most crowded step.
{
  let state = ref.start(best!.seed).state;
  const labels: string[] = ['The deal'];
  const hands: { hand: number; step: number }[] = [{ hand: 1, step: 0 }];
  best!.actions.forEach((a, i) => {
    const after = ref.apply(state, a);
    labels.push(ref.label(state, a, after));
    if (ref.hand(after) !== ref.hand(state)) hands.push({ hand: ref.hand(after), step: i + 1 });
    state = after;
  });
  writeFileSync(ref.page, JSON.stringify({ game, chosen: out.chosen, seed: out.seed, steps: out.steps, kinds: out.kinds, crowded: out.crowded, hands, labels }) + '\n');
}
console.log(`${game}: seed ${out.seed}, ${out.steps} steps, crowded at ${out.crowded} (${best!.crowded.score}), missing [${missing.join(', ')}] · ${((performance.now() - t0) / 1000).toFixed(1)} s`);
