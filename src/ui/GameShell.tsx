// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The shell every game sits in: the felt, running to the top of the screen
 * with a thin band along its edge; the stage the table fills; the strip under
 * it; and the sheets that drawer up over the felt.
 *
 * It comes in two halves because a game's controller has to be built between
 * them: `useShell` owns what every game needs and none should repeat (the
 * preference load and save, the window title, the timing, which sheet is
 * open, the card fitter), the game then builds its controller from that
 * timing, and `ShellFrame` lays the result out.
 *
 * Every table is a room now (docs/plans/02-unify.md), solo included — so
 * `net` is never null. The band names the game, and the way out of it is the
 * same vote-to-stop everywhere: more than half of those playing ends it,
 * which is instant when you are the whole table, so that one case asks first
 * (the confirm below) rather than the game vanishing under a single tap.
 * When a game ends, however it ends, `GameOver` (rendered by `Root.tsx`, over
 * whatever is still on the felt) offers the next one — this shell no longer
 * knows about that at all.
 */
import { noteShown, stopCounting, type CueShown } from './teach/cue';
import { STAGE, stageParam, useBackdrop } from './stage';
import { FEATURES } from './features';
import { DEMO } from './demo/mode';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useSlowdown } from './xray/mode';
import { MotionProvider, timingFor, type Timing } from './motion/Motion';
import { Felt, FeltBar, TakeSeat } from './Felt';
import { gameLabel, type GameKey } from './gameList';
import type { RecordSoFar } from './games';
import { aiName, awayNote, coverName, endingNote } from './roomNames';
import { SeatClocksContext, useTurnClock } from './turnClock';
import { GONE, OFFLINE } from './useRoom';
import { Settings } from './Settings';
import { useSoloRecord, useFeedbackAttachment } from './shellRecords';
import { useTableParts } from './shellTable';
import { TableSheet } from './TableSheet';
import { Sheet } from './Sheet';
import { applyLook } from './look';
import { loadPrefs, savePrefs, type Prefs } from './storage';
import { LogFoot } from './ScoreSheet';
import { useWide } from './useWide';
import { Seg, Strip, type ScoreColumn } from './Strip';
import { useFitCards } from './useFitCards';
import type { RoomSeatContext } from './useRoomLink';
import { AiSeatsContext, useTableNews } from './aiSeats';
import { HandSortContext } from './handSort';
import { DoorSuitContext } from './kit/Kit';
import type { Suit } from '../engine/cards';

type SheetKind = 'log' | 'settings' | 'table' | null;

export interface ShellState {
  prefs: Prefs;
  setPrefs(p: Prefs): void;
  /** Animation and AI pacing, derived from the speed preference. Stable. */
  timing: Timing;
  sheet: SheetKind;
  setSheet(s: SheetKind): void;
  stage: RefObject<HTMLDivElement | null>;
}

export function useShell(title?: string): ShellState {
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  // Behind the splash, a table is scenery: it neither saves your settings nor names the page.
  const backdrop = useBackdrop();
  useEffect(() => {
    if (!backdrop) savePrefs(prefs);
    applyLook(prefs.look);
  }, [prefs, backdrop]);
  useEffect(() => {
    if (title && !backdrop) document.title = `${title} · tiny-deal`;
  }, [title, backdrop]);
  // Behind a game's home the match plays at the normal speed, whatever your own (its pace is set by its beat).
  const speed = backdrop ? 'normal' : prefs.speed;
  const slowdown = useSlowdown();
  const timing = useMemo(() => timingFor(speed, slowdown), [speed, slowdown]);
  const [sheet, setSheet] = useState<SheetKind>(null);
  const stage = useRef<HTMLDivElement>(null);
  useFitCards(stage);
  return { prefs, setPrefs, timing, sheet, setSheet, stage };
}

export interface StripLines {
  columns: readonly ScoreColumn[];
  /** The game's target, as short as it goes: *to 50*. */
  target?: readonly string[];
  /** The hand being played, from 1. */
  hand?: number;
  /** Said where the hand's number goes, instead of it: a set hand's *Try 3*. */
  note?: string;
  /** On a wide screen, the log under the scoreboard (events/EventLog.tsx → SideLog). */
  side?: ReactNode;
  meta: ReactNode;
  status: ReactNode;
  tone?: 'you' | 'quiet';
}

