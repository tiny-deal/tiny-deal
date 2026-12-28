// SPDX-License-Identifier: AGPL-3.0-or-later
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Keeps the stylesheets one layer, with nothing dead in it: no rule for a class the app never writes, and each game's
 * file styling only its own table (CLAUDE.md rule 8). Read as text, so it is a net for leftovers, not a CSS checker.
 */
const SRC = new URL('../', import.meta.url);
const STYLES = new URL('styles/', import.meta.url);

/** Each game's stylesheet, and what its classes start with. */
const GAMES: Record<string, RegExp> = {
  'whist.css': /^(gw|table__row--)/,
  'euchre.css': /^(e(table|seat|hand|kitty|offer|trick)|bid__)/,
  'ninetyNine.css': /^nn/,
  'hearts.css': /^h(table|seat|hand|broken|trick)/,
  'schnapsen.css': /^sn/,
  'ohSht.css': /^os/,
  'oceans.css': /^oe/,
};

/** Rules in a game's file that name none of its classes, on purpose. */
const SHARED: Record<string, string[]> = {
  // Ninety-Nine is the only game whose felt says a bid this way.
  'ninetyNine.css': ['.chip--bid'],
};

const source = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
  .map((f) => readFileSync(new URL(f, SRC), 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*/g, ' '))
  .join('\n');
const words = new Set(source.match(/[\w-]+/g));

/** Written whole somewhere, or built from a stem (`chip--${suit}`) or on a base (`${base}__dots`). */
const written = (name: string) => {
  if (words.has(name)) return true;
  const [base, end] = [name.slice(0, name.indexOf('__')), name.slice(name.indexOf('__'))];
  if (end.startsWith('__') && words.has(base) && new RegExp(`\\}${end}(?![\\w-])`).test(source)) return true;
  const stem = /^(.*(?:--|__|-))[^-_]+$/.exec(name)?.[1];
  return stem !== undefined && source.includes(`${stem}\${`);
};

/** Every selector in a stylesheet, one per comma. */
const selectors = (file: string) =>
  [...readFileSync(new URL(file, STYLES), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{/g)]
    .map((m) => m[1]!.trim())
    .filter((s) => !s.startsWith('@') && !/^(from|to|[\d.]+%)/.test(s))
    .flatMap((s) => s.split(/,(?![^()]*\))/))
    .map((s) => s.trim().replace(/\s+/g, ' '));
const classes = (selector: string) => [...selector.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]!);

describe('the stylesheets', () => {
  const files = readdirSync(STYLES).filter((f) => f.endsWith('.css'));

  it('are all imported, once', () => {
    const imported = [...readFileSync(new URL('index.css', STYLES), 'utf8').matchAll(/@import '\.\/(.+?)'/g)].map((m) => m[1]!);
    expect(imported.sort()).toEqual(files.filter((f) => f !== 'index.css').sort());
  });

  it.each(files)('%s styles only classes the app writes', (file) => {
    expect([...new Set(selectors(file).flatMap(classes))].filter((c) => !written(c))).toEqual([]);
  });

  it.each(Object.entries(GAMES))("%s styles only its own game's table", (file, own) => {
    const others = Object.values(GAMES).filter((g) => g !== own);
    const stray = selectors(file).filter((s) => {
      const names = classes(s);
      return !names.some((c) => own.test(c)) || names.some((c) => others.some((g) => g.test(c)));
    });
    expect(stray.filter((s) => !SHARED[file]?.includes(s))).toEqual([]);
  });

  // A game made by `npm run new-game` keeps its stylesheet with its table: every class of its own begins with its key.
  it("a new game's own file styles only its own table", () => {
    for (const path of readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) => /^\w+\/[\w-]+\.css$/.test(f) && !f.startsWith('styles/'))) {
      const key = path.split('/')[1]!.replace('.css', '');
      expect([path, selectors(`../${path}`).filter((sel) => !sel.includes(`.${key}-`))]).toEqual([path, []]);
    }
  });
});
