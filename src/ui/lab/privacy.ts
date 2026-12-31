// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What the lab may publish (docs/lab-dashboard.md, what is public). The
 * digest is public the moment it is uploaded and the repo may be public one
 * day, so every digest is held to this before it is written, before it is
 * uploaded (lab-digest.yml) and in `npm test`:
 *
 * - an allow-list of fields: anything not listed here is refused, so a new
 *   field is a decision made in this file, not an accident;
 * - no identifiers in any string or key: emails, AWS account ids, ARNs and
 *   AWS hostnames, GitHub links, hashes and record ids, and the deny list
 *   (the repo's owner and authors, and PRIVACY_DENY);
 * - people's results only in cells of at least CELL_FLOOR games, and only
 *   from tables with one person at them;
 * - nothing about the AWS account beyond the project's own costs.
 *
 * Self-contained, with no imports, so the workflow runs it with plain Node.
 */

export const CELL_FLOOR = 10;

/** `scalar`: a string, number or boolean (a table cell). */
type Leaf = 'string' | 'number' | 'boolean' | 'scalar';
type Shape = Leaf | readonly [Shape] | { readonly [key: string]: Shape };
/** A map with any keys (the panel's agents, a game's record count): `{ '*': shape }`. */
const ANY = '*';

const RATING = { id: 'string', rating: 'number', range: ['number'], games: 'number' } as const;
/** A pooled result; under the floor, `held` says only that there are some games, and the rest is zero. */
const POOLED = { label: 'string', games: 'number', won: 'number', range: ['number'], performance: 'number', held: 'boolean' } as const;

/** Every field the digest may have. `null` is allowed wherever a value is. */
export const DIGEST_SHAPE: Shape = {
  at: 'string',
  commit: 'string',
  statusUrl: 'string',
  zero: 'string',
  runs: [
    {
      id: 'string', at: 'string', script: 'string', command: 'string', args: 'string', game: 'string', shards: 'number', commit: 'string', state: 'string',
      jobs: { succeeded: 'number', failed: 'number', running: 'number', pending: 'number' },
      purpose: 'string', entry: 'number', participants: ['string'], games: 'number', vcpuHours: 'number', minutes: 'number', ratings: [RATING], anchored: 'boolean', final: 'boolean',
    },
  ],
  spend: {
    rate: 'number',
    rateFrom: 'string',
    tagged: 'boolean',
    month: { estimated: 'number', billed: 'number' },
    days: [{ day: 'string', estimated: 'number', billed: 'number' }],
  },
  engines: [
    {
      id: 'string', game: 'string', name: 'string', current: 'boolean', kind: 'string', search: 'string', evaluation: 'string', notation: 'string', switchAt: 'string', scoring: 'string', variant: 'string', sees: 'string', runs: 'number',
      family: 'string', about: 'string', frozen: 'boolean', privileged: 'boolean', ledger: 'number',
      latest: { ...RATING, run: 'string', field: 'number' }, status: 'string', note: 'string',
    },
  ],
  panel: { [ANY]: 'number' },
  humans: {
    rule: 'string',
    floor: 'number',
    records: { total: 'number', byGame: { [ANY]: 'number' }, from: 'string', to: 'string' },
    whist: {
      rows: [{ key: 'string', lab: 'boolean', opponent: 'string', label: 'string', games: 'number', won: 'number', range: ['number'], performance: 'number', performanceRange: ['number'], opponentRating: 'number', finished: 'number', wonAtEnd: 'number' }],
      leftOut: 'number',
      released: POOLED,
      lab: POOLED,
      labKeys: ['string'],
    },
    otherGames: [{ game: 'string', table: 'string', games: 'number', won: 'number', chance: 'number' }],
  },
  /** People as rows of the league table: populations only, never one person (docs/lab-dashboard.md). */
  people: [{ id: 'string', label: 'string', population: 'string', games: 'number', won: 'number', opponents: ['string'], rating: 'number', range: ['number'], held: 'boolean' }],
  threads: [{ title: 'string', status: 'string', entry: 'number', note: 'string' }],
  notebook: [{ date: 'string', entry: 'number', title: 'string' }],
};

/**
 * A report in the Reports tab (docs/lab-dashboard.md, Reports): a run's results, written up as blocks of a
 * few kinds. Engines' results only: there is no field for people, and a report about people's play would be
 * a decision made here first, under the same floor as the digest's.
 */
const BLOCK: Shape = {
  kind: 'string',
  id: 'string',
  title: 'string',
  text: 'string',
  note: 'string',
  /** kpis */
  kpis: [{ label: 'string', value: 'string', sub: 'string' }],
  /** table: columns, then a row an object of cells by column key */
  columns: [{ key: 'string', label: 'string', num: 'boolean', mono: 'boolean', title: 'string' }],
  rows: [{ [ANY]: 'scalar' }],
  /** heatmap (crosstab): a value a cell, its text, and the scale it is coloured on */
  rowLabels: ['string'],
  colLabels: ['string'],
  cells: [['number']],
  cellText: [['string']],
  scale: { min: 'number', mid: 'number', max: 'number', low: 'string', high: 'string' },
  /** scatter: points with ranges, a log axis, and a line through some of them (a frontier) */
  points: [{ label: 'string', x: 'number', y: 'number', lo: 'number', hi: 'number', group: 'string', on: 'boolean' }],
  x: { label: 'string', log: 'boolean', unit: 'string' },
  y: { label: 'string', unit: 'string' },
  /** lines: series over x (a trick, a chance), each with an optional band; a reference line */
  series: [{ label: 'string', group: 'string', xs: ['number'], values: ['number'], lo: ['number'], hi: ['number'], dash: 'boolean' }],
  xLabels: ['string'],
  ref: 'string',
  /** forest: values with ranges, a row each */
  items: [{ label: 'string', value: 'number', lo: 'number', hi: 'number', group: 'string', sub: 'string' }],
  zero: 'number',
  unit: 'string',
  /** callout / text: a verdict on a prediction */
  verdict: 'string',
  /** books: the games a report opens up, each in a file of its own beside it (GAMEBOOK_SHAPE) */
  books: [{ file: 'string', title: 'string', tags: ['string'], seats: ['string'], margin: 'number', decisions: 'number', split: 'number', note: 'string', marks: [{ move: 'number', text: 'string' }] }],
};
export const REPORT_SHAPE: Shape = {
  id: 'string',
  run: 'string',
  title: 'string',
  at: 'string',
  status: 'string',
  entry: 'number',
  summary: 'string',
  blocks: [BLOCK],
};
/** The Reports tab's list of reports. */
export const REPORTS_SHAPE: Shape = {
  at: 'string',
  reports: [{ id: 'string', run: 'string', title: 'string', at: 'string', status: 'string', entry: 'number', summary: 'string' }],
};

/**
 * A game book (scripts/lab/gamebook.mts): one engine game from a run, every building decision opened up, each
 * engine's card, values and guts. Engines only: a book is made from the Vault, where no person plays.
 */
const GUTS: Shape = {
  kind: 'string',
  judge: 'string',
  candidates: ['string'],
  /** an imagined deal: the opponent's hand and the stock, each as a string of cards */
  worlds: [['string']],
  cells: [['number']],
  replies: [['string']],
  lines: [['string']],
  half: 'number',
  /** ismcts: each tree a list of nodes [parent, key, visits, mean, availability, mover] */
  owners: ['number'],
  trees: [[['scalar']]],
  leaves: [{ card: 'string', rewards: ['number'], plies: ['number'] }],
  bins: 'string',
  growth: [['number']],
  /** blind: each candidate's replies as [card, chance, worth] */
  answers: [[['scalar']]],
};
const BOOK_ENGINE: Shape = {
  card: 'string',
  again: 'string',
  inGame: 'boolean',
  ms: 'number',
  values: ['number'],
  visits: ['number'],
  guts: [GUTS],
  truth: { cells: ['number'], replies: ['string'], lines: ['string'] },
};
export const GAMEBOOK_SHAPE: Shape = {
  id: 'string',
  title: 'string',
  tags: ['string'],
  game: 'string',
  seed: 'number',
  gameNo: 'number',
  seats: ['string'],
  moves: ['string'],
  result: { points: ['number'], margin: ['number'] },
  engines: ['string'],
  decisions: [
    {
      move: 'number',
      trick: 'number',
      seat: 'number',
      played: 'string',
      rules: 'string',
      candidates: ['string'],
      engines: { [ANY]: BOOK_ENGINE },
      refs: { mo: ['number'], moVisits: ['number'], exact: ['number'], faceUp: ['number'] },
    },
  ],
};

/** Everything wrong with a game book, for publishing; empty when it may go out. */
export function gamebookProblems(book: unknown, options: PrivacyOptions = {}): string[] {
  return shapeProblems(book, GAMEBOOK_SHAPE, options);
}

/**
 * The Notebook tab's copy of docs/notebook.md (scripts/lab/notebook.mts): its pages, and the entries withheld
 * because they report on individual people's play (their numbers only, and why).
 */
export const NOTEBOOK_SHAPE: Shape = {
  at: 'string',
  commit: 'string',
  pages: [{ id: 'string', kind: 'string', title: 'string', date: 'string', entry: 'number', text: 'string' }],
  withheld: [{ entry: 'number', date: 'string', reason: 'string' }],
};

/** Everything wrong with the notebook's public copy; empty when it may go out. */
export function notebookProblems(notebook: unknown, options: PrivacyOptions = {}): string[] {
  return shapeProblems(notebook, NOTEBOOK_SHAPE, options);
}

/** Identifiers that never belong in a public file, by what they look like. */
const PATTERNS: [string, RegExp][] = [
  ['an email address', /[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}\b/i],
  ['an AWS account id', /(?<!\d)\d{12}(?!\d)/],
  ['an ARN', /\barn:aws/i],
  ['an AWS hostname', /amazonaws\.com|\.on\.aws\b|cloudfront\.net/i],
  ['a GitHub link', /github\.com|githubusercontent|users\.noreply/i],
  ['a hash or record id', /[0-9a-f]{32,}/i],
];
const RUN_ID = /\b\d{8}-\d{6}-\d+\b/g;
/** The one AWS address the digest publishes on purpose: the compute stack's status URL. */
const STATUS_URL = /^https:\/\/[a-z0-9]+\.lambda-url\.us-east-1\.on\.aws\/?$/;

/**
 * Who must never be named, from what the checkout knows: PRIVACY_DENY (comma-separated), the repo's owner
 * (the remote, or GITHUB_REPOSITORY_OWNER in Actions), and every commit author but Claude (`git log
 * --format=%an|%ae`): each name, its parts, and the local part of each address.
 */
export function denyList(input: { env?: string; owner?: string; remote?: string; authors?: string }): string[] {
  const words = new Set<string>();
  const add = (w: string | undefined) => {
    if (w && w.trim().length >= 3) words.add(w.trim());
  };
  for (const w of (input.env ?? '').split(',')) add(w);
  add(input.owner);
  add(/([^/:]+)\/[^/]+?(?:\.git)?\/?$/.exec((input.remote ?? '').trim())?.[1]);
  for (const line of (input.authors ?? '').split('\n')) {
    const [name = '', email = ''] = line.split('|');
    if (!line || email === 'noreply@anthropic.com' || name === 'Claude') continue;
    add(name);
    name.split(/\s+/).forEach(add);
    add(email.split('@')[0]?.replace(/^\d+\+/, ''));
  }
  return [...words];
}

export interface PrivacyOptions {
  /** Names and handles that must never appear, whole word, any case: the owner, the authors, PRIVACY_DENY. */
  deny?: readonly string[];
}

/** Everything wrong with `value` against `shape`: fields nobody allowed, and identifiers in any string or key. */
function shapeProblems(value: unknown, root: Shape, options: PrivacyOptions): string[] {
  const problems: string[] = [];
  const deny = (options.deny ?? []).map((w) => w.trim()).filter((w) => w.length >= 3);
  const denied = deny.length ? new RegExp(`(?<![a-z0-9])(${deny.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![a-z0-9])`, 'i') : null;

  const scan = (text: string, path: string) => {
    // A run's id (date, time, its GitHub Actions run number) is published on purpose; it is no account id.
    const bare = text.replace(RUN_ID, '');
    for (const [what, re] of PATTERNS) if (re.test(bare)) problems.push(`${path}: looks like ${what}`);
    if (denied?.test(text)) problems.push(`${path}: names someone on the deny list`);
  };

  const walk = (value: unknown, shape: Shape, path: string) => {
    if (value === null) return;
    if (typeof shape === 'string') {
      const ok = shape === 'scalar' ? ['string', 'number', 'boolean'].includes(typeof value) : typeof value === shape;
      if (!ok) problems.push(`${path}: expected a ${shape}`);
      else if (typeof value === 'string') {
        if (path === 'statusUrl') {
          if (value !== '' && !STATUS_URL.test(value)) problems.push(`${path}: not a status function URL`);
        } else scan(value, path);
      }
      return;
    }
    if (Array.isArray(shape)) {
      if (!Array.isArray(value)) return void problems.push(`${path}: expected a list`);
      value.forEach((v, i) => walk(v, shape[0] as Shape, `${path}[${i}]`));
      return;
    }
    if (typeof value !== 'object' || Array.isArray(value)) return void problems.push(`${path}: expected an object`);
    const fields = shape as { readonly [key: string]: Shape };
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const at = path ? `${path}.${k}` : k;
      scan(k, `${at} (key)`);
      const sub = fields[k] ?? fields[ANY];
      if (sub === undefined) problems.push(`${at}: not an allowed field`);
      else walk(v, sub, at);
    }
  };
  walk(value, root, '');
  return problems;
}

