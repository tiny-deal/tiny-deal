// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * One legal card, already lifted (the owner, 2026-10-03): when your turn
 * comes and only one card may be played, it rises by itself, so a single tap
 * on Play confirms it. It is only lifted, never played: a premove still
 * needs you to queue it before your turn. Lower it and it stays down for
 * the rest of that turn.
 */
import { useEffect, useRef } from 'react';
import type { Card } from '../engine/cards';

export function useLoneCard(opts: {
  /** Your turn to play, confirm is on, and nothing is queued or in flight. */
  on: boolean;
  /** The cards you may play now that are in your hand (none mid-flight). */
  legal: readonly Card[];
  selected: Card | null;
  select(card: Card): void;
  /** Changes with every turn, so each turn offers its lone card once. */
  turnKey: string | number;
}) {
  const { on, legal, selected, select, turnKey } = opts;
  const offered = useRef<string | number | null>(null);
  const lone = legal.length === 1 ? legal[0]! : null;
  useEffect(() => {
    if (!on || lone === null || offered.current === turnKey) return;
    offered.current = turnKey;
    if (selected === null) select(lone);
  }, [on, lone, selected, select, turnKey]);
}
