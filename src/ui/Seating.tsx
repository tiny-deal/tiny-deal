// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A room's table between games: seating. Everyone who followed the link is
 * already in a chair; what's left is a name, a vote for the next game, and
 * Ready. When everyone is Ready the table counts down and deals — after a
 * moment in which the shuffle still works and a split vote is drawn
 * (docs/flows.md: one table for everyone, Arriving, the shuffle, next-game
 * anarchy).
 *
 * Your chair is at the bottom, as it will be in the game, and your name is
 * its label, edited in place. The others sit where the shuffle has put them.
 * The game choices are in the middle of the table, the invite along the top,
 * and the strip under the felt says who the table is waiting on — the same
 * three places a game uses for the same three kinds of thing.
 *
 * The rules (who is seated, what fits, how the draw goes) are the server's,
 * in src/rooms/table.ts. This renders them.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { CastMember, GameKey, GameView, PersonView, RoomView } from '../rooms/protocol';
import { DEMO } from './demo/mode';
import { Felt, FeltBar } from './Felt';
import { InviteCard } from './InviteCard';
import { TableRules } from './TableRules';
import { gameLabel, homeHref } from './gameList';
import { inviteActions, saveName, type InviteActions } from './rooms';
import { Settings } from './Settings';
import { Sheet } from './Sheet';
import { TableSheet, type TableParts } from './TableSheet';
import { applyLook } from './look';
import { loadPrefs, savePrefs, type Prefs } from './storage';
import { Seg, Strip } from './Strip';
import { GONE, type RoomController } from './useRoom';
import type { Go } from './Root';
import { DEFAULT_LEVEL, DIFFICULTY_LABEL, type Level } from '../ai/types';
import { LevelDots, useLevelTap } from './useLevelTap';
import { useTableNews } from './aiSeats';
import { aiLines, aiName, aiPhrase } from './roomNames';
import { sharedSince } from './roomCode';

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
function RoomFelt({ title, table, strip, children }: { title: string; table?: TableParts; strip?: ReactNode; children: ReactNode }) {
  const [prefs, setPrefs] = usePrefs();
  const [open, setOpen] = useState<'title' | 'gear' | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const toTable = table && (() => setOpen('title'));
  // As in a game (GameShell.tsx): Home at once, or the table's sheet, which asks, where going leaves a seat.
  const onHome = table?.leaves ? toTable : goHome;
  return (
    <>
      <Felt bar={<FeltBar game={title} onTable={toTable} onHome={onHome} open={open} onSettings={() => setOpen('gear')} />} strip={strip}>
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
    </>
  );
}

