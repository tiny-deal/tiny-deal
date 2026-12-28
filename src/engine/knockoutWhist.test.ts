// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { suitOf, type Card } from './cards';
import { entryToDeal } from './houseRules';
import { specAt } from './spec';
import { applyAction, KNOCKOUT_WHIST_HOUSE, knockoutWhistSpec, knockoutWhistView, legalCards, legalFrom, mayKnock, newKnockoutWhistGame, nextIn, seatsAt, sizeOf, winningPlay, type Action, type KnockoutWhistRules, type KnockoutWhistState, type Seat } from './knockoutWhist';

const SEATS = seatsAt(4);
/** One move for whoever is to move: their first legal card, hearts for trump, or the next deal. */
function step(s: KnockoutWhistState): KnockoutWhistState {
  if (s.phase === 'handOver') return applyAction(s, { type: 'next' });
  if (s.phase === 'trump') return applyAction(s, { type: 'trump', suit: 'H' });
  return applyAction(s, { type: 'play', card: legalCards(s, s.turn)[0]! });
}
function until(s: KnockoutWhistState, stop: (s: KnockoutWhistState) => boolean): KnockoutWhistState {
  while (!stop(s)) s = step(s);
  return s;
}
const ended = (s: KnockoutWhistState) => s.phase === 'handOver' || s.phase === 'over';
const games = Array.from({ length: 60 }, (_, seed) => {
  const states = [newKnockoutWhistGame(seed)];
  while (states[states.length - 1]!.phase !== 'over') states.push(step(states[states.length - 1]!));
  return states;
});
const deals = games.flatMap((g) => g.flatMap((s, i) => (i > 0 && g[i - 1]!.phase === 'handOver' ? [{ before: g[i - 1]!, after: s }] : [])));

describe('Knockout Whist: the deal', () => {
  it('is seven cards each, the same for the same seed, and turns the next for trump', () => {
    const s = newKnockoutWhistGame(7);
    expect(s.hands.map((h) => h.length)).toEqual([7, 7, 7, 7]);
    expect(new Set([...s.hands.flat(), s.turned]).size).toBe(29);
    expect(s.trump).toBe(suitOf(s.turned!));
    expect(s.phase).toBe('play');
    expect(newKnockoutWhistGame(7)).toEqual(s);
    expect(newKnockoutWhistGame(8).hands).not.toEqual(s.hands);
  });

  it('is one card shorter each hand, to everyone still in and nobody else', () => {
    for (const { before, after } of deals) {
      expect(after.playing).toEqual(SEATS.map((s) => before.playing[s] && before.tricksWon[s] > 0));
      expect(after.hands.map((h) => h.length)).toEqual(after.playing.map((p) => (p ? 7 - after.handIndex : 0)));
      expect(after.turned).toBeNull();
    }
  });

  /** Every deal but the first, by `version`, in whole games: the table before it and after. */
  const dealsBy = (version: number, seats: number, dog: string) =>
    Array.from({ length: 20 }, (_, seed) => {
      let s = knockoutWhistSpec.replay({ seed, dealer: seats - 1, actions: [{ type: 'rules', v: version, set: { ...(seats === 4 ? {} : { seats }), ...(dog === 'off' ? {} : { dog }) } } as unknown as Action] });
      const out: { before: KnockoutWhistState; after: KnockoutWhistState }[] = [];
      while (s.phase !== 'over') {
        const before = s;
        s = step(s);
        if (s.handIndex > before.handIndex) out.push({ before, after: s });
      }
      return out;
    }).flat();

  it.each([4, 5, 6].flatMap((n) => ['off', 'card', 'safe'].map((dog) => [n, dog] as const)))('%i, %s: passes only among those still in, and the next one in leads', (seats, dog) => {
    let dealerOut = 0;
    let dogDeals = 0;
    for (const { before, after } of dealsBy(3, seats, dog)) {
      expect(after.playing[after.dealer]).toBe(true);
      expect(after.dealer).toBe(nextIn(before.dealer, after.playing));
      expect(knockoutWhistSpec.nextDealer(before)).toBe(after.dealer);
      expect(after.leader).toBe(nextIn(after.dealer, after.playing));
      if (!after.playing[before.dealer]) dealerOut++;
      if (after.dogs[after.dealer]) dogDeals++;
    }
    expect(dealerOut).toBeGreaterThan(0);
    expect(dogDeals > 0).toBe(dog === 'card');
  });

  it('is by version 3 in a new game', () => expect(entryToDeal(KNOCKOUT_WHIST_HOUSE, {})).toMatchObject({ v: 3 }));

  it('by version 2, passes round the whole table, in or out', () => {
    for (const { before, after } of dealsBy(2, 4, 'off')) expect(after.dealer).toBe((before.dealer + 1) % 4);
  });

  it('by version 1, passes to the left, to a player just knocked out too, so that the next one in leads', () => {
    expect(deals.some(({ after }) => after.playing.includes(false))).toBe(true);
    const left = (from: Seat, playing: readonly boolean[]) => [1, 2, 3, 4].map((d) => (from + d) % 4).find((s) => playing[s]);
    expect(deals.some(({ after }) => !after.playing[after.dealer])).toBe(true);
    for (const { before, after } of deals) {
      expect(after.dealer).toBe(left(before.dealer, before.playing));
      expect(knockoutWhistSpec.nextDealer(before)).toBe(after.dealer);
      expect(after.leader).toBe(left(after.dealer, after.playing));
    }
  });
});