/** Fewest finished hands before a player, or a game's players together, are placed on the strength scale. */
export const PLAYER_FLOOR = 20;
/** How many hands a player's row says are behind it: never the count, which could be matched to a person. */
export const HANDS_BANDS = ['20 to 49', '50 to 99', '100 to 199', '200 or more'] as const;
export const handsBand = (n: number): string => HANDS_BANDS[n >= 200 ? 3 : n >= 100 ? 2 : n >= 50 ? 1 : 0];

const STRENGTH_ROW: Shape = { kind: 'string', label: 'string', where: 'string', elo: 'number', range: ['number'], deals: 'number', on: 'string' };
/**
 * The strength dashboard (docs/lab-dashboard.md, Strength), the one page with a row for a single player: behind the
 * pre-release site's lock, never in the public copy. A player's row is an Elo, its range and a band of hands. Its
 * `ref` differs in every game, so nothing here says that two games' rows are one player: only the usage dashboard's
 * numbers do, which are never in the repository (ADR 0021).
 */
export const STRENGTH_SHAPE: Shape = {
  at: 'string',
  live: { commit: 'string', on: 'string' },
  pre: 'string',
  games: [
    {
      game: 'string',
      label: 'string',
      offered: 'boolean',
      levels: [STRENGTH_ROW],
      outside: [STRENGTH_ROW],
      everyone: { elo: 'number', range: ['number'] },
      /** The owner, by the devices they named themselves (src/ui/tester.ts). */
      you: { elo: 'number', range: ['number'], hands: 'number' },
      people: { hands: 'number', regular: 'number', keepers: 'number', enough: 'number' },
      players: [{ group: 'string', ref: 'string', elo: 'number', range: ['number'], hands: 'string' }],
    },
  ],
};

