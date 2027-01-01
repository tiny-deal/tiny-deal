// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The wire contract between the browser and the rooms Lambda.
 *
 * Both sides import this file, which is why it holds no logic and imports
 * nothing: the server must be able to run a room without pulling in a single
 * rule of any card game. All it knows about a game is its name and how many
 * seats it deals to. See `docs/multiplayer.md`, and `docs/flows.md` for the
 * design this implements.
 *
 * A room is shaped around its **people**, not its game. People arrive,
 * ready up and vote; the room plays a sequence of games, each with its own
 * seating and its own action log. Between games the table is *seating*;
 * during one it is *playing*.
 */

/** What the app and the server know about a game, short of its rules. */
export interface GameEntry {
  readonly label: string;
  /** The shorter name, where a tile is too narrow for the label (German Whist in the middle of a phone's table). */
  readonly short?: string;
  readonly seats: number;
  /** The fewest and the most it can be played with, for a game that seats a range: how many is the table's to choose (SEATS_RULE). */
  readonly fewest?: number;
  readonly most?: number;
  /** Under pre-release testing: see `PREVIEW_GAMES`. */
  readonly preview?: true;
  /** The lowest score wins. */
  readonly low?: true;
  /** Two teams of two, partners across the table (seats 0 and 2, 1 and 3). */
  readonly teams?: true;
}

/**
 * Every game, by the key it goes by everywhere (its address, its records, its room), in the ballot's order, which is
 * also the carousel's: Hearts, the default, in the middle with German Whist and Euchre either side of it (our number
 * one user, 2026-10-03). A new game starts here (`npm run new-game` writes the line: docs/new-game.md): everything
 * keyed by `GameKey` then fails to typecheck until it has the game too, and every list below follows by itself.
 */
export const GAME_TABLE = {
  'german-whist': { label: 'German Whist', short: 'Whist', seats: 2 },
  hearts: { label: 'Hearts', seats: 4, low: true },
  euchre: { label: 'Euchre', seats: 4, teams: true },
  'ninety-nine': { label: 'Ninety-Nine', seats: 3 },
  'oh-sht': { label: 'Oh Sh*t', seats: 5, fewest: 4, most: 6 },
  schnapsen: { label: 'Schnapsen', seats: 2, preview: true },
  'oceans-eleven': { label: 'Ocean’s Eleven', short: 'Ocean’s 11', seats: 2 },
  'knockout-whist': { label: 'Knockout Whist', short: 'Knockout', seats: 4, fewest: 4, most: 6 },
  spades: { label: 'Spades', seats: 4, teams: true },
} as const satisfies Record<string, GameEntry>;

export type GameKey = keyof typeof GAME_TABLE;
export const GAME_KEYS = Object.keys(GAME_TABLE) as readonly GameKey[];

/** A game's line of the table, its optional parts readable whichever game it is. */
export const gameEntry = (game: GameKey): GameEntry => GAME_TABLE[game];

/**
 * Games under pre-release testing (docs/backlog.md, phase 1, 2026-10-14), `preview` in the table: playable at their
 * own address, which nothing links to (as `/lab`), and offered nowhere else. No ballot shows one, solo or in a room,
 * unless it is the game the table is already playing, so a tester can play it again. Schnapsen is one because the
 * owner does not know it well enough to vouch for it yet. A game leaves once its Max Clutter review is signed off.
 */
export const PREVIEW_GAMES: readonly GameKey[] = GAME_KEYS.filter((g) => gameEntry(g).preview);

/** Whether a table playing `statusQuo` offers `game` as a next game. */
export const offered = (game: GameKey, statusQuo: GameKey): boolean => game === statusQuo || !PREVIEW_GAMES.includes(game);

export const SEATS_PER_GAME = Object.fromEntries(GAME_KEYS.map((g) => [g, GAME_TABLE[g].seats])) as Record<GameKey, number>;

