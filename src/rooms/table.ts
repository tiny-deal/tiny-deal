// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The table's rules — not a card game's, the *table's*: who is seated, what
 * is on the ballot, how a disputed vote is drawn, where people sit, and who
 * deals first. Pure functions over plain data, so every one of the design
 * decisions in `docs/flows.md` that the server enforces is tested here.
 *
 * `rooms.ts` stores and serves a room; this decides what a room means.
 */
import { mulberry32, shuffle as shuffled } from '../engine/rng';
import { appLevel, CAST_SIZE, GAME_KEYS, gameEntry, MAX_RULE_LENGTH, MAX_TABLE_RULES, offered, SEATS_PER_GAME, seatsFor, type BallotOption, type CastMember, type Draw, type GameKey, type Level, type Role, type TableRuleSet } from './protocol';
import { AI_PERSONAS } from './personas';

export interface StoredPerson {
  id: number;
  name: string;
  /** SHA-256 of their token. A dump of the table hands out no seats. */
  tokenHash: string;
  /** When they were last heard from: any poll or move carrying their token. */
  seenAt: number;
  ready: boolean;
  vote: GameKey | null;
  /** A level vote from before plan 17, when levels were voted. Ignored. */
  levels?: Partial<Record<number, Level>>;
  /** Chose to watch (flows.md: Ghosts). Only this makes us assume they don't want a seat. */
  ghost: boolean;
  /** Went quiet for LOST_AFTER_MS, or ran out of time for a move. Sticky: it takes a tap to come back. */
  lapsed: boolean;
  /**
   * Their place in the line for a chair, the lowest first: a new one each time they come to sit down between games, so
   * nobody coming back takes the chair of somebody in it. Missing in a room stored before places: before everyone's.
   */
  place?: number;
  stop: boolean;
  onward: boolean;
  /**
   * This device's privacy level (docs/records.md). Optional so a room stored
   * before this existed still reads: missing means 'default'. Never sent
   * back on `PersonView` — only whether the *table* records shows there.
   */
  privacy?: 'private' | 'default' | 'keep';
  /** Keep stats only: the hash of their secret id. Never the id itself. */
  statsHash?: string | null;
}

export interface StoredGame {
  number: number;
  game: GameKey;
  seed: number;
  seats: (number | null)[];
  dealer: number;
  dealt: boolean;
  draw: Draw;
  /** Each seat's AI level as it stands; null for a person. Missing in a game stored before levels: Medium. */
  levels?: (Level | null)[];
  /** Which of the table's cast sits in each seat (null for a person). Missing in a game stored before casts. */
  cast?: (number | null)[];
  /** The AI's name in each seat (null for a person). Missing in a game stored before casts: named by its seed. */
  names?: (string | null)[];
  /** A level draw from before plan 17. Ignored. */
  levelDraws?: unknown[];
  /** When the table last began waiting for a reason not in the log: drawn, dealt, or a seat taken (back). Missing in a game stored before pace. */
  movedAt?: number;
  /** The table's rules as it was drawn. Missing in a game stored before tables had any. */
  rules?: TableRuleSet;
  /** Who has chosen, in the round begun `from` moves in (protocol.ts, GameView). */
  chosen?: { from: number; seats: number[] };
  over: boolean;
  /** Reported with `over`: the winning seats and who dealt the last hand. */
  winners: number[] | null;
  lastDealer: number | null;
}

/** The parts of a room these rules read. */
export interface TableState {
  phase: 'seating' | 'playing' | 'over';
  people: StoredPerson[];
  games: StoredGame[];
  statusQuo: GameKey;
  /** The rules chosen for the next game of `statusQuo`. Missing in a room stored before tables had any. */
  rules?: TableRuleSet;
  /** The shuffle: a seed from which the seating is drawn. */
  arrangement: number;
  /** Levels by seat, from before plan 17. Ignored. */
  levels?: Level[];
  /** The table's AIs (plan 17). Missing in a room stored before casts: drawn from its seed. */
  cast?: CastMember[];
  /** The latest level change, for the screens to announce. */
  levelNews?: { n: number; by: number; name: string; level: Level } | null;
  /** The latest rule change, likewise. */
  ruleNews?: { n: number; by: number; key: string; value: TableRuleSet[string] } | null;
  /** Who last changed each rule at this table, by person id: the rules the table opened with are nobody's. */
  ruleBy?: Record<string, number>;
}