/** Everything wrong with the strength dashboard's numbers; empty when they may go up. */
export function strengthProblems(strength: unknown, options: PrivacyOptions = {}): string[] {
  const problems = shapeProblems(strength, STRENGTH_SHAPE, options);
  const games = (strength as { games?: { everyone: unknown; people: { hands: number }; players: { hands: string }[] }[] } | null)?.games ?? [];
  games.forEach((g, i) => {
    if (g.everyone && g.people.hands < PLAYER_FLOOR) problems.push(`games[${i}].everyone: ${g.people.hands} hands, under the floor of ${PLAYER_FLOOR}`);
    if (g.players.length > 9) problems.push(`games[${i}].players: more than nine`);
    g.players.forEach((p, k) => {
      if (!(HANDS_BANDS as readonly string[]).includes(p.hands)) problems.push(`games[${i}].players[${k}].hands: not a band`);
    });
  });
  return problems;
}

/**
 * The usage dashboard (docs/lab-dashboard.md, Usage; ADR 0019): a row a game, behind the pre-release site's lock and
 * never in the repository or the public copy. A player who keeps stats is a number, counted from the first; nobody
 * else is told apart. No record id, seed or move, and a date, never a time.
 */
export const USAGE_SHAPE: Shape = {
  at: 'string',
  counted: 'string',
  strength: { [ANY]: 'number' },
  /** What the owner calls a player, by their number: never who they are. */
  names: { [ANY]: 'string' },
  months: [{ month: 'string', people: 'number', least: 'boolean' }],
  games: [
    { date: 'string', zone: 'string', game: 'string', site: 'string', seats: ['scalar'], score: ['number'], winner: 'number', hands: 'number', done: 'boolean', assisted: 'boolean', rules: ['string'] },
  ],
};

