// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A new game, made to run (docs/new-game.md):
 *
 *   npm run new-game -- <key> "<Name>" --seats N [--short "<Short name>"]
 *
 * Writes the game's own files from scripts/new-game/template/ (engine and test, AI, rules stub, and its table, log,
 * strip, events and reference match under src/ui/<game>/), and its line in each shared list. It plays at /<key> on the
 * pre-release site at once, whist with spades trump, behind the preview flag; the author's work is the rules.
 *
 * The template: `__Name__` and its kin are the game's names, and a `//#seats N` … `//#end` block is kept at N seats (`2,3` at either).
 * The table is template/ui.Table.tsx.tpl, the one file that draws.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { camel } from '../../src/gameFiles';
import { isGameKey } from '../../src/rooms/protocol';

const root = join(import.meta.dirname, '../..');
const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const seats = Number(flag('seats') ?? NaN);
const short = flag('short');
const [key = '', label = ''] = args;

/** By seats: the lowest card dealt, the target, and how long a watched game takes to show a second deal (games.mjs). */
const BY_SEATS: Record<number, { lowest: number; goal: number; watch: number; word: string; pack: string }> = {
  2: { lowest: 9, goal: 21, watch: 60_000, word: 'two', pack: 'Twenty-four cards, the nines and up.' },
  3: { lowest: 6, goal: 21, watch: 75_000, word: 'three', pack: 'Thirty-six cards, the sixes and up.' },
  4: { lowest: 2, goal: 15, watch: 110_000, word: 'four', pack: 'A standard 52-card pack.' },
};