/** The table's sheet between games: no game to end. Going anywhere from a real table leaves it. */
function tableParts(playing: string, code: string | null, invite: InviteActions): TableParts {
  return { playing, code, stop: null, invite: invite.getUrl, afterInvite: invite.afterShare, goHome, leaves: code !== null };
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

/** Nothing to seat yet: arriving, or a room that has gone. Never true for a
 *  local table, which has nothing to arrive at or lose. */
function Arriving({ code, room, game }: { code: string | null; room: RoomController; game: GameKey }) {
  return (
    <RoomFelt title={gameLabel(game)}>
      <div className="seating seating--note">
        <p className="seating__note" role="status">
          {room.gone ? GONE : (room.error ?? (code ? 'Taking your seat…' : 'Setting up the table…'))}
        </p>
        {room.gone && (
          <a className="btn btn--primary btn--play" href={homeHref()}>
            Home
          </a>
        )}
      </div>
    </RoomFelt>
  );
}

export function Seating({
  code,
  room,
  game,
  go = null,
  goLocal,
  goUsed,
}: {
  code: string | null;
  room: RoomController;
  game: GameKey;
  go?: Go;
  goLocal?(cast: readonly CastMember[]): void;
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
  if (!view || !me || view.phase !== 'seating') return <Arriving code={code} room={room} game={game} />;

  const you = view.people.find((p) => p.id === me.you)!;
  const seated = view.people.filter((p) => p.role === 'seated');
  const aside = view.people.filter((p) => p.role === 'watching' || p.role === 'ghost');
  const lost = view.people.filter((p) => p.role === 'lapsed');
  // Lost from this table, not some game long ago: someone in the last game, or seated here since.
  for (const p of seated) seen.current.add(p.id);
  const lastSeats = view.games[view.games.length - 1]?.seats ?? [];
  const gone = lost.filter((p) => p.id !== me.you && (seen.current.has(p.id) || lastSeats.includes(p.id))).map((p) => p.name || 'Someone');
  const preview = view.seating;
  const n = preview.length;
  const base = Math.max(0, preview.indexOf(me.you));
  const counting = view.resolveIn !== null && seconds !== null;
  const invite = inviteActions(code, room, view.statusQuo);

  // Alone at a Table, a game played, and no link out since it ended: Ready takes it home (D1 A, the owner, 2026-10-26).
  const alone = view.people.filter((p) => p.role !== 'lapsed').length === 1;
  // Whether a link went out is read at the tap: a copy changes nothing on screen, so nothing here has drawn since.
  const home =
    code !== null && goLocal && alone && you.role === 'seated' && view.games.length > 0
      ? () => (sharedSince(code, view.games.length) ? void room.move({ type: 'ready', ready: true }) : goLocal(view.cast))
      : undefined;

  const waitingOn = seated.filter((p) => !p.ready).map((p) => (p.id === me.you ? 'you' : p.name || 'someone'));
  const status =
    you.role === 'lapsed'
      ? 'You were away. Tap “I’m back” to sit down again.'
      : you.role === 'ghost'
        ? seated.length === 0
          ? 'You’re watching. Ready deals the AIs a game.'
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
                  <span className="strip__unseen">{`Waiting on ${listed(waitingOn)}.`}</span>
                </>
              : 'Everyone is ready.';
  const result = lastResult(view, me.you);
  const strip = (
    <Strip
      score={result ?? 'Pull up a chair'}
      meta={
        <>
          {news && <Seg strong>{news}</Seg>}
          {gone.length > 0 && <Seg strong>{`${listed(gone)} ${gone.length === 1 ? 'is' : 'are'} away`}</Seg>}
          <Seg>{seated.length === 1 ? '1 player' : `${seated.length} players`}</Seg>
          {/* The recording notice lives in the strip (docs/design.md: your seat). */}
          <Seg>{view.recorded && !DEMO ? 'this game will be recorded' : 'this game won’t be recorded'}</Seg>
        </>
      }
      status={room.gone ? GONE : (room.error ?? status)}
      tone={you.role === 'seated' && !you.ready ? 'you' : undefined}
    />
  );

  // An invite says so (the owner, 2026-10-25, phase F's F2 A): whose table this is, until you are Ready. The table
  // is nobody's to own; the one who opened it is only who you were invited by.
  const opener = view.people.reduce<PersonView | null>((first, p) => (first === null || p.id < first.id ? p : first), null);
  const here = view.people.filter((p) => p.role === 'seated' || p.role === 'watching').length;
  const invited =
    code && opener && opener.id !== me.you && you.role === 'seated' && !you.ready
      ? `You’re at ${opener.name ? `${opener.name}’s` : 'a friend’s'} table · ${gameLabel(view.statusQuo)} · ${here} here`
      : null;
  const sheetName = (p: PersonView) => (p.id === me.you ? 'you' : p.name || 'someone');
  const table = { ...tableParts(`${gameLabel(view.statusQuo)}, between games`, code, invite), watching: aside.map(sheetName), away: lost.map(sheetName) };

  return (
    <RoomFelt title={gameLabel(view.statusQuo)} table={table} strip={strip}>
      <div className="seating">
        <div className={`seating__table seating__table--${n}`}>
          {/* A rooms server from before rules has none to keep. */}
          {view.rules && <TableRules game={view.statusQuo} chosen={view.rules} seats={n} seated={seated.length} paced={code !== null} onChoose={you.role === 'seated' ? (key, value) => void room.move({ type: 'rule', key, value }) : undefined} />}
          {preview.map((owner, seat) => {
            const place = PLACES[n]![(seat - base + n) % n]!;
            if (owner === me.you) return <YourSeat key={seat} you={you} room={room} counting={counting ? seconds : null} aisOnly={seated.length === 0} onReady={home} />;
            if (owner === null)
              return (
                <AiSeat
                  key={seat}
                  place={place}
                  name={view.names[seat] ?? 'AI'}
                  level={view.levels[seat] ?? DEFAULT_LEVEL}
                  // Players only: "Watchers don't have skin in the game."
                  onPick={you.role === 'seated' ? (level) => void room.move({ type: 'level', seat, level }) : undefined}
                />
              );
            const person = view.people.find((p) => p.id === owner) ?? null;
            return <Seat key={seat} person={person} place={place} />;
          })}
          <div className="seating__middle">
            {/* The invite, face down (the owner, 2026-10-26: the QR code where the game's card was; the game is in the door). */}
            <InviteCard code={code} invite={invite} />
            {/* Its line is always held, so Ready clearing it moves nothing (rule 1). */}
            {code !== null && <p className="seating__invited">{invited ?? ''}</p>}
            <div className="seating__row">
              {seated.length >= 2 && n >= 3 && (
                <button type="button" className="btn btn--quiet seating__shuffle" onClick={() => void room.move({ type: 'shuffle' })} aria-label="Shuffle the seating">
                  ⇄ Shuffle seats
                </button>
              )}
            </div>
          </div>
        </div>
        {preview.indexOf(me.you) < 0 && <YourSeat you={you} room={room} counting={counting ? seconds : null} aisOnly={seated.length === 0} onReady={home} />}
        {/* The secondary choice, on its own line under everything (the owner, 2026-10-26). */}
        <div className="seating__aside">
          {you.role === 'seated' && (
            <button type="button" className="btn btn--quiet seating__ghost" onClick={() => void room.move({ type: 'ghost', ghost: true })}>
              Watch instead
            </button>
          )}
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

/**
 * Your chair: the same box as every seat, your name on the first line, edited
 * in place (tap it), your state on the second. Under it, the one gold button,
 * Ready, with Watch instead quietly beside it (docs/design.md: your seat).
 */
function YourSeat({
  you,
  room,
  counting,
  aisOnly,
  onReady,
}: {
  you: PersonView;
  room: RoomController;
  counting: number | null;
  aisOnly: boolean;
  /** Ready, when it does something other than say so: a lone Table going home (D1). */
  onReady?(): void;
}) {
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
      <div className={`seat-s seat-s--bottom seat-s--you ${you.ready ? 'seat-s--ready' : ''} ${seated && !you.ready ? 'seat-s--waiting' : ''}`}>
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
      <div className="seating__acts">
        {seated ? (
          you.ready ? (
            <button type="button" className="btn btn--quiet seating__ready" aria-pressed="true" onClick={() => void room.move({ type: 'ready', ready: false })}>
              Wait, not yet
            </button>
          ) : (
            <button type="button" className="btn btn--primary btn--play seating__ready" aria-pressed="false" onClick={() => (onReady ? onReady() : void room.move({ type: 'ready', ready: true }))}>
              Ready
            </button>
          )
        ) : you.role === 'lapsed' ? (
          <button type="button" className="btn btn--primary btn--play seating__ready" onClick={() => void room.move({ type: 'rejoin' })}>
            I’m back
          </button>
        ) : you.role === 'ghost' ? (
          <>
            {/* Nobody is playing: a watcher's Ready deals the AIs a game to watch (the owner, 2026-10-26). */}
            {aisOnly &&
              (you.ready ? (
                <button type="button" className="btn btn--quiet seating__ready" aria-pressed="true" onClick={() => void room.move({ type: 'ready', ready: false })}>
                  Wait, not yet
                </button>
              ) : (
                <button type="button" className="btn btn--primary btn--play seating__ready" aria-pressed="false" onClick={() => void room.move({ type: 'ready', ready: true })}>
                  Ready
                </button>
              ))}
            <button type="button" className="btn btn--quiet seating__sit" onClick={() => void room.move({ type: 'ghost', ghost: false })}>
              Sit down
            </button>
          </>
        ) : null}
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
  return (
    <RoomFelt title={label} table={tableParts(`${label} is being played`, code, invite)} strip={strip}>
      <div className="seating">
        <div className={`seating__table seating__table--${n}`}>
          {game.seats.map((id, seat) => {
            const person = id === null ? null : (view.people.find((p) => p.id === id) ?? null);
            const away = person?.role === 'lapsed';
            return (
              <div key={seat} className={`seat-s seat-s--${PLACES[n]![seat]!} ${person ? '' : 'seat-s--ai'} ${id === youId ? 'seat-s--you' : ''}`}>
                <span className="seat-s__name">{id === youId ? 'You' : person ? person.name || 'Guest' : aiName(game, seat)}</span>
                <span className="seat-s__mark">{away ? 'away · AI playing' : seat === game.dealer ? 'dealt first' : person ? 'playing' : DIFFICULTY_LABEL[game.levels?.[seat] ?? DEFAULT_LEVEL]}</span>
              </div>
            );
          })}
          <div className="seating__middle watching__middle">
            <span className="watching__game">{label}</span>
            <span className="watching__progress">{moves === 0 ? 'just starting' : `${moves} ${moves === 1 ? 'move' : 'moves'} in`}</span>
          </div>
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