describe('Knockout Whist: trump', () => {
  it('is named by whoever took the most tricks, before anyone plays', () => {
    for (const { before, after } of deals) {
      const most = Math.max(...before.tricksWon);
      const tops = SEATS.filter((s) => before.tricksWon[s] === most);
      expect(tops).toContain(after.chooser!.seat);
      expect(after.chooser!.tied).toEqual(tops.length > 1 ? tops : []);
      expect([after.phase, after.trump, after.turn]).toEqual(['trump', null, after.chooser!.seat]);
      const named = applyAction(after, { type: 'trump', suit: 'C' });
      expect([named.phase, named.trump, named.turn]).toEqual(['play', 'C', after.leader]);
      expect(() => applyAction(named, { type: 'trump', suit: 'C' })).toThrow();
    }
  });

  it('is cut for on a tie, and anyone tied may win the cut', () => {
    const cuts = deals.flatMap(({ after }) => (after.chooser!.tied.length ? [after.chooser!] : []));
    const places = new Set(cuts.map((c) => c.tied.indexOf(c.seat)));
    expect(cuts.length).toBeGreaterThan(10);
    expect(places.size).toBeGreaterThan(1);
  });

  it('beats the suit led, which beats a throw-off', () => {
    const plays = (...cards: Card[]) => cards.map((card, i) => ({ seat: SEATS[i]!, card }));
    expect(winningPlay(plays('TH', 'QH'), 'S').card).toBe('QH');
    expect(winningPlay(plays('TH', 'AD'), 'S').card).toBe('TH');
    expect(winningPlay(plays('AH', '2S', 'KH'), 'S').card).toBe('2S');
  });
});

describe('Knockout Whist: a trick', () => {
  it('must be followed, by anyone who can', () => {
    expect(legalFrom(['AS', 'KH', '9H'], 'H')).toEqual(['KH', '9H']);
    expect(legalFrom(['AS', 'KH'], 'D')).toEqual(['AS', 'KH']);
    expect(legalFrom(['AS', 'KH'], null)).toEqual(['AS', 'KH']);
  });

  it('has a card from everyone in, and is led next by its winner', () => {
    for (const s of games.flat().filter(ended)) {
      s.tricks.forEach((t, i) => {
        expect(t.plays.map((p) => p.seat).sort()).toEqual(SEATS.filter((x) => s.playing[x]));
        if (i > 0) expect(t.leader).toBe(s.tricks[i - 1]!.winner);
      });
    }
  });
});

