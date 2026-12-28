// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Where a finger goes to make a move: each game's actions as what a player would tap on its table. A game this doesn't
 * know, or an action it can't find, still gets played by `anyTap`, which takes whatever the table offers.
 */
import { SUIT_SYMBOL, type Card, type Suit } from '../../engine/cards';

/** Any game's action, as far as a tap needs it. */
export interface AnyAction {
  type: string;
  card?: Card;
  cards?: readonly Card[];
  suit?: Suit;
  trump?: Suit;
  alone?: boolean;
  bid?: number;
  marriage?: boolean;
  declaration?: string;
}

const seen = (e: Element) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
const table = () => document.querySelector('.stage .table');

/** A button on the felt by its words, as shown and on. */
export function button(words: RegExp): HTMLElement | null {
  const all = table()?.querySelectorAll<HTMLButtonElement>('button:not(:disabled, .card)') ?? [];
  return [...all].find((b) => seen(b) && words.test(b.innerText.trim())) ?? null;
}
const on = (selector: string) => [...(table()?.querySelectorAll<HTMLElement>(selector) ?? [])].find(seen) ?? null;
const inHand = (more: string) => on(`[data-anchor="hand"] .card--playable:not(.card--ghost)${more}`);
/** The button that plays what is lifted. Not *Premove*: the table isn't ready for it yet. */
const commit = () => {
  const b = on('.btn--play:not(:disabled)');
  return b && !/^(Premove|Deal|Choose)\b/.test(b.innerText.trim()) ? b : null;
};

/** The next tap towards `action`, or null while the table doesn't offer it. `last`: the move is made by it. */
export function tapFor(a: AnyAction): { el: HTMLElement; last: boolean } | null {
  const last = (el: HTMLElement | null) => el && { el, last: true };
  const first = (el: HTMLElement | null) => el && { el, last: false };
  if (a.cards) {
    // Hearts' pass, Ninety-Nine's bid: the cards one by one, then the button. A card lifted by somebody else goes back.
    const cards = a.cards;
    const wrong = [...document.querySelectorAll<HTMLElement>('.stage [data-anchor="hand"] .card--selected')].find((c) => !cards.includes(c.dataset.card as Card));
    if (wrong) return first(wrong);
    const missing = cards.find((c) => !on(`[data-anchor="hand"] .card--selected[data-card="${c}"]`));
    return missing ? first(inHand(`[data-card="${missing}"]`)) : last(commit());
  }
  switch (a.type) {
    case 'play':
    case 'discard': {
      if (a.marriage && a.card) return last(button(new RegExp(`^${SUIT_SYMBOL[a.card[1] as Suit]}.* marriage`)));
      const lifted = inHand(`.card--selected[data-card="${a.card}"]`);
      if (lifted) return last(commit());
      if (on(`[data-anchor="hand"] .card--premove[data-card="${a.card}"]`)) return null;
      // Where a tap plays at once, the move is made by this and the next look finds the turn gone.
      return first(inHand(`[data-card="${a.card}"]`));
    }
    case 'orderUp':
    case 'call': {
      const loner = on('.bid__loner input') as HTMLInputElement | null;
      const go = a.type === 'call' ? on(`.bid .btn--suit-${a.suit}`) : on('.bid__first > button');
      return go && loner && loner.checked !== a.alone ? first(loner) : last(go);
    }
    case 'trump':
      return last(on(`.bid .btn--suit-${a.suit}`));
    case 'offer':
      if (a.trump && button(/^Back$/)) return last(on(`.bid .btn--suit-${a.trump}`));
      return (a.trump ? first : last)(button(a.declaration === 'reveal' ? /^Reveal/ : /^Declare/));
    // A dog's life passed on: *Pass*, as the table says it.
    case 'knock':
    case 'pass':
    case 'decline':
      return last(button(/^Pass$/));
    case 'bid':
      return last(on(`:is(.osbids__n[aria-label="Bid ${a.bid}"], .spades-bids__n[data-n="${a.bid}"]):not(:disabled)`));
    case 'exchangeTrump':
      return last(button(/^Exchange/));
    case 'close':
      return last(button(/^Close the talon/));
    case 'flip':
      return last(button(/^Flip$/));
    case 'deal':
      return last(button(/^Draw$/));
    case 'concede':
      return last(button(/^Fold$/));
  }
  return null;
}

/** Whatever the table offers, for a game or an action `tapFor` has no words for. */
export function anyTap(): HTMLElement | null {
  const go = commit();
  if (go) return go;
  const buttons = [...(table()?.querySelectorAll<HTMLElement>('button:not(:disabled, .card)') ?? [])].filter((b) => seen(b) && !b.closest('.kit-name, [data-leaves]') && !/^Premove/.test(b.innerText));
  // Offered but off, it waits for cards to be chosen.
  const choosing = [...(table()?.querySelectorAll('.btn--play:disabled') ?? [])].some(seen);
  return (choosing ? null : (buttons.find((b) => !/^(Pass|Fold|Clear)\b/.test(b.innerText)) ?? buttons[0])) ?? inHand(':not(.card--selected, .card--premove)');
}