/** The most seats a game may have. */
export const mostSeats = (game: GameKey): number => gameEntry(game).most ?? SEATS_PER_GAME[game];

/**
 * The one rule a rooms server reads: how many sit, in a game that seats a range. The server deals out the chairs, so
 * it must know; every other rule it keeps unread (docs/decisions/0014-the-table-chooses-its-seats.md).
 */
export const SEATS_RULE = 'seats';

/** Whether `game` can be played with `seats`. */
export function canSeat(game: GameKey, seats: unknown): seats is number {
  const e = gameEntry(game);
  return typeof seats === 'number' && Number.isInteger(seats) && seats >= (e.fewest ?? e.seats) && seats <= mostSeats(game);
}

/** How many sit at a table of `game` played by `rules`: what they say, if the game seats that many, else its usual. */
export function seatsFor(game: GameKey, rules: TableRuleSet | undefined): number {
  const chosen = rules?.[SEATS_RULE];
  return canSeat(game, chosen) ? chosen : SEATS_PER_GAME[game];
}

/** The most seats any game has: the size of a table's cast, one person and the AIs beside them. */
export const MAX_SEATED = Math.max(...GAME_KEYS.map(mostSeats));

/**
 * Every algorithm a level has ever named (src/ai/types.ts has the same five,
 * in the same order, and a test holds them together). Records keep all five,
 * so an old game's `random` and `chart` still validate; the app no longer
 * offers the last two (see APP_LEVEL_KEYS).
 */
export const LEVEL_KEYS = ['easy', 'medium', 'hard', 'random', 'chart'] as const;
export type Level = (typeof LEVEL_KEYS)[number];

/**
 * What the app offers for an AI seat, in the order a tap cycles (docs/design.md,
 * the owner, 2026-10-14): Easy, Medium and Hard. Random and Chart stay in the
 * lab and the league.
 */
export const APP_LEVEL_KEYS = ['easy', 'medium', 'hard'] as const;
export type AppLevel = (typeof APP_LEVEL_KEYS)[number];

/**
 * A level as the app takes it, from anywhere that may hold an old one (stored
 * settings, a saved table, a room's seat levels sent by an older client): an
 * app level as it is, a retired `random` or `chart` as Medium, anything else
 * null. Normalise at the boundary; never delete the data.
 */
export function appLevel(v: unknown): AppLevel | null {
  if (typeof v !== 'string') return null;
  if ((APP_LEVEL_KEYS as readonly string[]).includes(v)) return v as AppLevel;
  return (LEVEL_KEYS as readonly string[]).includes(v) ? 'medium' : null;
}

/**
 * The lab's opponents (docs/notebook.md, entry 104), at a solo table whose
 * player has switched them on at `/lab`. Not levels: nobody picks one, the
 * game decides, and the table shows only "Lab" until the game is over. Named
 * as each game's league names them (src/league/whist.ts, ninetyNine.ts), so a
 * record's `by`, with the record's game, says exactly which engine chose each
 * move.
 *
 * - German Whist: one of five, drawn by the game's seed; since phase A (2026-10-17) one is gsearch@2XL+d1, the
 *   network Hard (Hard v7) that the app's Hard was until then.
 * - Ninety-Nine (entry 169–): the newest Hard in both AI seats, hard@2 (Hard v2) or hard@3 (Hard v3, with the
 *   value network, the app's Hard until phase A).
 * - Euchre (phase A): hard@2, euchre-lab's network, the app's Hard until phase A.
 */
export const WHIST_LAB_KEYS = ['hard@4', 'mo-ismcts/medium', 'hard@2+settled', 'bare/blind', 'gsearch@2XL+d1'] as const;
export type WhistLabKey = (typeof WHIST_LAB_KEYS)[number];
export const NINETY_NINE_LAB_KEYS = ['hard@2', 'hard@3'] as const;
export type NinetyNineLabKey = (typeof NINETY_NINE_LAB_KEYS)[number];
export const EUCHRE_LAB_KEYS = ['hard@2'] as const;
export type EuchreLabKey = (typeof EUCHRE_LAB_KEYS)[number];
/** Any game's Hard on the knob sheet's turned knobs (src/ui/tuned.ts): never counted as a game against Hard. */
export const TUNED = 'tuned' as const;
export const LAB_KEYS = [...WHIST_LAB_KEYS, ...NINETY_NINE_LAB_KEYS, TUNED] as const;
export type LabKey = (typeof LAB_KEYS)[number];

