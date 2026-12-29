// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The table as the room has it (the design review's round 9, step 9: out of GameShell): the table sheet's parts (who
 * plays, the code, the vote to stop, the invite, the AIs) and every AI seat's level with the tap that moves it on.
 */
import { useCallback, useMemo } from 'react';
import { rulesInWords } from '../engine/houseRules';
import { HOUSE } from '../engine/specs';
import { DEFAULT_LEVEL, DIFFICULTY_LABEL } from '../ai/types';
import type { AiSeats } from './aiSeats';
import { gameLabel, homeHref, type GameKey } from './gameList';
import { PACE_RULE, paceOf } from '../rooms/pace';
import { ruleSaid } from './dealRules';
import { isUnattended } from '../rooms/sync';
import { aiLines, aiName, coverName } from './roomNames';
import { inviteActions } from './rooms';
import type { TableParts } from './TableSheet';
import { peopleIn, type RoomSeatContext } from './useRoomLink';

export function useTableParts(game: GameKey, net: RoomSeatContext, lab: boolean) {
  const view = net.room.room;
  // The vote to stop, counted among those playing this game — one person at a
  // local table, so it always passes, which is exactly why ending alone asks
  // first (the table sheet) rather than the game ending under a single tap.
  const invite = useMemo(() => inviteActions(net.local ? null : (view?.room ?? null), net.room, net.game.game), [net.local, net.room, net.game.game, view?.room]);
  const table = useMemo<TableParts>(() => {
    const playing = peopleIn(net);
    const mine = view?.people.find((p) => p.id === net.room.me?.you);
    return {
      playing: gameLabel(game),
      rules: [
        ...rulesInWords(HOUSE[net.game.game], net.room.logGame === net.game.number ? net.room.log[0]?.action : undefined),
        // Said whichever it is: unlike the game's own rules, nobody could know this one from the game's name.
        ...(net.local ? [] : [ruleSaid(net.game.game, PACE_RULE.key, paceOf(net.game.rules))!]),
      ],
      code: net.local ? null : (view?.room ?? null),
      stop:
        view && !net.watching
        ? {
            votes: playing.filter((p) => p.stop).length,
            of: playing.length,
            mine: !!mine?.stop,
            onToggle: () => void net.room.move({ type: 'stop', stop: !mine?.stop }),
          }
        : null,
      invite: invite.getUrl,
      afterInvite: invite.afterShare,
      goHome: () => location.assign(homeHref()),
      // A watcher leaves nobody's seat to an AI.
      leaves: !net.local && !net.watching,
      // Each AI, by name, with how it plays: visible, but secondary (flows.md: AI personas).
      ais: net.game.seats.flatMap((owner, seat) =>
        owner === null
          ? [aiLines(aiName(net.game, seat), lab ? 'Lab' : DIFFICULTY_LABEL[net.game.levels?.[seat] ?? DEFAULT_LEVEL])]
          : view && isUnattended(view, net.game, seat)
            ? [aiLines(coverName(net.game, seat, view.people), DIFFICULTY_LABEL[DEFAULT_LEVEL])]
            : [],
      ),
    };
  }, [net, view, invite, game, lab]);

  // Every AI at this table, by local seat: its level as it stands, and — for
  // a player — the tap that moves it on, for everyone (plan 17: anarchy).
  const lapsed = view?.people.find((p) => p.id === net.room.me?.you)?.role === 'lapsed';
  const aiSeats = useCallback<AiSeats>(
    (local) => {
      const n = net.game.seats.length;
      const seat = (local + net.me) % n;
      // Covering for somebody away, an AI plays at Medium and is nobody's to change: the seat is still theirs.
      if (net.game.seats[seat] !== null) return view && isUnattended(view, net.game, seat) ? { level: DEFAULT_LEVEL } : null;
      const level = net.game.levels?.[seat] ?? DEFAULT_LEVEL;
      // A lab engine plays it (src/ai/lab.ts): which one stays unsaid until the game is over.
      if (lab) return { level, label: 'Lab' };
      return { level, onPick: lapsed || net.watching || net.puzzle ? undefined : (level) => void net.room.move({ type: 'level', seat, level }) };
    },
    [net, view, lapsed, lab],
  );
  return { table, lapsed, aiSeats };
}