/** How many would sit at this table's next game, if it is `game`: the table's own rules speak for the game it is set for, and for no other. */
export function tableSeats(t: Pick<TableState, 'statusQuo' | 'rules'>, game: GameKey): number {
  return seatsFor(game, game === t.statusQuo ? t.rules : undefined);
}

export function currentGame(t: TableState): StoredGame | null {
  return t.phase === 'playing' ? (t.games[t.games.length - 1] ?? null) : null;
}

/**
 * Where each person is. Only people who chose to be Ghosts are ever assumed
 * not to want a seat; everyone else who is here is seated at seating, up to
 * the seats the table's game has. Any more watch until a chair frees up, first
 * come, first seated (ADR 0011), and whoever stepped out comes again last.
 */
export function roles(t: TableState): Role[] {
  // Game over is still that game's table: its players are seated at it.
  const game = t.phase === 'seating' ? null : (t.games[t.games.length - 1] ?? null);
  const wants = t.people.filter((p) => !p.lapsed && !p.ghost).sort((a, b) => (a.place ?? 0) - (b.place ?? 0));
  const seated = game ? [] : wants.slice(0, tableSeats(t, t.statusQuo));
  return t.people.map((p) => {
    if (p.lapsed) return 'lapsed';
    if (p.ghost) return 'ghost';
    if (game) return game.seats.includes(p.id) ? 'seated' : 'watching';
    return seated.includes(p) ? 'seated' : 'watching';
  });
}

/** The place at the back of the line for a chair. */
export const lastInLine = (people: readonly StoredPerson[]): number => Math.max(0, ...people.map((p) => p.place ?? 0)) + 1;

export function seatedIds(t: TableState): number[] {
  const r = roles(t);
  return t.people.filter((_, i) => r[i] === 'seated').map((p) => p.id);
}

/**
 * Whether a game will be recorded (docs/records.md): unless at least half of
 * its human players are Private. `humanIds` are the ids in its seats (or, at
 * seating, who would be seated) — an AI seat has no privacy to weigh.
 */
export function willRecord(people: readonly StoredPerson[], humanIds: readonly number[]): boolean {
  const opted = humanIds.filter((id) => people.find((p) => p.id === id)?.privacy === 'private').length;
  return opted * 2 < humanIds.length;
}

// ---------------------------------------------------------------------------
// The ballot
// ---------------------------------------------------------------------------

/**
 * The game everyone's vote starts on. The status quo, unless it no longer
 * seats everyone — then the game that fits the table most closely. `seats` is
 * how many the table has set it for.
 */
export function defaultGame(statusQuo: GameKey, players: number, seats: number = SEATS_PER_GAME[statusQuo]): GameKey {
  if (seats >= players) return statusQuo;
  const fitting = GAME_KEYS.filter((g) => offered(g, statusQuo) && SEATS_PER_GAME[g] >= players);
  if (fitting.length === 0) return statusQuo;
  return fitting.reduce((best, g) => (SEATS_PER_GAME[g] < SEATS_PER_GAME[best] ? g : best));
}

/**
 * Every game the table offers (not one under pre-release testing, unless it
 * is the one being played: PREVIEW_GAMES), with who is voting for it. The
 * Snot Boogie rule: a game that cannot seat everyone at the table is on the
 * ballot only to be seen — a vote for it counts for the default instead, as
 * does a vote for a game not offered.
 */
export function ballot(t: TableState): BallotOption[] {
  const seated = seatedIds(t);
  const fallback = defaultGame(t.statusQuo, seated.length, tableSeats(t, t.statusQuo));
  const fits = (g: GameKey) => tableSeats(t, g) >= seated.length;
  const games = GAME_KEYS.filter((g) => offered(g, t.statusQuo));
  const choice = (id: number) => {
    const v = t.people.find((p) => p.id === id)!.vote;
    return v !== null && games.includes(v) && fits(v) ? v : fallback;
  };
  return games.map((game) => ({
    game,
    seats: tableSeats(t, game),
    fits: fits(game),
    votes: seated.filter((id) => choice(id) === game),
  }));
}