/** Whatever chose an AI's move, as a record keeps it: a level, or one of the lab's engines. */
export type Algorithm = Level | LabKey;

export function isLabKey(v: unknown): v is LabKey {
  return typeof v === 'string' && (LAB_KEYS as readonly string[]).includes(v);
}

export function isWhistLabKey(v: unknown): v is WhistLabKey {
  return typeof v === 'string' && (WHIST_LAB_KEYS as readonly string[]).includes(v);
}

export function isEuchreLabKey(v: unknown): v is EuchreLabKey {
  return typeof v === 'string' && (EUCHRE_LAB_KEYS as readonly string[]).includes(v);
}

export function isNinetyNineLabKey(v: unknown): v is NinetyNineLabKey {
  return typeof v === 'string' && (NINETY_NINE_LAB_KEYS as readonly string[]).includes(v);
}

export function isAlgorithmKey(v: unknown): v is Algorithm {
  return isLabKey(v) || (typeof v === 'string' && (LEVEL_KEYS as readonly string[]).includes(v));
}

/**
 * One of a table's AIs (plan 17: the cast). A table keeps its cast from game
 * to game, each member at its own level, which any player may change at any
 * time; every game draws the names afresh (table.ts, castForGame), so `name`
 * is the one it has in the latest game.
 */
export interface CastMember {
  name: string;
  level: Level;
  /**
   * Its level when it partners a person (docs/backlog.md, phase A: *"an AI partnered with a person starts at Hard,
   * and the table's level is for the opponents"*). Unset until someone changes the AI's level, which sets both, so a
   * chosen level holds everywhere; unset, Hard (table.ts, memberLevel).
   */
  partner?: Level;
}

/** The most AIs any game seats beside one person: the size of every cast. */
export const CAST_SIZE = MAX_SEATED - 1;

export function isGameKey(v: unknown): v is GameKey {
  return typeof v === 'string' && v in SEATS_PER_GAME;
}

/**
 * Room codes are read aloud and typed in, so: no vowels (nothing spells a
 * word), and none of the pairs that look alike in a phone font (0/O, 1/I/L,
 * 8/B, 5/S, 2/Z). Six characters of this is about 500 million codes, which is
 * more than enough to make guessing one pointless at a handful of live rooms.
 */
export const ROOM_ALPHABET = '34679CDFGHJKMNPQRTVWXY';
export const ROOM_ID_LENGTH = 6;

/**
 * A player who has not been heard from for this long is lost: their seat goes
 * to the AI, and they must tap to take it back. Closing the app, a dead
 * battery and TikTok all look the same from here. (flows.md: losing a player.)
 */
export const LOST_AFTER_MS = 30_000;

/** The table is told this long before a quiet player is lost: the ring on their name runs out. */
export const LOST_WARNING_MS = 10_000;

/** What somebody owes the table: a deal (or a first card turned up), which takes no thought; a card played; or a bid, a trump, a pass. */
export type Owed = 'deal' | 'play' | 'choose';

/** A finished game stays on the table this long for the winners to gloat, unless most vote to move on. */
export const GAME_OVER_MS = 15_000;

/** After the last Ready, the table waits this long before it deals: the draw, and a last chance to shuffle. */
export const RESOLVE_MS = 3_000;

/** Rooms are for one sitting. A room with no activity for this long is gone. */
export const ROOM_TTL_MS = 6 * 60 * 60 * 1000;

