// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The AI picker (docs/plans/17-the-cast.md), at a solo table: every AI seat
 * at seating is just "AI" until its game names it (the owner, 2026-10-16),
 * shows its level, and cycles through Easy, Medium and Hard on a tap, round
 * again and never Random or Chart (the owner, 2026-10-14), with three dots
 * for a moment. In the game each AI's name says its level, a tap there moves
 * it on too, the strip says who did, and a reload keeps it all. The next game
 * draws new names, at the same levels.
 */
import { BASE, shot, until, VIEWS, wait } from '../lib.mjs';

const seats = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.seat-s--pick')].map((b) => ({
      lines: [...b.querySelectorAll('.seat-s__name, .seat-s__mark')].map((e) => ({ text: e.innerText, name: e.classList.contains('seat-s__name') })),
      level: b.dataset.level,
      dots: !!b.querySelector('.seat-s__dots--on'),
      box: (({ width, height }) => ({ width: Math.round(width), height: Math.round(height) }))(b.getBoundingClientRect()),
    })),
  );

export default {
  name: 'picker',
  async run({ browser, check }) {
    const ctx = await browser.newContext(VIEWS.phone);
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      try {
        if (!sessionStorage.getItem('picker-primed')) {
          localStorage.clear();
          localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast' }));
          sessionStorage.setItem('picker-primed', '1');
        }
      } catch {
        /* private mode */
      }
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${BASE}/hearts`);
    await page.waitForSelector('.seating__ready');

    let s = await seats(page);
    check('three AI seats, each a box you can tap', s.length === 3, s.length);
    check('each is just "AI" until the game names it, over Medium', s.every((x) => x.lines[0].name && x.lines[0].text === 'AI' && x.lines[1].text === 'Medium'), s);
    const box = s[0].box;

    // From Medium: Hard, Easy, Medium, and round again. Never Random or Chart.
    const first = page.locator('.seat-s--pick').first();
    const seen = [];
    for (let i = 0; i < 5; i++) {
      await first.click();
      s = await seats(page);
      seen.push({ level: s[0].level, text: s[0].lines.map((l) => l.text).join('|'), dots: await page.locator('.seat-s--pick').first().locator('.seat-s__dots i').count() });
    }
    check('five taps cycle Hard, Easy, Medium, Hard, Easy: three levels, round again', seen.map((x) => x.level).join() === 'hard,easy,medium,hard,easy', seen);
    check('it never shows Random or Chart, at any tap', seen.every((x) => !/random|chart/i.test(`${x.level} ${x.text}`)), seen);
    check('the name stays "AI", over the level', s[0].lines[0].name && s[0].lines[0].text === 'AI' && s[0].lines[1].text === 'Easy', s[0]);
    check('for a moment three dots show where it is', s[0].dots && seen.every((x) => x.dots === 3), seen);
    check('and the box never resizes', s[0].box.width === box.width && s[0].box.height === box.height, { before: box, after: s[0].box });
    await page.locator('.seat-s--pick').nth(1).click();
    s = await seats(page);
    check('one tap moves the next seat to Hard', s[1].level === 'hard' && s[1].lines[1].text === 'Hard', s[1]);
    check('the strip says it of an AI, nobody named yet', await until(page, async () => (await page.locator('.strip').innerText()).includes('You set an AI to Hard'), { tries: 20 }), await page.locator('.strip').innerText());
    await shot(page, 'picker-seating');
    check('the dots go again', await until(page, async () => !(await seats(page))[0].dots, { tries: 20 }));

    // Deal: the game names its AIs, three different names, each at the level its seat was set to.
    const dealt = async () => {
      await page.locator('.seating__ready').click();
      await page.waitForSelector('.table');
      const deal = page.getByRole('button', { name: 'Deal', exact: true });
      if (await deal.count()) await deal.click();
      await wait(page, 800);
    };
    await dealt();
    const labels = () => page.evaluate(() => [...document.querySelectorAll('.kit-name__text--ai')].map((e) => ({ text: ((t) => (t.includes('\n') || !e.dataset.level ? t : `${t}\n${e.dataset.level[0].toUpperCase()}${e.dataset.level.slice(1)}`))(e.innerText.trim()), level: e.dataset.level, width: Math.round(e.getBoundingClientRect().width), dots: !!e.querySelector('.kit-name__dots--on') })));
    let felt = await labels();
    const nameOf = (x) => x.text.split('\n')[0];
    const names = felt.map(nameOf);
    const named = (n) => felt.find((x) => nameOf(x) === n);
    check('the game names its AIs: three different people, none of them "AI"', names.length === 3 && new Set(names).size === 3 && !names.includes('AI'), felt);
    check('each name shows its seat’s level under it', felt.map((x) => x.text.split('\n')[1]).sort().join() === 'Easy,Hard,Medium', felt);
    // The one still at Medium, to tap mid-game.
    const medium = nameOf(felt.find((x) => x.text.endsWith('\nMedium')) ?? felt[2]);
    await page.locator('.feltbar__title').click();
    // The sheet writes each AI as the felt does: two lines, name over level .
    const tiles = () => page.evaluate(() => [...document.querySelectorAll('.tablesheet__ai')].map((e) => e.innerText.trim()));
    const sheet = await tiles();
    check('the table’s sheet says how each AI plays, as the felt does', felt.every((x) => sheet.includes(x.text)), { sheet, felt });
    await shot(page, 'picker-sheet');
    await page.keyboard.press('Escape');

    // Every AI's name takes a tap: none is under the middle of the table, which the side names run into.
    const covered = await page.evaluate(() =>
      [...document.querySelectorAll('.kit-name__text--pick')].flatMap((e) => {
        // Across the whole name, not just its middle: a long one reaches further into the table.
        const r = e.getBoundingClientRect();
        return [0.15, 0.5, 0.85].flatMap((f) => {
          const hit = document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2);
          return e.contains(hit) ? [] : [{ name: e.innerText, at: f, hit: hit?.className || hit?.tagName }];
        });
      }),
    );
    check('every AI’s name can be tapped, the side seats’ included', felt.length === 3 && covered.length === 0, covered);

    // Mid-game, a tap on an AI's name moves it on, for the whole table, and the strip says who did.
    const before = named(medium);
    await page.locator('.kit-name__text--pick', { hasText: medium }).click();
    felt = await labels();
    check('a tap mid-game moves an AI on: Medium to Hard', named(medium)?.text === `${medium}\nHard`, felt);
    check('for a moment the dots show where it is', !!named(medium)?.dots, felt);
    check('and its name keeps its width, so nothing on the felt moves', named(medium)?.width === before?.width, { before, after: named(medium) });
    check('the strip says who changed it', await until(page, async () => (await page.locator('.strip').innerText()).includes(`You set ${medium} to Hard`), { tries: 20 }), await page.locator('.strip').innerText());
    await shot(page, 'picker-midgame');
    await page.locator('.feltbar__title').click();
    const changed = await tiles();
    check('and the table’s sheet has it too', changed.includes(`${medium}\nHard`), changed);
    await page.keyboard.press('Escape');

    // A reload resumes the game, under the same names at the same levels.
    await wait(page, 1500);
    await page.reload();
    await page.waitForSelector('.table');
    await page.locator('.feltbar__title').click();
    check('a reload keeps each AI’s name and level', JSON.stringify(await tiles()) === JSON.stringify(changed), await tiles());
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('whimsy-whist:cast:v1') ?? 'null'));
    // Five AIs, as many as Oh Sh*t can seat beside you: the three at this Hearts table at theirs, the others at Medium.
    check('and this browser keeps its cast’s levels', Array.isArray(saved) && saved.map((m) => m.level).join() === 'easy,hard,hard,medium,medium', saved);
    await page.keyboard.press('Escape');

    // The next game draws new names, at the levels the seats were left at. (Two more games: a single one could draw the same three by chance.)
    const tables = [names.join()];
    for (let g = 0; g < 2; g++) {
      await page.locator('.feltbar__title').click();
      await wait(page, 400);
      await page.getByRole('button', { name: 'End the game' }).click();
      await wait(page, 400);
      await page.locator('.tablesheet__end').click();
      await page.waitForSelector('.seating__ready');
      s = await seats(page);
      check(`back at seating, every AI is "AI" again, at its level (game ${g + 2})`, s.every((x) => x.lines[0].text === 'AI') && s.map((x) => x.level).sort().join() === 'easy,hard,hard', s);
      await dealt();
      felt = await labels();
      tables.push(felt.map(nameOf).join());
      check(`game ${g + 2} names three different people, at the same levels`, new Set(felt.map(nameOf)).size === 3 && felt.map((x) => x.text.split('\n')[1]).sort().join() === 'Easy,Hard,Hard', felt);
    }
    check('and they are not the same people every game', new Set(tables).size > 1, tables);
    await shot(page, 'picker-nextgame');
    check('no page errors', errors.length === 0, errors.slice(0, 3));
    await ctx.close();

    // A browser that kept a Random or a Chart from before comes back to Medium (docs/design.md); what it kept is read, not rewritten.
    const old = await browser.newContext(VIEWS.phone);
    const oldPage = await old.newPage();
    await oldPage.addInitScript(() => {
      try {
        if (!sessionStorage.getItem('picker-old')) {
          localStorage.clear();
          localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast' }));
          localStorage.setItem('whimsy-whist:cast:v1', JSON.stringify([{ name: 'Gary', level: 'chart' }, { name: 'Lori', level: 'random' }, { name: 'Joey', level: 'hard' }]));
          sessionStorage.setItem('picker-old', '1');
        }
      } catch {
        /* private mode */
      }
    });
    await oldPage.goto(`${BASE}/hearts`);
    await oldPage.waitForSelector('.seating__ready');
    const kept = await seats(oldPage);
    check('a stored Chart or Random seats at Medium', kept.length === 3 && kept.map((x) => x.level).join() === 'medium,medium,hard' && kept.map((x) => x.lines[1].text).join() === 'Medium,Medium,Hard', kept);
    check('and the picker goes on from there: one tap to Hard', (await oldPage.locator('.seat-s--pick').first().click(), (await seats(oldPage))[0].level === 'hard'));
    await old.close();
  },
};
