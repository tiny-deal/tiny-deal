// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Game over: a moment for the winners to gloat before everyone moves on to
 * seating (docs/flows.md). A podium stands in the middle of the finished
 * table, after lichess's tournaments (docs/design.md → The scoreboard): first
 * raised in the middle, second to its left, third to its right, each with its
 * trophy, place, name and score. A thin handful of ironic confetti drifts down
 * once and then just lies on the felt, under the cards, names and buttons.
 * With friends, Next game sits under it, the bar draining over GAME_OVER_MS;
 * most of those who played voting moves the table on sooner. Alone there is
 * nobody to wait for and so no clock: Rematch deals again at once, or you go
 * back to the game's screen (ADR 0023).
 */
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { labLabel } from "../ai/types";
import {
  GAME_OVER_MS,
  gameEntry,
  isLabKey,
  type GameView,
} from "../rooms/protocol";
import { specAt } from "../engine/spec";
import { SPECS } from "./games";
import { gameLabel, homeHref } from "./gameList";
import { aiName } from "./roomNames";
import type { RoomController } from "./useRoom";
import { gameFromLog } from "./useRoomLink";


const PLACES = ["1st", "2nd", "3rd", "4th", "5th", "6th"];
const METAL = ["#d9b24a", "#c3c6cb", "#b97c47"];