/**
 * A hard ceiling on one game's log, so a confused or hostile client cannot
 * write `act#999999` and make every future poll expensive. Most games run to a
 * few hundred actions; the longest a table may choose, Hearts to 200 with the
 * J♦ paying back, takes about 2,000 and has taken 2,500 in random play.
 */
export const MAX_ACTIONS = 4000;

/** A room plays at most this many games in its lifetime. */
export const MAX_GAMES = 200;

export const MAX_NAME_LENGTH = 24;

/**
 * Where a person is, as far as the table is concerned.
 *
 * - `seated`: at the table for the next game (seating) or playing (in one).
 * - `lapsed`: lost — gone quiet for LOST_AFTER_MS, or out of time for a move (pace.ts). The AI plays their seat.
 *   They see the table without the hands and have one tap to come back.
 * - `watching`: arrived, or came back, while a game they are not in is being
 *   played. A full Ghost for now; seated at the next seating.
 * - `ghost`: chose to watch. Stays a Ghost until they choose otherwise.
 */
export type Role = 'seated' | 'lapsed' | 'watching' | 'ghost';

export interface PersonView {
  /** Stable for the life of the room: the order people arrived in. */
  id: number;
  name: string;
  role: Role;
  /** Seating only. */
  ready: boolean;
  /** Seating only: the game they want next, or null for the status quo. */
  vote: GameKey | null;
  /** Playing only: wants this game stopped. A majority stops it. */
  stop: boolean;
  /** Game over only: wants to move on to seating. A majority moves the table on. */
  onward: boolean;
  /**
   * Gone quiet, and lost in this many ms: only in the last LOST_WARNING_MS, only someone the table can lose, and never
   * you. Missing or null otherwise. Somebody who is only thinking is still heard from, so they never have one.
   */
  lostIn?: number | null;
  /** Always empty: levels are set by anarchy now, not voted (plan 17). Kept for a client cached from before. */
  levels: Partial<Record<number, Level>>;
}

export interface BallotOption {
  game: GameKey;
  seats: number;
  /** Seats everyone at the table (the Snot Boogie rule). Options that don't are shown, dimmed. */
  fits: boolean;
  /**
   * Ids of the people whose vote is on this option, the status quo counted —
   * but a view carries only its own viewer's (the secret ballot): everyone
   * else's stay hidden until the draw, which shows them all at once.
   */
  votes: number[];
}

/** How a disputed choice was settled: the options that had votes, and the one drawn. */
export interface Draw {
  options: { game: GameKey; votes: number }[];
  winner: GameKey;
  /** More than one option had votes, so chance decided it. */
  disputed: boolean;
}

/**
 * Rules a table has chosen, by key. The server keeps them and never reads them: which keys and values a game has is
 * its own to declare (engine/houseRules.ts), and a browser drops what it doesn't know.
 */
export type TableRuleSet = Readonly<Record<string, string | number | boolean>>;
/** Far more than any game declares; only so nobody can grow a room without end. */
export const MAX_TABLE_RULES = 12;
export const MAX_RULE_LENGTH = 24;

export interface GameView {
  /** Index in the room's sequence of games. */
  number: number;
  game: GameKey;
  seed: number;
  /** Who sits where: a person's id, or null for an AI seat. */
  seats: (number | null)[];
  /** The seat that deals the first hand. Worked out when the game is drawn. */
  dealer: number;
  /** The Dealer has tapped Deal for the first hand. */
  dealt: boolean;
  draw: Draw;
  /** Each seat's AI level, as it stands now (anarchy: any player may change it mid-game); null for a person's seat. */
  levels: (Level | null)[];
  /** The name of the AI in each seat (null for a person's): drawn for this game, the same on every screen. */
  names: (string | null)[];
  /** The table's rules as this game was drawn (docs/decisions/0010): what differs from the game's own, for its Dealer to deal by. */
  rules: TableRuleSet;
  /**
   * In a round everyone answers at once, who has chosen before the game has reached their seat (never what): the round
   * that began `from` moves in. Missing from an older server, and null until somebody has.
   */
  chosen?: { from: number; seats: number[] } | null;
  /** Some browser has reported the game finished. */
  over: boolean;
  /** Once over: who won, as person ids (null for an AI seat). Empty if it was stopped early. */
  winners: (number | null)[] | null;
  /** Once over: the winning seats of this game's seating (AI seats included). */
  winnerSeats: number[] | null;
}