/**
 * Next-game anarchy: an option with M of the N votes wins with chance M/N.
 * Always a lottery — even 3 to 1 — because that is funnier. `roll` is a
 * number in [0, 1) the caller draws from the room's seed, so every screen
 * shows the same result.
 */
export function draw(options: readonly BallotOption[], roll: number): Draw {
  const voted = options.filter((o) => o.votes.length > 0).map((o) => ({ game: o.game, votes: o.votes.length }));
  const total = voted.reduce((n, o) => n + o.votes, 0);
  let at = roll * total;
  let winner = voted[voted.length - 1]!.game;
  for (const o of voted) {
    if (at < o.votes) {
      winner = o.game;
      break;
    }
    at -= o.votes;
  }
  return { options: voted, winner, disputed: voted.length > 1 };
}

// ---------------------------------------------------------------------------
// Seating and the shuffle
// ---------------------------------------------------------------------------

/**
 * Who sits where for a game of `seats`, drawn from the shuffle's seed. Nulls
 * are AI seats. The seed orders the *chairs*, and people take them in the
 * order they arrived — so someone joining takes the next chair and nobody
 * else moves. Only the shuffle moves people.
 */
export function arrange(arrangement: number, ids: readonly number[], seats: number): (number | null)[] {
  const order = shuffled(
    Array.from({ length: seats }, (_, i) => i),
    mulberry32(arrangement),
  );
  const chairs: (number | null)[] = Array.from({ length: seats }, () => null);
  ids.slice(0, seats).forEach((id, i) => {
    chairs[order[i]!] = id;
  });
  return chairs;
}

/**
 * Two seatings are the same if one is the other turned round the table:
 * everyone plays from their own chair (`src/engine/rotate.ts`), so only who
 * sits beside and across from whom can change. AI seats are alike.
 */
export function sameSeating(a: readonly (number | null)[], b: readonly (number | null)[]): boolean {
  if (a.length !== b.length) return false;
  const key = (s: readonly (number | null)[]) => s.map((x) => (x === null ? '-' : String(x))).join(',');
  const target = key(b);
  for (let r = 0; r < a.length; r++) {
    if (key([...a.slice(r), ...a.slice(0, r)]) === target) return true;
  }
  return false;
}

/**
 * The shuffle: a new seed whose seating differs from the current one. If
 * every seating is the same (one person and the AI), the seed moves anyway —
 * pressing it should never feel broken — but nothing changes on the felt.
 */
export function reshuffle(current: number, ids: readonly number[], seats: number, random: () => number): number {
  const now = arrange(current, ids, seats);
  let seed = current;
  for (let i = 0; i < 64; i++) {
    seed = Math.floor(random() * 0xffffffff) >>> 0;
    if (!sameSeating(arrange(seed, ids, seats), now)) return seed;
  }
  return seed;
}

// ---------------------------------------------------------------------------
// Who deals first
// ---------------------------------------------------------------------------

/**
 * The first Dealer of the next game. The winner of the last game deals first
 * — of several winners, the first in rotation after the last dealer. The
 * first game, or one stopped early, is dealt by lot (2026-10-08, the owner's
 * call): any seat, AI or person, drawn from the game's seed, so every screen
 * agrees and nobody is dealt the first deal for having arrived first.
 */
export function firstDealer(previous: StoredGame | null, seats: readonly (number | null)[], seed: number): number {
  if (previous?.winners && previous.winners.length > 0 && previous.lastDealer !== null) {
    const n = previous.seats.length;
    for (let k = 1; k <= n; k++) {
      const seat = (previous.lastDealer + k) % n;
      if (!previous.winners.includes(seat)) continue;
      const person = previous.seats[seat];
      const now = person === null || person === undefined ? -1 : seats.indexOf(person);
      // An AI won, or the winner is not at this game: the seat they won from.
      return now >= 0 ? now : seat % seats.length;
    }
  }
  return Math.floor(mulberry32((seed ^ 0x6a09e667) >>> 0)() * seats.length);
}