function stop(why: string): never {
  console.error(`${why}\nusage: npm run new-game -- <key> "<Name>" --seats 2|3|4 [--short "<Short name>"]`);
  process.exit(1);
}
if (!/^[a-z][a-z0-9]*(-[a-z][a-z0-9]*)*$/.test(key)) stop(`"${key}" is not a key: lower-case words joined by hyphens, as its address will read (/oh-hell)`);
if (isGameKey(key)) stop(`${key} is a game already`);
if (!label || /['\\\n]/.test(label)) stop('the game needs a name, in quotes (a typographic ’ where it has an apostrophe)');
if (short !== undefined && /['\\\n]/.test(short)) stop('the short name takes a typographic ’, not a straight one');
const shape = BY_SEATS[seats];
if (!shape) stop(seats === 5 ? 'no template seats five: start from four, then take Oh Sh*t’s table (kit--5) and its shell' : `--seats ${seats || '?'}: the kit seats two, three or four from here`);

const name = camel(key);
const Name = name[0]!.toUpperCase() + name.slice(1);
const CONST = key.replace(/-/g, '_').toUpperCase();
const hand = ((15 - shape.lowest) * 4) / seats;
const words: Record<string, string> = {
  __name__: name,
  __Name__: Name,
  __CONST__: CONST,
  __key__: key,
  __Label__: label,
  __SEATS__: String(seats),
  __SEATS_WORD__: shape.word,
  __LOWEST__: String(shape.lowest),
  __GAME_TO__: String(shape.goal),
  __GAME_TO_LONG__: String(shape.goal * 2),
  __HAND__: String(hand),
  __HAND_GAPS__: String(hand - 1),
  __PACK_WORDS__: shape.pack,
};

const FILES: Record<string, string> = {
  'engine.ts': `src/engine/${name}.ts`,
  'engine.test.ts': `src/engine/${name}.test.ts`,
  'ai.index.ts': `src/ai/${name}/index.ts`,
  'ai.knobs.ts': `src/ai/${name}/knobs.ts`,
  'ai.player.ts': `src/ai/${name}/player.ts`,
  'ui.use.ts': `src/ui/${name}/use${Name}.ts`,
  'ui.Worker.ts': `src/ui/${name}/${name}Worker.ts`,
  'ui.App.tsx': `src/ui/${name}/${Name}App.tsx`,
  'ui.Table.tsx': `src/ui/${name}/${Name}Table.tsx`,
  'ui.Log.tsx': `src/ui/${name}/${Name}Log.tsx`,
  'ui.narration.ts': `src/ui/${name}/narration.ts`,
  'ui.events.ts': `src/ui/${name}/events.ts`,
  'ui.reference.ts': `src/ui/${name}/reference.ts`,
  'ui.referee.ts': `src/ui/${name}/referee.ts`,
  'ui.test.ts': `src/ui/${name}/${name}.test.ts`,
  'ui.css': `src/ui/${name}/${key}.css`,
  'rules.md': `docs/rules-${key}.md`,
};

function fill(text: string): string {
  const kept: string[] = [];
  let keeping = true;
  for (const line of text.split('\n')) {
    const only = /^\/\/#seats ([\d,]+)$/.exec(line);
    if (only) keeping = only[1]!.split(',').includes(String(seats));
    else if (line === '//#end') keeping = true;
    else if (keeping) kept.push(line);
  }
  // `__CONST___REFERENCE`: the token first, then the rest of the name.
  return kept.join('\n').replace(/__(?:[A-Z]+(?:_[A-Z]+)*|[a-z]+|[A-Z][a-z]+)__/g, (t) => words[t] ?? stop(`the template says ${t}, which is no name`));
}

/** The shared lists: the file, the line a new one goes before, and the new one. All read before any is written. */
const q = /^[a-z0-9]+$/.test(key) ? key : `'${key}'`;
const LISTS: [file: string, before: string, line: string][] = [
  ['src/rooms/protocol.ts', '} as const satisfies Record<string, GameEntry>;', `  ${q}: { label: '${label}',${short ? ` short: '${short}',` : ''} seats: ${seats}, preview: true },`],
  ['src/engine/specs.ts', "import { dealerAtStart, specAt, type TableSpec } from './spec';", `import { ${name}Spec } from './${name}';`],
  ['src/engine/specs.ts', '};\n/* eslint-enable', `  ${q}: ${name}Spec,`],
  ['src/ui/gameRegistry.ts', "import type { KnobFile, KnobValues } from '../ai/engine/knobs';", `import { ${CONST} } from '../ai/${name}/knobs';`],
  ['src/ui/gameRegistry.ts', "import type { RoomSeatContext } from './useRoomLink';", `import { ${CONST}_REFERENCE } from './${name}/reference';`],
  ['src/ui/gameRegistry.ts', '};\n\nconst loaded', `  ${q}: {\n    app: () => import('./${name}/${Name}App').then((m) => m.${Name}App),\n    knobs: ${CONST},\n    backdrop: ${CONST}_REFERENCE,\n  },`],
  ['scripts/smoke/games.mjs', '];\n\n/**', `  { key: '${key}', short: '${name}', preview: true, reference: '${name}/reference.json', seed: 7, watch: { ms: ${shape.watch}, deals: 2, handEnd: true }, moves: [] },`],
];
/** And its place on the review page, whose list is one line. The public copy (docs/public-copy.md) has no review page. */
const REVIEW = { file: 'public/design/review.html', before: 'const GAMES = [[', line: `const GAMES = [['${key}', '${label}'], [` };
const read = (f: string) => readFileSync(join(root, f), 'utf8');
const lists = new Map<string, string>();
for (const [file, before, line] of LISTS) {
  const text = lists.get(file) ?? read(file);
  if (text.split(before).length !== 2) stop(`${file} has changed shape: no one line reading ${JSON.stringify(before)} (scripts/new-game/make.mts, LISTS)`);
  lists.set(file, text.replace(before, () => `${line}\n${before}`));
}
if (existsSync(join(root, REVIEW.file))) {
  if (read(REVIEW.file).split(REVIEW.before).length !== 2) stop(`${REVIEW.file} has changed shape: no one ${REVIEW.before}`);
  lists.set(REVIEW.file, read(REVIEW.file).replace(REVIEW.before, () => REVIEW.line));
}
const files = Object.entries(FILES).map(([from, to]) => [to, fill(readFileSync(join(import.meta.dirname, 'template', `${from}.tpl`), 'utf8'))] as const);
for (const [to] of files) if (existsSync(join(root, to))) stop(`${to} is there already`);

const write = (file: string, text: string) => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};
for (const [to, text] of files) write(to, text);
for (const [file, text] of lists) write(file, text);
// A first reference match, so its replay and the match behind its home work from the start.
write(`src/ui/${name}/reference.json`, '{}\n');
const match = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/reference-match.mts', key, '40'], { cwd: root, stdio: 'inherit' });
if (match.status !== 0) stop('the game is written, but its reference match failed: npx tsx scripts/reference-match.mts ' + key);

console.log(`
${label} is made, and plays:  npm run dev, then http://localhost:5173/${key}

  Its own files     ${files.map(([to]) => to).join('\n                    ')}
  One line each in  ${[...lists.keys()].join('\n                    ')}

Next: the rules, docs/rules-${key}.md, then src/engine/${name}.ts (the guide: docs/new-game.md).${
  existsSync(join(import.meta.dirname, 'check.mts')) ? ` What it still lacks before release:\n  npm run game-check -- ${key}` : ''
}`);