export interface RoomView {
  room: string;
  /** Seating between games; playing; and game over, a short gloat before seating. */
  phase: 'seating' | 'playing' | 'over';
  people: PersonView[];
  /** The game everyone's vote starts on: the last one played, or the one the room was opened for. */
  statusQuo: GameKey;
  /** The rules the table has chosen for its next game; they stay for the one after, until someone changes them. */
  rules: TableRuleSet;
  /** Seating only: every game, in ballot order, with who is voting for it. */
  ballot: BallotOption[];
  /**
   * Seating only: who would sit where if the status quo were drawn, as person
   * ids and nulls for AI seats. The shuffle changes this.
   */
  seating: (number | null)[];
  /** The table's AIs, in the order games seat them (plan 17). */
  cast: CastMember[];
  /** Seating only: the level of the AI in each seat of `seating` (Medium for a person's). */
  levels: Level[];
  /** Seating only: "AI" in each AI seat of `seating` (null for a person): an AI is named only when its game is dealt. */
  names: (string | null)[];
  /**
   * The latest change to an AI's level, so every screen can say who made it
   * ("Miriam set Gary to Hard"). `n` counts changes, so a screen can tell a new
   * one from the one it already said. Null until the first.
   */
  levelNews: { n: number; by: number; name: string; level: Level } | null;
  /** The latest change to the table's rules, for the same: it cleared everyone's Ready, so everyone is told whose it was. */
  ruleNews: { n: number; by: number; key: string; value: string | number | boolean } | null;
  /** Who last changed each rule here, by person id; a rule nobody has touched is missing. Missing altogether from a server older than it. */
  ruleBy?: Record<string, number>;
  /**
   * Seating only: milliseconds until the table deals, once everyone is
   * Ready; null while anyone is not. Relative, so clocks need not agree.
   */
  resolveIn: number | null;
  /** Game over only: milliseconds until the table moves on by itself. */
  overIn: number | null;
  /**
   * Whether the next game (seating) or the current one (playing or over)
   * will be recorded (docs/records.md): unless at least half of its human
   * players are Private. Never says who is — that stays off every wire.
   */
  recorded: boolean;
  /** Every game this room has played or is playing, the current one last. */
  games: GameView[];
  /** Playing only: the next index in the current game's log, as far as the server can see. */
  index: number;
  /** Set when the request carried a valid token: who you are. */
  you: number | null;
}

export interface LoggedAction {
  index: number;
  /** The seat that made it, in that game's seating. */
  seat: number;
  /** Opaque here: the server never looks inside an action. */
  action: unknown;
  /**
   * The AI algorithm that chose it, when an AI did: an AI seat's move, or a
   * lost player's covered by the AI (plan 17). Missing for a person's move
   * and for a forced one, like an AI Dealer's deal.
   */
  by?: Algorithm;
  /** When it landed, by the clock of whoever holds this: the server's in its store, a browser's own in its log. Never sent. */
  at?: number;
}

export interface PollResult {
  room: RoomView;
  /** Actions of the asked-for game from `since` on, in order. */
  actions: LoggedAction[];
  /** How long ago each of `actions` landed, ms; null where nobody knows. Missing from an older server. */
  landedAgo?: (number | null)[];
  /** How long until somebody could be that close to lost (`lostIn`), if nothing is heard from them: look again then. */
  warnIn?: number | null;
  /**
   * Playing only: how long ago the table last moved on, ms (the last action, or the deal, or somebody's return to their
   * seat), as of `room.index` moves. What a turn's clock is read from (pace.ts). Missing from an older server: no clock.
   */
  movedAgo?: number | null;
  /** The same, for what isn't in the log alone: the game drawn or dealt, or a seat taken back. */
  openedAgo?: number | null;
}