/** A game's seed: the room's, mixed with the game's number, so each game deals differently. */
export function gameSeed(roomSeed: number, number: number): number {
  return (Math.imul(roomSeed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(number + 1, 0xc2b2ae35)) >>> 0;
}

/** The roll for a game's draw, from the room's seed: the same on every screen, and in every test. */
export function drawRoll(roomSeed: number, number: number): number {
  return mulberry32(gameSeed(roomSeed, number) ^ 0x5bd1e995)();
}

// ---------------------------------------------------------------------------
// The cast (docs/plans/17-the-cast.md)
// ---------------------------------------------------------------------------

export const DEFAULT_LEVEL: Level = 'medium';

/** A seat level a client sent, as the app has it: a retired Random or Chart is Medium (docs/design.md); anything else null. */
export function cleanLevel(v: unknown): Level | null {
  return appLevel(v);
}

/**
 * Three AIs drawn from the pool of names (personas.ts) by a
 * seed: three different people, at Medium. A table never seats the same name
 * twice; Jim is in the pool twice, so he is twice as likely to be one of them.
 */
export function drawCast(seed: number): CastMember[] {
  const drawn = shuffled(
    AI_PERSONAS.map((p) => p.name),
    mulberry32(seed ^ 0x2545f491),
  );
  return drawn
    .filter((name, i) => drawn.indexOf(name) === i)
    .slice(0, CAST_SIZE)
    .map((name) => ({ name, level: DEFAULT_LEVEL }));
}

/**
 * The cast as a game deals it: every member keeps its level, and the names
 * are drawn afresh from the game's own seed, so each game brings new people
 * to the table (the owner, 2026-10-16: "randomize the AI names each time a
 * game starts"). The seed makes it the same on every screen, and a game
 * resumed from its save gets the same names back.
 */
export function castForGame(cast: readonly CastMember[], gameSeed: number): CastMember[] {
  const names = drawCast(gameSeed);
  return cast.map((m, i) => ({ ...m, name: names[i]!.name }));
}

/**
 * The cast with a stand-in for every AI seat it can't fill. A table keeps one AI fewer than its biggest game seats,
 * since someone is always at it; but a game nobody plays (watchers dealing the AIs in: Oh Sh*t's six seats) needs
 * one more. Stand-ins are drawn by the seed from the names not at the table, at Medium, and never kept.
 */
export function withStandIns(cast: readonly CastMember[], sat: readonly (number | null)[], seed: number): readonly CastMember[] {
  const need = sat.reduce<number>((most, c) => (c === null ? most : Math.max(most, c + 1)), 0);
  if (need <= cast.length) return cast;
  const taken = new Set(cast.map((m) => m.name));
  const drawn = shuffled(
    AI_PERSONAS.map((p) => p.name),
    mulberry32(seed ^ 0x5bd1e995),
  );
  const free = drawn.filter((name, i) => drawn.indexOf(name) === i && !taken.has(name));
  return [...cast, ...free.slice(0, need - cast.length).map((name) => ({ name, level: DEFAULT_LEVEL }))];
}

/** Where a person's partner starts (docs/backlog.md, phase A): Hard, so the person has a strong partner. */
export const PARTNER_LEVEL: Level = 'hard';

/** Whether the AI in `seat` partners a person in `game`: a partnership game, and the seat across a person's. */
export function partnersPerson(game: GameKey, seats: readonly (number | null)[], seat: number): boolean {
  return gameEntry(game).teams === true && seats.length === 4 && seats[seat] === null && seats[(seat + 2) % 4] !== null;
}

/** A cast member's level in a seat: as a person's partner its partner level (Hard until someone changes it), else its own. */
export function memberLevel(m: CastMember, asPartner: boolean): Level {
  return asPartner ? (m.partner ?? PARTNER_LEVEL) : m.level;
}

/** Each seat's level for a game (null for a person's seat), the cast seated as `sat` seats it. */
export function seatLevels(game: GameKey, seats: readonly (number | null)[], sat: readonly (number | null)[], cast: readonly CastMember[]): (Level | null)[] {
  // A stand-in's seat (withStandIns) plays at Medium.
  return sat.map((c, seat) => (c === null ? null : cast[c] ? memberLevel(cast[c], partnersPerson(game, seats, seat)) : DEFAULT_LEVEL));
}

/**
 * A cast as long as the biggest table needs: one kept from before a bigger game came (three AIs, before Oh Sh*t's
 * five seats) keeps every member as it is, and the seats it lacks take the first names the seed draws that are not
 * already at the table, at Medium.
 */
export function fullCast(cast: readonly CastMember[], seed: number): CastMember[] {
  if (cast.length >= CAST_SIZE) return cast.slice(0, CAST_SIZE);
  const taken = new Set(cast.map((m) => m.name));
  const more = drawCast(seed).filter((m) => !taken.has(m.name));
  return [...cast, ...more.slice(0, CAST_SIZE - cast.length)];
}

/** The rules a browser brings to the table it opens, or none: only their shape is checked (protocol.ts, TableRuleSet). */
export function cleanRules(value: unknown): TableRuleSet {
  if (typeof value !== 'object' || value === null) return {};
  return Object.fromEntries(Object.entries(value).filter(([k, v]) => isRule(k, v)).slice(0, MAX_TABLE_RULES)) as TableRuleSet;
}

export function isRule(key: unknown, value: unknown): boolean {
  if (typeof key !== 'string' || key.length > MAX_RULE_LENGTH || !/^[a-z][a-zA-Z0-9]*$/.test(key)) return false;
  return typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)) || (typeof value === 'string' && value.length <= MAX_RULE_LENGTH);
}

