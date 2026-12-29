// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What a game at a local table sends beyond the table (the design review's round 9, step 9: out of GameShell): the
 * record for the archive, and the game so far that feedback may carry. Side features (CLAUDE.md rule 9): the record
 * comes already built defensively (recordSoFar, games.ts), and nothing here throws into the game.
 */
import { useEffect, useMemo, useRef } from 'react';
import type { GameKey } from './gameList';
import type { RecordSoFar } from './games';
import type { Attachment } from './Feedback';
import { submitSolo } from './records';
import { countPlayed } from './visits';
import type { RoomSeatContext } from './useRoomLink';

export function useSoloRecord(game: GameKey, net: RoomSeatContext, record: RecordSoFar<unknown> | undefined, backdrop: boolean): void {
  // Send a local game to the archive as it goes: after each finished hand and
  // at the end (docs/records.md rule 6). Never for a real room: it records
  // itself, on the server.
  // A finished hand, at any table: somebody played today (visits.ts). There is a record only between hands.
  const handDone = record !== undefined && !backdrop && !net.watching && !net.puzzle;
  useEffect(() => {
    if (handDone) countPlayed();
  }, [handDone]);
  const sentRef = useRef<string | null>(null);
  useEffect(() => {
    if (!net.local || !record || backdrop || net.watching || net.puzzle) return;
    // The log names the last card's algorithm a moment after the table shows it: wait for that, and send once.
    if (net.room.logGame === net.game.number && net.room.log.length < record.actions.length) return;
    // Nothing here may throw into the game (rule 9): submitSolo catches its own failures, and this catches the rest.
    try {
      const key = JSON.stringify(record);
      if (sentRef.current === key) return;
      // Each AI move carries the algorithm that chose it (plan 17), which only
      // the table's log knows: the game's own record is just the moves.
      const log = net.room.logGame === net.game.number ? net.room.log : [];
      const actions = record.actions.map((a, i) => {
        const by = log[i]?.seat === a.seat ? log[i]?.by : undefined;
        return by ? { ...a, by } : a;
      });
      sentRef.current = key;
      submitSolo({ game, ...record, actions, assisted: net.assisted }).catch((error: unknown) => console.warn('Could not archive this game', error));
    } catch (error) {
      console.warn('Could not build this game for the archive', error);
    }
  }, [net.local, net.watching, net.puzzle, net.assisted, net.room.log, net.room.logGame, net.game.number, record, game, backdrop]);

}

export function useFeedbackAttachment(game: GameKey, net: RoomSeatContext, seed: number): Attachment | null {
  // Feedback may carry the game so far (Feedback.tsx), at a solo table only: a room's moves are other people's too.
  return useMemo<Attachment | null>(() => {
    if (!net.local || net.room.logGame !== net.game.number) return null;
    const log = net.room.log;
    return { moves: log.length, build: () => ({ game, seed, number: net.game.number, actions: log.map(({ seat, action, by }) => (by ? { seat, action, by } : { seat, action })) }) };
  }, [net.local, net.room.log, net.room.logGame, net.game.number, game, seed]);
}
