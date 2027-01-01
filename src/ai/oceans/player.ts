// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ocean’s Eleven's player (docs/decisions/0024-oceans-looks-at-every-card.md). Only the seat that is behind ever
 * chooses, and only between two things, so a decision is one look ahead (brain.ts): folding as it stands, against the
 * average over every card its deck could turn up. No order of the decks is imagined and nothing is played out.
 *
 * A level below Hard is the same player made to forget and misjudge (knobs.ts), as Hearts' are.
 */
import { FULL_DECK, type Card } from '../../engine/cards';
import { legalFromView, type Action, type OceansState, type OceansView, type Seat } from '../../engine/oceans';
import { shuffle, type Rng } from '../../engine/rng';
import { look, readBrain, type Brain, type BrainFile } from './brain';
import type { OceansKnobs } from './knobs';
import noWilds from './models/no-wilds.json';
import twosWild from './models/twos-wild.json';

export interface OceansAgent {
  readonly name: string;
  act(view: OceansView, rng: Rng): Action;
}

const FILES = { twos: twosWild, none: noWilds } satisfies Record<string, BrainFile>;
const brains = new Map<keyof typeof FILES, Brain>();

/** The networks for a choice of wild cards, read from their file the first time they are asked for. */
export function oceansBrain(wild: keyof typeof FILES): Brain {
  let b = brains.get(wild);
  if (!b) brains.set(wild, (b = readBrain(FILES[wild])));
  return b;
}

/**
 * The game as the deciding seat knows it: the decks' orders mean nothing to `look`, which weighs every card alike.
 * One that doesn't count knows how many cards are left but not which, so it supposes any that aren't on the table.
 */
function known(view: OceansView, rng: Rng, counts: boolean): OceansState {
  const deck = (seat: Seat): readonly Card[] =>
    counts ? view.left[seat] : shuffle(FULL_DECK.filter((c) => !view.rows[seat].includes(c)), rng).slice(0, view.left[seat].length);
  const { handIndex, dealer, phase, turn, ready, rows, score, results, winner, rules } = view;
  return { seed: 0, handIndex, dealer, phase, turn, ready, rows, score, results, winner, rules, decks: [deck(0), deck(1)], actions: [] };
}

/** A draw from the bell curve: mean 0, standard deviation 1 (Box and Muller). */
const bell = (rng: Rng): number => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

/** Ocean’s Eleven's player at the given knobs (a preset from knobs.ts, or the knob sheet's). */
export function oceansPlayer(name: string, k: OceansKnobs): OceansAgent {
  return {
    name,
    act(view, rng) {
      const legal = legalFromView(view);
      if (view.phase !== 'play' || legal.length === 0) return { type: 'flip' };
      if (!legal.includes('concede')) return { type: 'deal' };
      const { draw, fold } = look(oceansBrain(view.rules.wild), known(view, rng, k.counts));
      const felt = draw + k.nerve + (k.misjudges > 0 ? k.misjudges * bell(rng) : 0);
      return { type: felt >= fold! ? 'deal' : 'concede' };
    },
  };
}