/** The deal the log is the history of: its seed and a link to it, in the log's footer. Shown only at a local table. */
export interface DealParts {
  what: 'deal' | 'game';
  seed: number;
  link: string;
}

/**
 * Where Teach me's band sits (plan 22): below the table, by your hand, unless a staged address asks for the top (the
 * placement board, `?cue=top`).
 */
const CUE_AT: 'top' | 'bottom' = STAGE && stageParam('cue') === 'top' ? 'top' : 'bottom';
/** A staged address may switch Teach me on for itself (the placement board, `?teach=teach`), never touching your settings. */
const STAGED_TEACH = STAGE ? ((t) => (t === 'teach' || t === 'remind' ? t : null))(stageParam('teach')) : null;
// A staged table (a board, a reference match) shows every cue, every time, and counts nothing; nor does a demo.
if (STAGE || DEMO) stopCounting();

export function ShellFrame({
  game,
  shell,
  strip,
  log,
  deal,
  net,
  record,
  cue,
  door,
  children,
}: {
  game: GameKey;
  /**
   * Teach me's line for this moment (plan 22), from the game's own cues and this player's level: null when none
   * applies. Drawn only when the player has Teach me on; a band of its own on the felt, held while it is on.
   */
  cue?: CueShown | null;
  /** What the game's door says and opens, when it isn't the game and its table's sheet: a set hand's name and goal. */
  door?: { label: string; onOpen(): void };
  shell: ShellState;
  strip: StripLines;
  log: ReactNode;
  deal: DealParts;
  /** The table this game is being played at — a real room, or this browser's
   *  own local one (docs/plans/02-unify.md). Never null: every table is a room. */
  net: RoomSeatContext;
  /** Set between hands and once the game is over: what a local table sends
   *  to the archive. A real room records itself on the server. */
  record?: RecordSoFar<unknown>;
  children: ReactNode;
}) {
  const { prefs, setPrefs, sheet, setSheet, stage } = shell;
  // Behind the splash no Teach me line shows, and none is counted; nothing is recorded. It plays at the normal
  // speed, about a move a second (the owner, 2026-12-20; it once played at your speed, 2026-10-25).
  const backdrop = useBackdrop();
  const teach = backdrop || (!FEATURES.teach && !STAGED_TEACH) ? 'off' : (STAGED_TEACH ?? prefs.teach);
  // Teach me's thinning (plan 22): each time a cue comes up at a move of yours, it counts towards going quiet.
  const cueId = teach === 'off' ? null : (cue?.id ?? null);
  useEffect(() => {
    if (cueId) noteShown(cueId);
  }, [cueId]);
  // The lab's opponents (src/ai/labDraw.ts): German Whist, Ninety-Nine and Euchre at a local table, when its player
  // has them on.
  const lab = FEATURES.lab && (game === 'german-whist' || game === 'ninety-nine' || game === 'euchre') && net.local && prefs.labOpponents;
  // Beside the felt, the strip has the height to show the log itself.
  const wide = useWide();
  // With the refresh on a laptop, the sheets open in the right-hand column, never over the felt (Astra, round 6).
  const docked = wide;
  const close = useCallback(() => setSheet(null), [setSheet]);
  // Trump's suit, for the door's wordmark, as the table's own trump chip shows it (Kit.tsx).
  const [doorSuit, setDoorSuit] = useState<Suit | null>(null);

  // What a solo table sends to the archive, and what feedback may carry (shellRecords.ts).
  useSoloRecord(game, net, record, backdrop);
  const attachment = useFeedbackAttachment(game, net, deal.seed);

  const view = net.room.room;
  // The table sheet's parts and every AI seat's level, from the room (shellTable.ts).
  const { table, lapsed, aiSeats } = useTableParts(game, net, lab);
  const clocks = useTurnClock(net);
  const news = useTableNews(view, net.room.me?.you ?? null);

  const bar = <FeltBar game={door?.label ?? gameLabel(game)} suit={doorSuit} onTable={door?.onOpen ?? (() => setSheet('table'))} open={sheet === 'table' ? 'title' : sheet === 'settings' ? 'gear' : null} onSettings={() => setSheet('settings')} onHome={table.leaves ? () => setSheet('table') : table.goHome} />;

  // Who the AI is covering leads the second line, where the scoreboard's
  // detail goes, and so does a vote to end the game: both are information,
  // and the strip holds information.
  // Away yourself, an AI is playing for you: by its name, as your seat now says.
  const covered = view && net.watching && lapsed ? `${coverName(net.game, net.me, view.people)} is playing for you` : null;
  const away = covered ?? (view ? awayNote(view, net.game, net.me) : null);
  const ending = view && !net.watching ? endingNote(view, net.game, net.room.me?.you ?? null) : null;
  // Out of touch, nothing else the table says can be trusted: this is all it says.
  const cut = net.room.gone ? GONE : net.room.error === OFFLINE ? OFFLINE : null;
  // The strip says where the game is, not what just happened: the felt shows that, and the log keeps it (Astra, round
  // 14; the owner, 2026-12-21). The game's line of events is still there for a screen reader, unseen.
  const meta = (
    <>
      {cut ? (
        <Seg strong>{cut}</Seg>
      ) : away || ending || news ? (
        <>
          {news && <Seg strong>{news}</Seg>}
          {ending && <Seg strong>{ending}</Seg>}
          {away && <Seg strong>{away}</Seg>}
        </>
      ) : strip.note ? (
        <Seg>{strip.note}</Seg>
      ) : (
        // Unless the target already counts the hands (Oh Sh*t's *4/10*).
        strip.hand !== undefined && strip.hand > 0 && !strip.target?.some((t) => /\d\/\d/.test(t)) && <Seg>Hand {strip.hand}</Seg>
      )}
      <span className="strip__unseen">{strip.meta}</span>
    </>
  );

  // Watching (the owner, 2026-10-26): an AI's seat, its hand shown, and the tap that takes it; or your own, if you
  // were away, with the tap that takes it back.
  // A match played back (MatchTable.tsx) is watched from a player's chair, and there is no seat to take.
  const playedBack = backdrop && net.watching;
  const watchedName = net.watching && !playedBack ? (lapsed ? null : aiName(net.game, net.me)) : undefined;
  const take =
    watchedName === undefined ? null : (
      <TakeSeat
        stage={stage}
        label={watchedName === null ? 'Take my seat back' : `Take ${watchedName}’s seat`}
        onTake={() => void net.room.move(watchedName === null ? { type: 'rejoin' } : { type: 'take', seat: net.me })}
      />
    );
  const status = playedBack ? `${view?.people.find((p) => p.id === net.game.seats[net.me])?.name ?? aiName(net.game, net.me)}’s hand` : watchedName === undefined ? strip.status : watchedName === null ? `${covered}.` : `You’re watching ${watchedName}’s hand.`;

  const overlay = take;
  const sheets = (
    <>
      <Sheet open={sheet === 'log'} title="Game log" onClose={close} docked={docked}>
        {log}
        {/* A room's seed would tell anyone every hand at the table: solo only. */}
        {net.local && !net.puzzle && <LogFoot {...deal} />}
      </Sheet>
      <Sheet open={sheet === 'settings'} title="Player Settings" onClose={close} docked={docked}>
        <Settings prefs={prefs} onPrefs={setPrefs} game={game} attachment={attachment} />
      </Sheet>
      <Sheet open={sheet === 'table'} title={gameLabel(game)} onClose={close} docked={docked}>
        <TableSheet table={table} />
      </Sheet>
    </>
  );

  return (
    <MotionProvider speed={backdrop ? 'normal' : prefs.speed}>
      <Felt
        bar={bar}
        stage={stage}
        cue={teach === 'off' ? null : { line: cue?.line ?? null, at: CUE_AT }}
        overlay={overlay}
        watching={!!net.watching}
        away={covered !== null}
        strip={
          <div className={`strippanel ${docked && sheet ? 'strippanel--open' : ''}`}>
            <Strip columns={strip.columns} target={strip.target} hand={strip.hand} meta={meta} status={status} tone={strip.tone} onOpen={() => setSheet('log')} />
            {wide && strip.side}
            {docked && sheets}
          </div>
        }
      >
        <AiSeatsContext.Provider value={aiSeats}>
          <DoorSuitContext.Provider value={setDoorSuit}>
            <SeatClocksContext.Provider value={clocks}>
              <HandSortContext.Provider value={prefs.sort}>{children}</HandSortContext.Provider>
            </SeatClocksContext.Provider>
          </DoorSuitContext.Provider>
        </AiSeatsContext.Provider>
      </Felt>

      {!docked && sheets}
    </MotionProvider>
  );
}