/** Where a browser listens for a table's bell (bell.ts). Handed to it as it arrives at a table, so there is nothing to set at build time. */
export interface BellAddress {
  /** The WebSocket to hold: `wss://…/event/realtime`. */
  url: string;
  /** The HTTP host, which AppSync wants named beside the key. */
  host: string;
  /** Public, like the function's own URL: what it opens is a bell with nothing in it. */
  key: string;
}

export interface JoinResult {
  room: RoomView;
  you: number;
  /** Shown once and kept by that browser; the server stores only its hash. */
  token: string;
  /** Where to listen for this table's bell (bell.ts). Missing where there is none: look on your own clock. */
  bell?: BellAddress;
}

/**
 * Everything a person can do to the table, as one POST. Each carries the
 * person's token; the server works out who they are from it.
 */
export type TableMove =
  | { type: 'name'; name: string }
  | { type: 'vote'; vote: GameKey | null }
  /**
   * Set the level of the AI in `seat`, for everyone, now (plan 17: anarchy).
   * Any player, at any time: at seating `seat` is in the seating shown,
   * otherwise in the game's own seats.
   */
  | { type: 'level'; seat: number; level: Level }
  /** Choose one of the table's rules (anarchy: any player, until everyone is Ready and it deals). A change clears every Ready. */
  | { type: 'rule'; key: string; value: string | number | boolean }
  | { type: 'ready'; ready: boolean }
  | { type: 'shuffle' }
  | { type: 'ghost'; ghost: boolean }
  /** Take your seat back after being lost. */
  | { type: 'rejoin' }
  /**
   * Whoever `seat` waits on has had their time (pace.ts), as this browser reads the game: `index` moves in, they owe
   * `owed`. The server agrees only if its own clock does and nobody has moved since; then the seat goes to the AI, as a
   * lost player's does. Any player's browser says so, and saying it twice changes nothing.
   *
   * With `from`, it is a round everyone answers at once, begun `from` moves in: one limit for all of them, so everyone
   * in it who hasn't chosen by then goes together, and what the others have done since doesn't matter.
   */
  | { type: 'timeup'; game: number; index: number; seat: number; owed: Owed; from?: number }
  /**
   * In a round everyone answers at once, begun `from` moves in: this person's choice is made, and waits in their
   * browser until the game reaches their seat. It says that they have chosen, not what. Taken back by a browser that
   * no longer holds one (a reload).
   */
  | { type: 'chosen'; game: number; from: number; chosen: boolean }
  /** Watching, take an AI's seat in the game being played, at once. */
  | { type: 'take'; seat: number }
  /**
   * This device's privacy level (docs/records.md), and — Keep stats only —
   * its secret stats id, hashed the moment it arrives. Sent when you join
   * and again whenever you change it, in every phase.
   */
  | { type: 'privacy'; privacy: 'private' | 'default' | 'keep'; statsId?: string }
  /** The Dealer deals the first hand of the current game. */
  | { type: 'deal'; game: number }
  /**
   * This browser's copy of the game has ended. It says who won and who dealt
   * the last hand, so the server — which knows no rules — can seat the winner
   * as the next game's first Dealer. The first report wins; they all agree.
   */
  | { type: 'over'; game: number; winners: number[]; lastDealer: number }
  /**
   * A hand of the current game has just ended in this browser's copy. The
   * room records the game so far (docs/records.md rule 6), from its own log;
   * the server knows no rules, so a browser says when. Any number of reports
   * of the same hand are harmless.
   */
  | { type: 'hand'; game: number }
  /** Vote to stop the current game early, or take that vote back. */
  | { type: 'stop'; stop: boolean }
  /** Game over: vote to move on to seating now, or take it back. */
  | { type: 'onward'; onward: boolean };