/** Everything wrong with the usage dashboard's numbers; empty when they may go up. */
export function usageProblems(usage: unknown, options: PrivacyOptions = {}): string[] {
  const problems = shapeProblems(usage, USAGE_SHAPE, options);
  const games = (usage as { games?: { date: string }[] } | null)?.games ?? [];
  games.forEach((g, i) => {
    if (!/^\d{4}-\d\d-\d\d$/.test(g.date)) problems.push(`games[${i}].date: more than a date`);
  });
  return problems;
}

/**
 * The costs dashboard (docs/lab-dashboard.md, Costs; ADR 0022): the project's own costs, behind the pre-release site's
 * lock and never in the repository. The account's other projects are left out before this.
 */
export const COSTS_SHAPE: Shape = {
  at: 'string',
  months: [{ month: 'string', lines: { domains: 'number', compute: 'number', dns: 'number', site: 'number', lookups: 'number' } }],
  domains: [{ name: 'string', paid: 'number', from: 'string', to: 'string' }],
  unplaced: [{ service: 'string', amount: 'number' }],
};

/** Everything wrong with the costs dashboard's numbers; they are not answered unless this is empty. */
export const costProblems = (costs: unknown): string[] => shapeProblems(costs, COSTS_SHAPE, {});

/**
 * The TV page (docs/lab-dashboard.md, TV; ADR 0020): a usage row for each game of the last day, with when it was
 * last heard from, to the minute, and the tables open now by their game and how many are at them. No record id, room
 * code or name. A game's moves are answered apart, by its key, once it has finished or been left (src/live/feed.ts).
 */