describe('Knockout Whist: the end', () => {
  it('comes when one is left, at the latest with the one-card hand', () => {
    for (const g of games) {
      const s = g[g.length - 1]!;
      const [winner] = s.winners;
      expect(s.winners).toHaveLength(1);
      expect(s.tricksWon[winner!]).toBe(7 - s.handIndex);
      expect(s.score[winner!]).toBe(s.handIndex + 1);
      expect(SEATS.filter((x) => s.score[x] >= s.score[winner!])).toEqual([winner]);
    }
    expect(games.some((g) => g[g.length - 1]!.handIndex === 6)).toBe(true);
  });

  it('says for each hand who took what, and who was already out', () => {
    const s = until(newKnockoutWhistGame(11), (x) => x.phase === 'over');
    s.results.forEach((r, i) => {
      expect(r.tricks.reduce<number>((n, t) => n + (t ?? 0), 0)).toBe(r.size);
      if (i > 0) for (const x of SEATS) expect(r.tricks[x] === null).toBe(!s.results[i - 1]!.tricks[x]);
    });
  });
});

it('Knockout Whist: the turned card is seen by everyone, so nobody imagines it in a hand', () => {
  const s = newKnockoutWhistGame(3);
  for (const seat of SEATS) {
    const v = knockoutWhistView(s, seat);
    expect(v.unseen).not.toContain(s.turned);
    expect(v.unseen).toHaveLength(52 - 7 - 1);
  }
});

