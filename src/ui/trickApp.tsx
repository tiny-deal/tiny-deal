// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A trick game's App, whole, from the game's own parts: the live table in the shell with its strip, line 2 and log,
 * and the reference match frozen at a step (`?stage=replay`, stage.ts), both on the same table. A game made by
 * `npm run new-game` is these parts and no more; the games before it wrote this out by hand, and a new one can too
 * once it needs something here is not (a choice held by the App, constructed scenes).
 */
import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { specAt, type TableSpec } from '../engine/spec';
import { SideLog } from './events/EventLog';
import { LineTwo } from './events/LineTwo';
import type { EventModel, Story } from './events/model';
import { useLineTwo, useShortNames, useStory } from './events/useStory';
import { gameLabel, type GameKey } from './gameList';
import type { RecordSoFar } from './games';
import { ShellFrame, useShell } from './GameShell';
import type { Timing } from './motion/Motion';
import { LONG_NAMES, REPLAY_NAMES, replayScene, type Reference, type Scene } from './replayScene';
import { nameSeats } from './roomNames';
import { STAGE, stagedTeach, stageParam, useStageStep } from './stage';
import { StagedPeople } from './StagedPeople';
import { dealUrl, needsConfirm } from './storage';
import type { StripParts } from './Strip';
import type { CueShown, TeachLevel } from './teach/cue';
import type { TrickState } from './trickController';
import type { RoomSeatContext } from './useRoomLink';

/** What every trick game's controller tells its table, beside the game's own moves. */
export interface TableController<State, Trick> {
  game: State;
  shownTrick: Trick | null;
  thinking: boolean;
  dealing: boolean;
  /** You may act right now. */
  yourTurn: boolean;
  /** The seat the table is waiting on to deal, once it is still; null otherwise. */
  toDeal: number | null;
  /** Nothing has been dealt yet: show no hands, no backs, nothing that was dealt. */
  undealt: boolean;
  /** You deal. Only when `toDeal` is you. */
  deal(): void;
  /** Between hands and once the game is over: what a local table sends to the archive. */
  record?: RecordSoFar<unknown>;
}

export interface TrickAppParts<State extends TrickState<Trick> & { readonly trick: readonly unknown[]; readonly hands: readonly unknown[] }, Action, Trick, C extends TableController<State, Trick>> {
  key: GameKey;
  spec: TableSpec<State, Action>;
  rotate(state: State, by: number): State;
  events: EventModel<State, Action>;
  /** Each seat's fallback name, and the record every label reads, written before the table draws (roomNames.ts). */
  compass: Readonly<Record<number, string>>;
  seatNames: Record<number, string>;
  /** The controller hook, live. */
  useGame(timing: Timing, net: RoomSeatContext): C;
  /** The same controller for a table that is a picture: `base`, and the game's own moves doing nothing. */
  frozen(base: TableController<State, Trick>): C;
  Table: ComponentType<{ c: C; confirm: boolean }>;
  Log: ComponentType<{ game: State; story: Story; names: readonly string[] }>;
  /** The strip's score columns (`c` for what the table has yet to show: rule 3), and the line a screen reader hears. */
  strip(game: State, c: C): StripParts;
  primary(c: C): { text: string; tone?: 'you' | 'quiet' };
  /** Teach me's line for this moment (src/ui/teach), once the game has cues. */
  cue?(c: C, level: TeachLevel): CueShown | null;
  reference: Reference<Action>;
}

const nothing = () => {};

export function trickApp<State extends TrickState<Trick> & { readonly trick: readonly unknown[]; readonly hands: readonly unknown[] }, Action, Trick, C extends TableController<State, Trick>>(
  parts: TrickAppParts<State, Action, Trick, C>,
): ComponentType<{ net: RoomSeatContext }> {
  const { key, spec, rotate, events, compass, seatNames, Table, Log } = parts;
  const useGame = parts.useGame;
  /** Everyone at the table drawn: a game may seat a range (spec.ts, `at`). */
  const seatsIn = (game: State) => Array.from({ length: game.hands.length }, (_, s) => s);

  /** The table in the shell, live or staged alike. */
  function Framed({ shell, net, c, staged }: { shell: ReturnType<typeof useShell>; net: RoomSeatContext; c: C; staged: boolean }) {
    const status = parts.primary(c);
    const seats = seatsIn(c.game);
    // What happened, from your chair: the log's, and line 2's since your last move.
    const story = useStory(specAt(spec, seats.length), rotate, staged ? 0 : net.me, events, c.game);
    const names = useShortNames(seats.map((s) => seatNames[s]!));
    const line2 = useLineTwo(story, staged ? 0 : shell.timing.play + shell.timing.settle, c.dealing || c.undealt);
    return (
      <ShellFrame
        game={key}
        shell={shell}
        net={net}
        strip={{
          ...parts.strip(c.game, c),
          hand: c.game.handIndex + 1,
          meta: <LineTwo chips={line2} names={names} />,
          side: <SideLog story={story} names={names} seats={seats.length} />,
          status: status.text,
          tone: status.tone,
        }}
        log={<Log game={c.game} story={story} names={names} />}
        deal={{ what: 'game', seed: c.game.seed, link: dealUrl(c.game.seed) }}
        record={c.record}
        cue={parts.cue?.(c, staged ? stagedTeach(shell.prefs.teach) : shell.prefs.teach)}
      >
        <Table c={c} confirm={needsConfirm(shell.prefs.confirmPlays)} />
      </ShellFrame>
    );
  }

  function Live({ net }: { net: RoomSeatContext }) {
    const shell = useShell(gameLabel(key));
    const c = useGame(shell.timing, net);
    // Before anything below reads a seat's name. See roomNames.ts.
    nameSeats(seatNames, compass, net);
    return <Framed shell={shell} net={net} c={c} staged={false} />;
  }

  /** The reference match at the step after the address's `#`. */
  function Replay({ net }: { net: RoomSeatContext }) {
    const step = useStageStep();
    const scene = useMemo(() => replayScene<State, Action, Trick>(spec, parts.reference, step), [step]);
    return <Staged key={step} net={net} scene={scene} long={stageParam('names') === 'long'} />;
  }

  /** A frozen point of a game on the real table, strip, log and sheets: no AI plays, no tap plays, nothing is recorded. */
  function Staged({ net, scene, long }: { net: RoomSeatContext; scene: Scene<State, Trick>; long: boolean }) {
    const shell = useShell(gameLabel(key));
    nameSeats(seatNames, compass, net);
    const seats = seatsIn(scene.game);
    for (const s of seats) seatNames[s] = (long ? LONG_NAMES : REPLAY_NAMES)[s]!;
    // A hand that has just ended gathers first; only then does the table wait on the next Dealer.
    const [toDeal, setToDeal] = useState(scene.gather ? null : scene.toDeal);
    useEffect(() => {
      if (!scene.gather) return;
      const t = window.setTimeout(() => setToDeal(scene.toDeal), 400);
      return () => window.clearTimeout(t);
    }, [scene]);
    const c = useMemo(() => {
      const { game, shownTrick, yourTurn } = scene;
      return parts.frozen({ game, shownTrick, yourTurn, toDeal, thinking: false, dealing: false, undealt: false, deal: nothing });
    }, [scene, toDeal]);
    return (
      <StagedPeople people={long ? seats.slice(1) : undefined}>
        <Framed shell={shell} net={net} c={c} staged />
      </StagedPeople>
    );
  }

  return function TrickApp({ net }: { net: RoomSeatContext }) {
    return STAGE === 'replay' ? <Replay net={net} /> : <Live net={net} />;
  };
}
