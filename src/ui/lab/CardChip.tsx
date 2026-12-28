// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A card as the lab writes it: rank and suit, in the four-colour deck the
 * owner asked for in analysis (spades black, hearts red, diamonds blue, clubs
 * green). Small, for move lists and the assembly line.
 *
 * Two marks, each on its own channel (the owner, 2026-10-12): a trump is filled
 * gold, wherever a card is shown, so trumps are glanceable; the card that won
 * its trick has a light ring, in a trick log. Who played a card is told by where
 * it sits (the log's columns, the board's hands), not by its colour.
 */
const SUIT: Record<string, { glyph: string; name: string }> = {
  S: { glyph: '♠', name: 'spades' },
  H: { glyph: '♥', name: 'hearts' },
  D: { glyph: '♦', name: 'diamonds' },
  C: { glyph: '♣', name: 'clubs' },
};
const RANK: Record<string, string> = { T: '10' };

export function CardChip({ card, dim, mark, size = 'md', trump, won }: { card: string; dim?: boolean; mark?: boolean; size?: 'sm' | 'md'; trump?: string | boolean; won?: boolean }) {
  const suit = card.slice(-1);
  const rank = card.slice(0, -1);
  const s = SUIT[suit] ?? { glyph: suit, name: suit };
  const isTrump = trump === true || (typeof trump === 'string' && trump === suit);
  return (
    <span className={`cchip cchip--${s.name} cchip--${size} ${isTrump ? 'cchip--trump' : ''} ${won ? 'cchip--won' : ''} ${dim ? 'cchip--dim' : ''} ${mark ? 'cchip--mark' : ''}`} title={`${RANK[rank] ?? rank} of ${s.name}${isTrump ? ', a trump' : ''}${won ? ', won the trick' : ''}`}>
      {RANK[rank] ?? rank}
      {s.glyph}
    </span>
  );
}

export const suitGlyph = (suit: string) => SUIT[suit]?.glyph ?? suit;
export const suitName = (suit: string) => SUIT[suit]?.name ?? suit;