export const LIVE_SHAPE: Shape = {
  at: 'string',
  names: { [ANY]: 'string' },
  games: [{ ...(USAGE_SHAPE as { games: readonly [{ readonly [key: string]: Shape }] }).games[0], key: 'string', first: 'string', last: 'string', now: 'boolean', moves: 'number', ready: 'boolean' }],
  tables: [{ game: 'string', phase: 'string', people: 'number', seats: 'number' }],
};

/** Everything wrong with a live feed; the feed is not answered unless this is empty. */
export function liveProblems(feed: unknown): string[] {
  const problems = shapeProblems(feed, LIVE_SHAPE, {});
  for (const g of (feed as { games?: { first: string | null; last: string | null }[] } | null)?.games ?? []) for (const t of [g.first, g.last]) if (t !== null && !/T\d\d:\d\d:00\.000Z$/.test(t)) problems.push('games: more than a minute');
  return problems;
}

/** Everything wrong with a report for the Results tab, or its list (`list`), for publishing; empty when it may go out. */
export function reportProblems(report: unknown, options: PrivacyOptions = {}, list = false): string[] {
  return shapeProblems(report, list ? REPORTS_SHAPE : REPORT_SHAPE, options);
}

/** Everything wrong with a digest, for publishing; empty when it may go out. */
export function privacyProblems(digest: unknown, options: PrivacyOptions = {}): string[] {
  const problems = shapeProblems(digest, DIGEST_SHAPE, options);

  // People: cells of at least the floor, and one person at the table.
  const humans = (digest as { humans?: Record<string, unknown> } | null)?.humans as
    | { whist?: { rows?: { games: number }[]; released?: { games: number }; lab?: { games: number } }; otherGames?: { games: number; table: string }[] }
    | undefined;
  const small = (n: number) => n > 0 && n < CELL_FLOOR;
  humans?.whist?.rows?.forEach((r, i) => small(r.games) && problems.push(`humans.whist.rows[${i}]: ${r.games} games, under the floor of ${CELL_FLOOR}`));
  for (const k of ['released', 'lab'] as const) {
    const g = humans?.whist?.[k]?.games ?? 0;
    if (small(g)) problems.push(`humans.whist.${k}: ${g} games, under the floor of ${CELL_FLOOR}`);
  }
  // People's rows in the league table: populations, at the floor.
  const rows = (digest as { people?: { games: number; population: string }[] } | null)?.people ?? [];
  rows.forEach((r, i) => {
    if (small(r.games)) problems.push(`people[${i}]: ${r.games} games, under the floor of ${CELL_FLOOR}`);
    if (!/players$/.test(r.population)) problems.push(`people[${i}]: not a population`);
  });
  humans?.otherGames?.forEach((r, i) => {
    if (small(r.games)) problems.push(`humans.otherGames[${i}]: ${r.games} games, under the floor of ${CELL_FLOOR}`);
    if (/people/i.test(r.table)) problems.push(`humans.otherGames[${i}]: a table with more than one person`);
  });
  return problems;
}
