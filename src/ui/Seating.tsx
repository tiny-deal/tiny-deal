// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A game's screen (ADR 0023): where you land when you choose a game, and where a table is between games. One screen for
 * both, because alone or with friends it is the same table: its name, everyone at their seats, and what you can do in
 * the middle of them, with your own chair at the bottom as it will be in the game.
 *
 * Alone, the gold button deals at once: *Resume* when a game of it was left unfinished, else *Play now*. At a table
 * others can reach, it is *Ready*, and the table deals when everyone is (docs/flows.md: one table for everyone,
 * Arriving, the shuffle). Under it, one row each: inviting, the rules, and at a real table the shuffle. A row opens a
 * sheet; nothing here lists what is in it.
 *
 * The rules of a room (who is seated, what fits) are the server's, in src/rooms/table.ts. This renders them.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { gameEntry, type GameKey, type GameView, type PersonView, type RoomView } from '../rooms/protocol';
import { DEMO } from './demo/mode';
import { Felt, FeltBar } from './Felt';
import { CardBack, CardView } from './CardView';
import { InvitePanel, takeAsked } from './InvitePanel';
import { RulesSheet, rulesOffered } from './RulesSheet';
import type { LocalRoomExtra, PausedGame } from './useLocalRoom';
import { sortCards } from '../engine/cards';
import { gameLabel, homeHref } from './gameList';
import { inviteActions, saveName, soloHref, type InviteActions } from './rooms';
import { Settings } from './Settings';
import { Sheet } from './Sheet';
import { TableSheet, type TableParts } from './TableSheet';
import { applyLook } from './look';
import { loadPrefs, savePrefs, type Prefs } from './storage';
import { Seg, Strip, type ScoreColumn } from './Strip';
import { GONE, PACKED_UP, type RoomController } from './useRoom';
import type { Go } from './Root';
import { DEFAULT_LEVEL, DIFFICULTY_LABEL, type Level } from '../ai/types';
import { LevelDots, useLevelTap } from './useLevelTap';
import { useTableNews } from './aiSeats';
import { aiLines, aiName, aiPhrase } from './roomNames';

/** Where each seat sits, counting round the table from yours. */
const PLACES: Record<number, readonly string[]> = {
  2: ['bottom', 'top'],
  3: ['bottom', 'left', 'right'],
  4: ['bottom', 'left', 'top', 'right'],
  // Two across the top, or three, as the arc of seats has them (kit/ArcTable.tsx).
  5: ['bottom', 'left', 'topleft', 'topright', 'right'],
  6: ['bottom', 'left', 'topleft', 'top', 'topright', 'right'],
};

const nameOf = (view: RoomView, id: number | null, you: number | null): string =>
  id === null ? 'the AI' : id === you ? 'You' : view.people.find((p) => p.id === id)?.name || 'Guest';

