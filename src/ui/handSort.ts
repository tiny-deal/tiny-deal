// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * How you like your hand sorted (Settings): *Trump first*, trump on the left
 * and the rest in alternating colours, or *Spades first*, ♠ ♥ ♣ ♦ whatever
 * trump is. A private preference, like the look: it changes your screen only.
 */
import { createContext, useContext } from 'react';

export type HandSort = 'trump' | 'spades';

export const HandSortContext = createContext<HandSort>('trump');

/** Whether trump leads your hand. */
export function useTrumpFirst(): boolean {
  return useContext(HandSortContext) === 'trump';
}
