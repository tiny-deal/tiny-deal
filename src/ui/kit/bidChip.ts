// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What a seat's bid says on the felt, the one way every bid game says it (docs/design.md, *A bid's chip*): *Bid 2* while
 * the bidding goes on, then from the start of play its tricks over it, *0 / 2* and up. `bid` is the bid in words: *Nil*
 * stands alone while it is only said, and *?* is one you may not know. `counting` is the table's (useTrickTable), so
 * every seat's chip turns at once.
 */
export function bidChip(bid: number | string, tricks: number, counting: boolean): { text: string; title: string } {
  const hidden = bid === '?';
  if (!counting) return { text: bid === 'Nil' ? bid : `Bid ${bid}`, title: hidden ? 'Bid, not shown' : `Bid ${bid}` };
  const n = `${tricks} trick${tricks === 1 ? '' : 's'}`;
  return { text: `${tricks} / ${bid}`, title: hidden ? `${n}, bid unknown` : `${n} of a bid of ${bid}` };
}
