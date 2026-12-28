// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Play German Whist in the terminal against an AI. Handy for feeling out
 * rule or AI changes without touching the UI.
 *
 *   npm run play -- [easy|medium|hard] [seed]
 */
import * as readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { agentFor } from '../ai/agents';
import type { Difficulty } from '../ai/types';
import { cardName, isCard, rankOf, suitOf, SUIT_SYMBOL, displayOrder, type Card } from '../engine/cards';
import { faceUpCard, legalPlays, newGame, playCard, viewFor, type GameState } from '../engine/germanWhist';
import { mulberry32, randomSeed } from '../engine/rng';

const [levelArg = 'medium', seedArg] = process.argv.slice(2);
const level = (['easy', 'medium', 'hard'].includes(levelArg) ? levelArg : 'medium') as Difficulty;
const seed = seedArg ? Number(seedArg) : randomSeed();
const ai = agentFor(level);
const rng = mulberry32(seed);
const rl = readline.createInterface({ input: stdin, output: stdout });

function sortedHand(s: GameState): Card[] {
  const order = displayOrder(s.trump);
  return [...s.hands[0]].sort((a, b) => {
    const d = order.indexOf(suitOf(a)) - order.indexOf(suitOf(b));
    return d !== 0 ? d : rankOf(b) - rankOf(a);
  });
}

function show(s: GameState): void {
  const fu = faceUpCard(s);
  console.log('');
  console.log(`trump ${SUIT_SYMBOL[s.trump]}  phase ${s.phase}  score you ${s.score[0]} – ai ${s.score[1]}  stock ${s.stock.length}` + (fu ? `  face-up ${cardName(fu)}` : ''));
  if (s.trick.length === 1) console.log(`AI led ${cardName(s.trick[0]!)}`);
  console.log(`hand: ${sortedHand(s).map(cardName).join(' ')}`);
}

let s = newGame(seed, 0);
console.log(`German Whist vs ${ai.name} — deal #${seed}. Type a card like AS, TD, 9h.`);

while (s.phase !== 'over') {
  if (s.turn === 0) {
    show(s);
    const legal = legalPlays(s, 0);
    let card: Card | null = null;
    while (card === null) {
      const answer = (await rl.question('> ')).trim().toUpperCase();
      if (isCard(answer) && legal.includes(answer)) card = answer;
      else console.log(`legal: ${legal.map(cardName).join(' ')}`);
    }
    s = playCard(s, card);
  } else {
    const card = ai.chooseCard(viewFor(s, 1), rng);
    console.log(`AI plays ${cardName(card)}`);
    s = playCard(s, card);
  }
  const last = s.tricks[s.tricks.length - 1];
  if (s.trick.length === 0 && last && s.moves.length % 2 === 0) {
    const who = last.winner === 0 ? 'you' : 'AI';
    const took = last.faceUp ? ` — ${who} took ${cardName(last.faceUp)}` : '';
    console.log(`trick ${s.tricks.length}: ${cardName(last.cards[0])} ${cardName(last.cards[1])} → ${who}${took}`);
  }
}
console.log(`\n${s.winner === 0 ? 'You won' : 'AI won'} ${s.score[0]} – ${s.score[1]}`);
rl.close();