describe('Knockout Whist: the Dog’s Life', () => {
  /** Whole games by a rule: a seat that may knock does so until `holdOut` tricks have gone. */
  const played = (dog: KnockoutWhistRules['dog'], holdOut = 9) =>
    Array.from({ length: 60 }, (_, seed) => {
      const states = [newKnockoutWhistGame(seed, 3, { seats: 4, dog })];
      for (let s = states[0]!; s.phase !== 'over'; states.push(s)) s = mayKnock(s, s.turn) && s.tricks.length < holdOut ? applyAction(s, { type: 'knock' }) : step(s);
      return states;
    });
  const none = (r: KnockoutWhistState['results'][number]) => SEATS.filter((s) => r.tricks[s] === 0);

  it('one card: goes to everyone who took nothing in the first hand anyone did, and to nobody after', () => {
    let dogs = 0;
    for (const g of [...played('card'), ...played('card', 0)]) {
      const { results } = g[g.length - 1]!;
      const first = results.findIndex((r) => none(r).length > 0);
      results.forEach((r, i) => {
        expect(r.spared).toEqual(i === first && r.size > 1 ? none(r) : []);
        if (i > 0) expect(r.dogs).toEqual(r.size > 1 ? results[i - 1]!.spared : []);
        // Out for good without a trick, on the one card or on a whole hand.
        if (i > 0) for (const s of SEATS) expect(r.tricks[s] === null).toBe(results[i - 1]!.tricks[s] === null || (none(results[i - 1]!).includes(s) && !results[i - 1]!.spared.includes(s)));
        dogs += r.dogs.length;
      });
    }
    expect(dogs).toBeGreaterThan(20);
  });

  it('one card: is dealt one, may be kept until the last trick, and must be played there', () => {
    for (const s of played('card').flat()) {
      if (s.phase !== 'play') continue;
      const may = s.dogs[s.turn] && s.tricks.length < sizeOf(s.handIndex) - 1;
      expect(mayKnock(s, s.turn)).toBe(may);
      if (!may) expect(() => applyAction(s, { type: 'knock' })).toThrow();
      if (s.tricks.length === 0 && s.trick.length === 0 && s.knocked.length === 0) expect(s.hands.map((h) => h.length)).toEqual(SEATS.map((x) => (!s.playing[x] ? 0 : s.dogs[x] ? 1 : sizeOf(s.handIndex))));
    }
  });

  it('one card: every trick is still played, led by the winner, or from its left when the one card won', () => {
    let won = 0;
    for (const g of played('card', 0))
      for (const s of g.filter(ended)) {
        expect(s.tricks).toHaveLength(sizeOf(s.handIndex));
        s.tricks.slice(1).forEach((t, i) => {
          const before = s.tricks[i]!;
          if (!s.results[s.results.length - 1]!.dogs.includes(before.winner)) return expect(t.leader).toBe(before.winner);
          won++;
          expect(t.leader).toBe([1, 2, 3].map((d) => (before.winner + d) % 4).find((x) => t.plays.some((p) => p.seat === x)));
        });
      }
    expect(won).toBeGreaterThan(0);
  });

  it('one card: asked to lead, it may knock, and the next to its left leads', () => {
    const asked = played('card').flat().filter((s) => s.phase === 'play' && s.trick.length === 0 && s.knocked.length === 1);
    expect(asked.length).toBeGreaterThan(0);
    for (const s of asked) {
      const next = step(s);
      const lead = next.trick[0] ?? next.tricks[next.tricks.length - 1]!.plays[0]!;
      expect([s.knocked[0], lead.seat]).toEqual([s.leader, s.turn]);
    }
  });

  it('safe first hand: nobody goes out on it, and everyone is dealt a whole second hand', () => {
    let spared = 0;
    for (const g of played('safe')) {
      const { results } = g[g.length - 1]!;
      expect(results[0]!.spared).toEqual(none(results[0]!));
      expect(results[1]!.tricks).not.toContain(null);
      expect(results.slice(1).every((r) => r.spared.length === 0 && r.dogs.length === 0)).toBe(true);
      spared += results[0]!.spared.length;
    }
    expect(spared).toBeGreaterThan(0);
  });

  it('places everyone by the order of knockout, those out in the same hand together', () => {
    for (const g of [...games, ...played('card', 0), ...played('safe')]) {
      const s = g[g.length - 1]!;
      const places = knockoutWhistSpec.standings!(s);
      const outIn = SEATS.map((x) => s.results.findIndex((r) => r.tricks[x] === 0 && !r.spared.includes(x)));
      for (const x of SEATS) {
        const won = s.winners.includes(x);
        const after = SEATS.filter((y) => s.winners.includes(y) || outIn[y]! > outIn[x]!).length;
        expect(places[x]).toEqual(won ? { place: 1, says: 'Last one in' } : { place: 1 + after, says: `Out in hand ${outIn[x]! + 1}` });
      }
    }
  });

  it('puts the winner above everyone, whoever was spared', () => {
    for (const g of [...played('card', 0), ...played('safe')]) {
      const s = g[g.length - 1]!;
      expect(s.winners).toHaveLength(1);
      expect(SEATS.filter((x) => s.score[x] >= s.score[s.winners[0]!])).toEqual(s.winners);
    }
  });
});

describe('Knockout Whist: five and six at the table', () => {
  it.each([5, 6])('%i: everyone is dealt seven, the deal goes round those still in, and one is left', (seats) => {
    const spec = specAt(knockoutWhistSpec, seats);
    for (let seed = 0; seed < 20; seed++) {
      for (const dog of ['off', 'card', 'safe']) {
        const entry = entryToDeal(KNOCKOUT_WHIST_HOUSE, { seats, dog }) as unknown as Action;
        let s = spec.apply(spec.newGame(seed, seats - 1), entry);
        expect(s.hands.map((h) => h.length)).toEqual(Array(seats).fill(7));
        expect(new Set([...s.hands.flat(), s.turned]).size).toBe(7 * seats + 1);
        while (s.phase !== 'over') {
          const before = s;
          s = step(s);
          if (s.handIndex > before.handIndex) expect(s.dealer).toBe(nextIn(before.dealer, s.playing));
        }
        expect(s.winners).toHaveLength(1);
        expect(spec.standings!(s).map((x) => x.place).sort()[0]).toBe(1);
        expect(spec.standings!(s)).toHaveLength(seats);
        expect(knockoutWhistSpec.replay(spec.record(s))).toEqual(s);
      }
    }
  });
});