/** The confetti's colours: the table's own (the ivory ink, the brass, the card red, the back's blue, the felt's light). */
const CONFETTI = [
  "#f4f1ea",
  "#d8b35e",
  "#b8282e",
  "#1f4f9a",
  "#e6e3dd",
  "#8fb59b",
];
const bit = (k: number, n: number) => {
  const v = Math.sin(k * 12.9898 + n * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

export function GameOver({
  room,
  game,
  rematch,
}: {
  room: RoomController;
  game: GameView;
  /** Your own table's way on: deal again, now. */
  rematch?: () => Promise<void>;
}) {
  const view = room.room!;
  const you = room.me?.you ?? null;

  // The count down, ticking locally between polls.
  const [left, setLeft] = useState(view.overIn ?? 0);
  useEffect(() => setLeft(view.overIn ?? 0), [view.overIn]);
  const alone = rematch !== undefined;
  useEffect(() => {
    if (alone) return;
    const t = window.setInterval(
      () => setLeft((ms) => Math.max(0, ms - 250)),
      250,
    );
    return () => window.clearInterval(t);
  }, [alone]);

  // The podium stands on the stage, over the table; the confetti lies on the
  // felt under it, so it never covers a card or a name. Found once mounted.
  const [spots, setSpots] = useState<{
    stage: Element | null;
    felt: Element | null;
  }>({ stage: null, felt: null });
  useEffect(
    () =>
      setSpots({
        stage: document.querySelector(".felt .stage"),
        felt: document.querySelector(".felt"),
      }),
    [],
  );

  // The scoreboard, from the finished game's own log, at the real table; and the places, for a game that isn't scored in points.
  const ended = useMemo(() => {
    if (room.logGame !== game.number) return null;
    try {
      const spec = specAt(SPECS[game.game], game.seats.length);
      const state = gameFromLog(spec, game.seed, game.dealer, room.log);
      return { scores: spec.scores(state), standings: spec.standings?.(state) };
    } catch {
      return null;
    }
  }, [room.logGame, room.log, game]);

  const scores = ended?.scores;

  const nameOf = (seat: number) => {
    const id = game.seats[seat];
    if (id === null || id === undefined) return aiName(game, seat);
    if (id === you) return "You";
    return view.people.find((p) => p.id === id)?.name || "Guest";
  };
  const winners = game.winnerSeats ?? [];
  const winnerNames = [...new Set(winners.map(nameOf))];
  const headline =
    winnerNames.length === 0
      ? `${gameLabel(game.game)} is over`
      : winnerNames.length === 1
        ? winnerNames[0] === "You"
          ? "You win!"
          : `${winnerNames[0]} wins!`
        : `${joinNames(winnerNames)} win!`;

  // A place on the podium: a player, or a team where there are teams.
  const { low, teams } = gameEntry(game.game);
  const sides = teams
    ? [
        [0, 2],
        [1, 3],
      ]
    : game.seats.map((_, seat) => [seat]);
  const rows = sides
    .map((seats) => {
      const names = seats.map(nameOf);
      // Yours first within a team, as the strip has it.
      names.sort((a, b) => Number(b === "You") - Number(a === "You"));
      return {
        key: seats[0]!,
        name: names.join(" & "),
        score: scores?.[seats[0]!] ?? null,
        standing: ended?.standings?.[seats[0]!],
        winner: seats.some((s) => winners.includes(s)),
      };
    })
    .sort(
      (a, b) =>
        Number(b.winner) - Number(a.winner) ||
        (a.score !== null && b.score !== null
          ? low
            ? a.score - b.score
            : b.score - a.score
          : 0),
    );

  // A lab engine played the AI (src/ai/lab.ts): now the game is over, say which, from the game's own log.
  const labBy =
    room.logGame === game.number
      ? room.log.map((a) => a.by).find(isLabKey)
      : undefined;

  const players = view.people.filter(
    (p) => game.seats.includes(p.id) && p.role !== "lapsed",
  );
  const onward = players.filter((p) => p.onward).length;
  const mine = view.people.find((p) => p.id === you)?.onward ?? false;
  const playing = you !== null && game.seats.includes(you);

  const podium = (
    <div className="gameover" role="dialog" aria-label={headline}>
      <div className="gameover__room">
        <div className="gameover__paper">
          <p className="gameover__headline">{headline}</p>
          <ol className={`gameover__podium gameover__podium--${rows.length}`}>
            {rows.map((r, i) => (
              <li
                key={r.key}
                className={`gameover__row ${r.winner ? "gameover__row--won" : ""}`}
                style={{ "--metal": METAL[i] } as CSSProperties}
              >
                <Trophy />
                <span className="gameover__place">{PLACES[r.standing ? r.standing.place - 1 : i]}</span>
                <span className="gameover__name">{r.name}</span>
                <span className="gameover__score">{r.standing?.says ?? r.score ?? "–"}</span>
              </li>
            ))}
          </ol>
          {labBy && (
            <p className="gameover__lab">
              Lab opponent: {labLabel(labBy, game.game)}
            </p>
          )}
          {rematch ? <Alone game={game} watched={!playing} rematch={rematch} back={() => room.move({ type: "onward", onward: true })} /> : <div className="gameover__next">
            {playing && (
              <button
                type="button"
                className={`btn ${mine ? "btn--quiet" : "btn--primary"} btn--play gameover__onward`}
                aria-pressed={mine}
                onClick={() => void room.move({ type: "onward", onward: !mine })}
              >
                {mine ? "Wait, not yet" : "Next game"}
                {onward > 0 && players.length > 1
                  ? ` · ${onward} of ${players.length}`
                  : ""}
              </button>
            )}
            <span className="gameover__bar" aria-hidden="true">
              <i
                style={{
                  width: `${Math.min(100, (left / GAME_OVER_MS) * 100)}%`,
                }}
              />
            </span>
            <p className="gameover__clock">
              Back to the table in {Math.ceil(left / 1000)}s
            </p>
            {/* Or somewhere else (the owner, 2026-10-25, the getting-around board's N2 B): the game is over, nothing to leave behind. */}
            <a className="btn btn--quiet gameover__home" href={homeHref()}>
              Home
            </a>
          </div>}
        </div>
      </div>
    </div>
  );
  return (
    <>
      {spots.stage ? createPortal(podium, spots.stage) : null}
      {spots.felt ? createPortal(<Confetti />, spots.felt) : null}
    </>
  );
}

/** Alone, the two ways on, and no hurry over either. */
function Alone({ game, watched, rematch, back }: { game: GameView; watched: boolean; rematch(): Promise<void>; back(): Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="gameover__next gameover__next--alone">
      <button
        type="button"
        className="btn btn--primary btn--play gameover__rematch"
        disabled={busy}
        onClick={() => {
          // One tap is one game: a second would find nothing to vote for, and say Ready to the next.
          setBusy(true);
          void rematch().finally(() => setBusy(false));
        }}
      >
        {watched ? "Watch another" : "Rematch"}
      </button>
      <button type="button" className="btn btn--quiet gameover__back" onClick={() => void back()}>
        Back to {gameLabel(game.game)}
      </button>
    </div>
  );
}

/** A thin handful, drifting down once onto the felt: portal it into `.felt`, under the cards. */
export function Confetti() {
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: 17 }, (_, i) => (
        <i
          key={i}
          style={
            {
              "--x": `${(4 + bit(i, 1) * 92).toFixed(1)}%`,
              "--y": `${(14 + bit(i, 2) * 74).toFixed(1)}%`,
              "--r": `${((bit(i, 3) * 2 - 1) * 170).toFixed(0)}deg`,
              "--d": `${(2.2 + bit(i, 4) * 1.4).toFixed(2)}s`,
              "--w": `${(bit(i, 5) * 0.9).toFixed(2)}s`,
              background: CONFETTI[i % CONFETTI.length],
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

function Trophy() {
  return (
    <svg className="gameover__trophy" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M7.5 5.2H4.6a2.4 2.4 0 0 0 2.9 3.6M16.5 5.2h2.9a2.4 2.4 0 0 1-2.9 3.6"
        fill="none"
        stroke="#3a3530"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
      <path
        d="M7.2 3.6h9.6v4.6a4.8 4.8 0 0 1-9.6 0z"
        fill="var(--metal)"
        stroke="#3a3530"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path d="M12 13v3.6" stroke="#3a3530" strokeWidth="1.4" />
      <path
        d="M8.6 20.4h6.8l-.9-3.4H9.5z"
        fill="var(--metal)"
        stroke="#3a3530"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function joinNames(names: string[]): string {
  return names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