/** A cast a browser sent (solo carrying its own AIs into a room): kept only if it is a real one. One saved short of today's size is kept, and filled later (`castOf`). */
export function cleanCast(value: unknown): CastMember[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > CAST_SIZE) return null;
  const names = new Set(AI_PERSONAS.map((p) => p.name));
  const cast = value.map((m) => (m ?? {}) as { name?: unknown; level?: unknown; partner?: unknown });
  if (!cast.every((m) => typeof m.name === 'string' && names.has(m.name) && cleanLevel(m.level) !== null)) return null;
  if (new Set(cast.map((m) => m.name)).size !== cast.length) return null;
  return cast.map((m) => {
    const partner = cleanLevel(m.partner);
    return { name: m.name as string, level: cleanLevel(m.level)!, ...(partner ? { partner } : {}) };
  });
}

/** The table's cast: its own, filled to today's size (`fullCast`), or for a room stored before casts, the one its seed draws. */
export function castOf(t: Pick<TableState, 'cast'> & { seed: number }): CastMember[] {
  return fullCast(t.cast ?? drawCast(t.seed), t.seed).map((m) => {
    const level = cleanLevel(m.level) ?? DEFAULT_LEVEL;
    const partner = m.partner === undefined ? undefined : (cleanLevel(m.partner) ?? undefined);
    if (level === m.level && partner === m.partner) return m;
    const { partner: _old, ...rest } = m;
    return { ...rest, level, ...(partner ? { partner } : {}) };
  });
}

/**
 * Which cast member sits in each seat: the AI seats, in seat order, take the
 * cast in order. So a two-seat game seats the first, a four-seat game with
 * one person the first three, and each seat's level comes back every game
 * (its name is drawn afresh: castForGame).
 */
export function seatCast(seats: readonly (number | null)[]): (number | null)[] {
  let next = 0;
  return seats.map((owner) => (owner === null ? next++ : null));
}

/** A seat's level in a stored game, Medium for a game stored before levels. */
export function levelsOf(g: Pick<StoredGame, 'seats' | 'levels'>): (Level | null)[] {
  return g.seats.map((owner, seat) => (owner !== null ? null : (cleanLevel(g.levels?.[seat]) ?? DEFAULT_LEVEL)));
}