/** "Miriam and Sam", "Miriam, Sam and Jo". */
function listed(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** How the last game ended, in a sentence: who won it, or that it was stopped. */
export function lastResult(view: RoomView, you: number | null): string | null {
  const last = view.games[view.games.length - 1];
  if (!last || !last.over) return null;
  const label = gameLabel(last.game);
  if (last.winners === null) return `${label}: stopped early`;
  if (last.winners.length === 0) return `${label} is over`;
  const names = [...new Set(last.winners.map((id) => nameOf(view, id, you)))];
  const who = listed(names);
  return `${who.charAt(0).toUpperCase()}${who.slice(1)} won ${label}`;
}

/** Seconds left on the table's countdown, ticking locally between polls. */
function useCountdown(view: RoomView | null): number | null {
  const resolveIn = view?.resolveIn ?? null;
  const [now, setNow] = useState(() => Date.now());
  // Each new view restarts the clock from what the server said, so clocks need not agree.
  const [deadline, setDeadline] = useState<number | null>(null);
  useEffect(() => {
    setDeadline(resolveIn === null ? null : Date.now() + resolveIn);
    setNow(Date.now());
  }, [view, resolveIn]);
  useEffect(() => {
    if (deadline === null) return;
    const t = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(t);
  }, [deadline]);
  if (deadline === null) return null;
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

/** The preferences, for the settings sheet: the same ones the games use. */
function usePrefs(): [Prefs, (p: Prefs) => void] {
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  useEffect(() => {
    savePrefs(prefs);
    applyLook(prefs.look);
  }, [prefs]);
  return [prefs, setPrefs];
}

const goHome = () => location.assign(homeHref());

/** The felt with a room's band, the same as a game's: the frame every room phase that isn't a game sits in. */
function RoomFelt({ title, table, strip, lobby, sheets, children }: { title: string; table?: TableParts; strip?: ReactNode; /** The game's own screen writes its name large, so the band's door to it waits for the deal. */ lobby?: boolean; sheets?: ReactNode; children: ReactNode }) {
  const [prefs, setPrefs] = usePrefs();
  const [open, setOpen] = useState<'title' | 'gear' | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const toTable = table && (() => setOpen('title'));
  // As in a game (GameShell.tsx): Home at once, or the table's sheet, which asks, where going leaves a seat.
  const onHome = table?.leaves ? toTable : goHome;
  return (
    <>
      <Felt bar={<FeltBar game={title} onTable={toTable} onHome={onHome} open={open} onSettings={() => setOpen('gear')} lobby={lobby} />} strip={strip}>
        {children}
      </Felt>
      <Sheet open={open === 'gear'} title="Player Settings" onClose={close}>
        <Settings prefs={prefs} onPrefs={setPrefs} />
      </Sheet>
      {table && (
        <Sheet open={open === 'title'} title={title} onClose={close}>
          <TableSheet table={table} />
        </Sheet>
      )}
      {sheets}
    </>
  );
}

/** The table's sheet between games: no game to end. Going anywhere from a real table leaves it. */
function tableParts(playing: string, code: string | null, invite: InviteActions): TableParts {
  return { playing, code, stop: null, invite, goHome, leaves: code !== null };
}

/**
 * What Home asked for (Root.tsx, `?go=`), done once your own table is set: `play` and `resume` are Ready at once, and alone
 * Ready deals; `table` opens a real room, as Invite does, and goes there, where Invite copies its link.
 */
function useGo(go: Go, code: string | null, room: RoomController, used?: () => void) {
  const done = useRef(false);
  const ready = !!room.room && !!room.me && room.room.phase === 'seating';
  useEffect(() => {
    if (!go || code || done.current || !ready) return;
    done.current = true;
    used?.();
    // Play now and Resume deal at once; Start a Table never reaches here (Root.tsx, OpenTable).
    if (go === 'play' || go === 'resume') void room.move({ type: 'ready', ready: true });
  }, [go, code, ready, room, used]);
}

/** The table with nothing on it yet: arriving, or a room that has gone. Never the second for a
 *  local table, which has nothing to lose. */
function Arriving({ code, room, game }: { code: string | null; room: RoomController; game: GameKey }) {
  return (
    <RoomFelt title={gameLabel(game)} lobby>
      <div className="seating seating--note">
        <h1 className="seating__title">{gameLabel(game)}</h1>
        <p className="seating__note" role="status">
          {room.gone ? PACKED_UP : (room.error ?? (code ? 'Taking your seat…' : 'Setting up the table…'))}
        </p>
        {room.gone && (
          <a className="btn btn--primary btn--play" href={soloHref(game)}>
            Play {gameLabel(game)}
          </a>
        )}
      </div>
    </RoomFelt>
  );
}

/** One thing to do, on a line of its own under the gold button. */
function Row({ name, label, note, opens, disabled, onClick }: { name: string; label: string; note?: string | null; /** It opens a sheet, or goes somewhere: the chevron. */ opens?: boolean; disabled?: boolean; onClick(): void }) {
  return (
    <button type="button" className={`seating__row seating__row--${name}`} disabled={disabled} aria-haspopup={opens ? 'dialog' : undefined} onClick={onClick}>
      <span>{label}</span>
      {note && <span className="seating__rownote">{note}</span>}
      {opens && <span className="seating__chev" aria-hidden="true" />}
    </button>
  );
}

/** What lies in front of you, alone: the pack, or the hand you left. Scenery: neither can be tapped. */
function InFront({ paused }: { paused: PausedGame | null }) {
  const hand = paused ? sortCards(paused.hand) : [];
  return (
    <div className="seating__cards" aria-hidden="true" inert>
      {hand.length > 0 ? (
        <div className="seating__hand" style={{ '--n': hand.length } as CSSProperties}>
          {hand.map((card, i) => (
            <CardView key={card} card={card} size="hand" style={{ '--i': i - (hand.length - 1) / 2 } as CSSProperties} />
          ))}
        </div>
      ) : (
        <div className="seating__pack">
          <CardBack size="hand" />
          <CardBack size="hand" />
          <CardBack size="hand" />
        </div>
      )}
    </div>
  );
}

/** The scoreboard of the game waiting to be resumed, in the strip it will have: yours first, then round the table. */
function pausedColumns(game: GameKey, paused: PausedGame): ScoreColumn[] {
  const name = (seat: number) => paused.names[seat] ?? 'You';
  const sides = gameEntry(game).teams ? [[0, 2], [1, 3]] : paused.scores.map((_, seat) => [seat]);
  return sides.map((seats) => ({ name: seats.map(name).join(' & '), total: paused.scores[seats[0]!] ?? '–', me: seats.includes(0) }));
}

export function Seating({
  code,
  room,
  local = null,
  game,
  go = null,
  goUsed,
}: {
  code: string | null;
  room: RoomController;
  /** What only your own table can do: resume. */
  local?: LocalRoomExtra | null;
  game: GameKey;
  go?: Go;
  /** Called once the arrival's ask is acted on, so it never acts again. */
  goUsed?(): void;
}) {
  const view = room.room;
  const me = room.me;
  useGo(go, code, room, goUsed);
  const seconds = useCountdown(view);
  // Who just changed an AI's level (plan 17): the strip says so, on every screen.
  const news = useTableNews(view, me?.you ?? null);
  /** Everyone seen in a chair at this seating. */
  const seen = useRef(new Set<number>());
  // Your own table opened this one to invite somebody: the panel comes up again here, saying what was done.
  const [asked] = useState(() => (code === null ? null : takeAsked()));
  const [sheet, setSheet] = useState<'invite' | 'rules' | null>(asked && 'invite');
  const shut = useCallback(() => setSheet(null), []);
  if (!view || !me || view.phase !== 'seating') return <Arriving code={code} room={room} game={game} />;

  const real = code !== null;
  const you = view.people.find((p) => p.id === me.you)!;
  const seated = view.people.filter((p) => p.role === 'seated');
  const aside = view.people.filter((p) => p.role === 'watching' || p.role === 'ghost');
  const lost = view.people.filter((p) => p.role === 'lapsed');
  // Lost from this table, not some game long ago: someone in the last game, or seated here since.
  for (const p of seated) seen.current.add(p.id);
  const lastSeats = view.games[view.games.length - 1]?.seats ?? [];
  const gone = lost.filter((p) => p.id !== me.you && (seen.current.has(p.id) || lastSeats.includes(p.id))).map((p) => p.name || 'Someone');
  // An unfinished game is shown as it was left, its own seats and names included, while you could resume it.
  const paused = (!real && you.role === 'seated' && local?.paused) || null;
  const waiting = paused && paused.names.length !== view.seating.length ? paused.names.map((name) => (name === null ? me.you : null)) : null;
  const preview = waiting ?? view.seating;
  const n = preview.length;
  const base = Math.max(0, preview.indexOf(me.you));
  const counting = view.resolveIn !== null && seconds !== null;
  const invite = inviteActions(code, room, view.statusQuo);
  const ready = (is: boolean) => void room.move({ type: 'ready', ready: is });

  const waitingOn = seated.filter((p) => !p.ready).map((p) => (p.id === me.you ? 'you' : p.name || 'someone'));
  const status =
    you.role === 'lapsed'
      ? 'You were away. Tap “I’m back” to sit down again.'
      : you.role === 'ghost'
        ? seated.length === 0
          ? 'You’re watching. The AIs can play without you.'
          : 'You’re watching. Sit down to play the next game.'
        : you.role === 'watching'
          ? 'The table is full. You’re watching this one.'
          : counting
            ? // The secret ballot: nothing here may say whether the vote is split.
              `Sitting in ${seconds}…`
            : waitingOn.length > 0
              ? // The gold outlines say it (ADR 0012); this is for whoever can't see them. The line keeps its height.
                <>
                  {'\u00a0'}
                  {real && <span className="strip__unseen">{`Waiting on ${listed(waitingOn)}.`}</span>}
                </>
              : 'Everyone is ready.';
  // Alone nobody is waited on, so the strip is two lines, not two and a blank.
  const line = !real && you.role === 'seated' && !room.error ? null : status;
  const result = lastResult(view, me.you);
  const strip = paused ? (
    <Strip columns={pausedColumns(view.statusQuo, paused)} meta={news ? <Seg strong>{news}</Seg> : (room.error ?? 'Unfinished game')} status={<span className="strip__unseen">You left a game unfinished.</span>} />
  ) : (
    <Strip
      score={result ?? (real ? 'Pull up a chair' : 'New game')}
      meta={
        <>
          {news && <Seg strong>{news}</Seg>}
          {gone.length > 0 && <Seg strong>{`${listed(gone)} ${gone.length === 1 ? 'is' : 'are'} away`}</Seg>}
          <Seg>{seated.length === 1 ? '1 player' : `${seated.length} players`}</Seg>
          {/* The recording notice lives in the strip (docs/design.md: your seat). */}
          <Seg>{view.recorded && !DEMO ? 'this game will be recorded' : 'this game won’t be recorded'}</Seg>
        </>
      }
      status={room.gone ? GONE : (room.error ?? line)}
      tone={you.role === 'seated' && !you.ready && real ? 'you' : undefined}
    />
  );

  // An invite says so (the owner, 2026-10-25, phase F's F2 A): whose table this is, until you are Ready. The table
  // is nobody's to own; the one who opened it is only who you were invited by.
  const opener = view.people.reduce<PersonView | null>((first, p) => (first === null || p.id < first.id ? p : first), null);
  const here = view.people.filter((p) => p.role === 'seated' || p.role === 'watching').length;
  const invited =
    real && opener && opener.id !== me.you && you.role === 'seated' && !you.ready
      ? `You’re at ${opener.name ? `${opener.name}’s` : 'a friend’s'} table · ${gameLabel(view.statusQuo)} · ${here} here`
      : null;
  const sheetName = (p: PersonView) => (p.id === me.you ? 'you' : p.name || 'someone');
  const table = { ...tableParts(`${gameLabel(view.statusQuo)}, between games`, code, invite), watching: aside.map(sheetName), away: lost.map(sheetName) };

  // The one gold button: what most people came to do. Its room is held when there is nothing to do but watch.
  const aisOnly = seated.length === 0;
  const main =
    you.role === 'lapsed'
      ? { label: 'I’m back', act: () => void room.move({ type: 'rejoin' }) }
      : you.role === 'seated' || (you.role === 'ghost' && aisOnly)
        ? you.ready
          ? { label: 'Wait, not yet', act: () => ready(false), ready: true }
          : you.role === 'ghost'
            ? { label: 'Watch the AIs play', act: () => ready(true) }
            : real
              ? { label: 'Ready', act: () => ready(true) }
              : paused
                ? { label: 'Resume', act: () => void local?.resume() }
                : { label: 'Play now', act: () => ready(true) }
        : null;
  const open = n - seated.length;
  const rules = view.rules && rulesOffered(view.statusQuo, real).length > 0;

  const others = Array.from({ length: n }, (_, i) => (base + i) % n).filter((seat) => preview[seat] !== me.you);
  const sheets = (
    <>
      <Sheet open={sheet === 'invite'} title="Invite friends" close="Back to Table" onClose={shut}>
        <InvitePanel real={real} invite={invite} asked={asked} />
      </Sheet>
      <Sheet open={sheet === 'rules'} title={real ? 'Table Rules' : 'My house rules'} close={real ? 'Back to Table' : 'Done'} onClose={shut}>
        <RulesSheet
          view={view}
          you={me.you}
          real={real}
          seated={seated.length}
          seats={view.seating.length}
          paused={paused !== null}
          onChoose={you.role === 'seated' ? (key, value) => void room.move({ type: 'rule', key, value }) : undefined}
        />
      </Sheet>
    </>
  );

  return (
    <RoomFelt title={gameLabel(view.statusQuo)} table={table} strip={strip} sheets={sheets} lobby>
      <div className={`seating ${real ? 'seating--shared' : ''}`}>
        <h1 className="seating__title">{gameLabel(view.statusQuo)}</h1>
        <div className={`seating__table seating__table--${n}`}>
          <div className="seating__others">
            {others.map((seat) => {
              const owner = preview[seat] ?? null;
              const place = PLACES[n]![(seat - base + n) % n]!;
              if (owner !== null) return <Seat key={seat} person={view.people.find((p) => p.id === owner) ?? null} place={place} />;
              return (
                <AiSeat
                  key={seat}
                  place={place}
                  name={paused?.names[seat] ?? view.names[seat] ?? 'AI'}
                  level={view.levels[seat] ?? DEFAULT_LEVEL}
                  // Players only: "Watchers don't have skin in the game." And only a chair the room has out.
                  onPick={you.role === 'seated' && !waiting ? (level) => void room.move({ type: 'level', seat, level }) : undefined}
                />
              );
            })}
          </div>
          <div className="seating__middle">
            {/* Its line is always held, so Ready clearing it moves nothing (rule 1). */}
            {real && <p className="seating__invited">{invited ?? ''}</p>}
            <div className="seating__main">
              {main && (
                <button type="button" className={`btn ${main.ready ? 'btn--quiet' : 'btn--primary'} btn--play seating__ready`} aria-pressed={real ? !!main.ready : undefined} onClick={main.act}>
                  {main.label}
                </button>
              )}
            </div>
            {paused && <Row name="play" label="Play now" note="New game" onClick={() => ready(true)} />}
            <Row name="invite" label="Invite friends" note={real ? (open > 0 ? `${open} ${open === 1 ? 'seat' : 'seats'} open` : 'Table full') : null} opens onClick={() => setSheet('invite')} />
            {rules && <Row name="rules" label={real ? 'Table Rules' : 'My house rules'} opens onClick={() => setSheet('rules')} />}
            {/* Held from the start, so a friend sitting down moves nothing. */}
            {real && n >= 3 && <Row name="shuffle" label="Shuffle seats" disabled={seated.length < 2} onClick={() => void room.move({ type: 'shuffle' })} />}
            {/* The secondary choice, quiet, under everything (the owner, 2026-10-26). */}
            <div className="seating__aside">
              {(you.role === 'seated' || you.role === 'ghost') && (
                <button type="button" className={`btn btn--quiet ${you.role === 'seated' ? 'seating__ghost' : 'seating__sit'}`} onClick={() => void room.move({ type: 'ghost', ghost: you.role === 'seated' })}>
                  {you.role === 'seated' ? 'Watch instead' : 'Sit down'}
                </button>
              )}
            </div>
          </div>
          <YourSeat you={you} room={room} counting={counting ? seconds : null} waited={real} />
          {!real && <InFront paused={paused} />}
        </div>
      </div>
    </RoomFelt>
  );
}

/**
 * An AI's seat (docs/plans/17-the-cast.md): the same box as every seat, its
 * name over its level. Tap it to
 * move the AI one level on, for everyone, at once (anarchy: any player may,
 * and the last tap stands); for a moment three dots show how many levels there
 * are and where it is. The box never resizes.
 */
function AiSeat({ place, name, level, onPick }: { place: string; name: string; level: Level; onPick?(level: Level): void }) {
  const { shown, dots, tap } = useLevelTap(level, onPick);
  const lines = aiLines(name, DIFFICULTY_LABEL[shown]);
  const body = (
    <>
      <span className="seat-s__name">{lines.top}</span>
      <span className="seat-s__mark">{lines.bottom}</span>
      <LevelDots base="seat-s" shown={shown} on={dots} />
    </>
  );
  if (!tap) return <div className={`seat-s seat-s--${place} seat-s--ai`}>{body}</div>;
  return (
    <button
      type="button"
      className={`seat-s seat-s--${place} seat-s--ai seat-s--pick`}
      data-level={shown}
      aria-label={`${aiPhrase(name, DIFFICULTY_LABEL[shown])}. Tap for the next level.`}
      onClick={tap}
    >
      {body}
    </button>
  );
}

/** A seat: the same box for everyone, the name over the second line (an AI's level, a person's state). */
function Seat({ person, place }: { person: PersonView | null; place: string }) {
  const waiting = person !== null && !person.ready;
  return (
    <div className={`seat-s seat-s--${place} ${person ? '' : 'seat-s--ai'} ${person?.ready ? 'seat-s--ready' : ''} ${waiting ? 'seat-s--waiting' : ''}`}>
      <span className="seat-s__name">{person ? person.name || 'Guest' : 'AI'}</span>
      {/* Not Ready is the gold outline and no words (ADR 0012), so the name has the middle of it to itself. */}
      {!waiting && <span className="seat-s__mark">{person ? '✓ Ready' : 'Medium'}</span>}
    </div>
  );
}

/** Your chair: the same box as every seat, your name on the first line, edited in place (tap it), your state on the second. */
function YourSeat({ you, room, counting, waited }: { you: PersonView; room: RoomController; counting: number | null; /** Others could be waiting on you: the gold outline says so. */ waited: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  // Arriving with no name: the one thing to do first is type it.
  const unnamed = useRef(you.name === '');
  useEffect(() => {
    if (unnamed.current) input.current?.focus();
  }, []);
  const shown = draft ?? you.name;
  const save = () => {
    const trimmed = shown.trim();
    if (trimmed && trimmed !== you.name) {
      saveName(trimmed);
      void room.move({ type: 'name', name: trimmed });
    }
    setDraft(null);
  };
  const seated = you.role === 'seated';
  const state = !seated ? (you.role === 'lapsed' ? 'away' : 'watching') : you.ready ? '✓ Ready' : null;
  return (
    <div className="seating__you">
      <div className={`seat-s seat-s--bottom seat-s--you ${you.ready ? 'seat-s--ready' : ''} ${waited && seated && !you.ready ? 'seat-s--waiting' : ''}`}>
        <form
          className="seat-s__form"
          onSubmit={(e) => {
            e.preventDefault();
            save();
            input.current?.blur();
          }}
        >
          <input
            ref={input}
            id="seat-name"
            className="seat-s__input"
            value={shown}
            placeholder="Your name"
            aria-label="Your name"
            maxLength={24}
            autoComplete="nickname"
            enterKeyHint="done"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={save}
          />
        </form>
        {state !== null && <span className="seat-s__mark">{counting !== null && you.ready ? `sitting in ${counting}` : state}</span>}
      </div>
    </div>
  );
}

/**
 * The table while a game is on that you aren't playing: watching, or lost and
 * able to come back with one tap.
 */
export function Watching({ code, room, game }: { code: string | null; room: RoomController; game: GameView }) {
  const view = room.room!;
  const youId = room.me?.you ?? null;
  const you = view.people.find((p) => p.id === youId);
  const lapsed = you?.role === 'lapsed';
  const label = gameLabel(game.game);
  const invite = inviteActions(code, room, game.game);
  const players = game.seats.map((id, seat) => (id === null ? aiName(game, seat) : view.people.find((p) => p.id === id)?.name || 'Guest'));
  const strip = (
    <Strip
      score={lapsed ? 'The AI is playing for you' : `${label} is being played`}
      meta={<Seg>{players.join(' · ')}</Seg>}
      status={lapsed ? 'Take your seat back to carry on from here.' : you?.role === 'ghost' ? 'You chose to watch. You can sit down between games.' : 'The table is full. You’re watching this one.'}
      tone={lapsed ? 'you' : undefined}
    />
  );
  // The table as it is being played: everyone at their place, from seat 0's
  // side (a watcher has no chair of their own), so a latecomer sees a game in
  // progress rather than an empty felt.
  const n = game.seats.length;
  const moves = room.logGame === game.number ? room.log.length : 0;
  const seatAt = (seat: number) => {
    const id = game.seats[seat] ?? null;
    const person = id === null ? null : (view.people.find((p) => p.id === id) ?? null);
    const away = person?.role === 'lapsed';
    return (
      <div key={seat} className={`seat-s seat-s--${PLACES[n]![seat]!} ${person ? '' : 'seat-s--ai'} ${id !== null && id === youId ? 'seat-s--you' : ''}`}>
        <span className="seat-s__name">{id !== null && id === youId ? 'You' : person ? person.name || 'Guest' : aiName(game, seat)}</span>
        <span className="seat-s__mark">{away ? 'away · AI playing' : seat === game.dealer ? 'dealt first' : person ? 'playing' : DIFFICULTY_LABEL[game.levels?.[seat] ?? DEFAULT_LEVEL]}</span>
      </div>
    );
  };
  return (
    <RoomFelt title={label} table={tableParts(`${label} is being played`, code, invite)} strip={strip}>
      <div className="seating">
        <div className={`seating__table seating__table--${n}`}>
          <div className="seating__others">{game.seats.map((_, seat) => seat).slice(1).map(seatAt)}</div>
          <div className="seating__middle watching__middle">
            <span className="watching__game">{label}</span>
            <span className="watching__progress">{moves === 0 ? 'just starting' : `${moves} ${moves === 1 ? 'move' : 'moves'} in`}</span>
          </div>
          <div className="seating__you">{seatAt(0)}</div>
        </div>
        <p className="seating__note">{lapsed ? `You were away, so the AI took your seat at ${label}.` : 'You’re watching.'}</p>
        {lapsed && (
          <button type="button" className="btn btn--primary btn--play seating__back" onClick={() => void room.move({ type: 'rejoin' })}>
            Take my seat back
          </button>
        )}
      </div>
    </RoomFelt>
  );
}

/**
 * A split vote, settled: which games had votes, which was drawn, and that it
 * was chance. Shown over the new table for a moment, then out of the way; a
 * tap dismisses it sooner. Every screen shows the same draw, because the
 * server drew it from the room's seed.
 */
export function DrawReveal({ game, onDone }: { game: GameView; onDone(): void }) {
  useEffect(() => {
    const t = window.setTimeout(onDone, 5500);
    return () => window.clearTimeout(t);
  }, [onDone]);
  const draw = game.draw;
  // The votes land face down under their options, on every screen at once;
  // then each drawn option turns up (docs/flows.md: votes are cards).
  let k = 0;
  const votes = (n: number) => (
    <span className="votes" aria-label={`${n} ${n === 1 ? 'vote' : 'votes'}`}>
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className="votes__card drawn__vote" style={{ '--k': k++ } as CSSProperties} aria-hidden="true" />
      ))}
    </span>
  );
  const total = draw.options.reduce((s, o) => s + o.votes, 0);
  const won = draw.options.find((o) => o.game === draw.winner)?.votes ?? 0;
  return (
    <div className="drawn" role="status" onClick={onDone}>
      <div className="drawn__card" style={{ '--land': `${total * 110 + 400}ms` } as CSSProperties}>
        <p className="drawn__title">The votes were split, so chance chose</p>
        <p className="drawn__winner">{gameLabel(draw.winner)}</p>
        <ul className="drawn__options drawn__options--game">
          {draw.options.map((o) => (
            <li key={o.game} className={`drawn__option ${o.game === draw.winner ? 'drawn__option--won' : ''}`}>
              <span className="drawn__name">{gameLabel(o.game)}</span>
              {votes(o.votes)}
              <span className="drawn__odds">{o.game === draw.winner ? 'drawn' : ''}</span>
            </li>
          ))}
        </ul>
        <p className="drawn__chance">
          {won} in {total} chance
        </p>
      </div>
    </div>
  );
}
