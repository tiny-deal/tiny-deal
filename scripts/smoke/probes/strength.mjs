// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The strength dashboard (docs/lab-dashboard.md, Strength) on made-up numbers: every kind of row, a range that runs
 * off the scale, a game nobody has played, at desktop and phone widths, the page never scrolling sideways.
 */
import { BASE, shot, until } from '../lib.mjs';

const row = (label, where, elo, half = 30, kind = 'level') => ({ kind, label, where, elo, range: elo === null ? null : [elo - half, elo + half], deals: elo === null ? 0 : 1200, on: elo === null ? null : '2026-12-28' });
const player = (group, elo, half, ref) => ({ group, ...(ref ? { ref } : {}), elo, range: [elo - half, elo + half], hands: '20 to 49' });
const numbers = {
  at: '2026-12-28T22:00:00Z',
  live: { commit: 'abc1234', on: '2026-12-25' },
  pre: 'def5678',
  games: [
    {
      game: 'hearts', label: 'Hearts', offered: true,
      levels: [row('Hard', 'pre', 1345), row('Hard', 'live', 1174), row('Medium', 'pre', 1167), row('Medium', 'live', 1000, 0), row('Easy', 'both', 859)],
      outside: [row('some-engine', 'neither', 1290, 60, 'outside')],
      everyone: { elo: 1060, range: [980, 1130] },
      you: { elo: 1110, range: [700, 1500], hands: 12 },
      people: { hands: 338, regular: 0.28, keepers: 17, enough: 11 },
      players: [player('top', 1240, 300, 'a1b2c3d4e5f6'), player('top', 1200, 200, 'b1b2c3d4e5f6'), player('top', 1180, 250), player('middle', 1050, 400), player('middle', 1040, 100), player('middle', 1030, 200), player('bottom', 900, 300), player('bottom', 850, 200), player('bottom', 800, 900)],
    },
    {
      game: 'spades', label: 'Spades', offered: false,
      levels: [row('Hard', 'pre', null), row('Medium', 'pre', 1000, 0), row('Easy', 'pre', 700)],
      outside: [], everyone: null, you: { elo: null, range: null, hands: 2 }, people: { hands: 0, regular: 0, keepers: 0, enough: 0 }, players: [],
    },
  ],
};

async function open(browser, viewport, published = true) {
  const page = await (await browser.newContext({ viewport })).newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.route('**/lab/strength.json', (r) => (published ? r.fulfill({ json: numbers }) : r.fulfill({ contentType: 'text/html', body: '<!doctype html>' })));
  await page.route('**/lab/live/usage.json', (r) => r.fulfill({ json: { at: numbers.at, counted: null, months: [], games: [], strength: { a1b2c3d4e5f6: 7, b1b2c3d4e5f6: 8 }, names: { 8: '#1 User' } } }));
  await page.goto(`${BASE}/strength`);
  return page;
}
const read = (page) =>
  page.evaluate(() => {
    const plots = [...document.querySelectorAll('.srow__plot')].map((p) => p.getBoundingClientRect());
    const dots = [...document.querySelectorAll('.srow .srow__dot')].map((d) => d.getBoundingClientRect());
    // A row at 1000 stands on the 1000 line: the chart and its scale are one.
    const middle = (e) => (e ? e.getBoundingClientRect().left + e.getBoundingClientRect().width / 2 : NaN);
    const anchor = [...document.querySelectorAll('.srow')].find((r) => /Medium/.test(r.innerText) && /1000/.test(r.innerText))?.querySelector('.srow__dot');
    return {
      off: Math.abs(middle(anchor) - middle(document.querySelector('.spanel__anchor'))),
      rows: document.querySelectorAll('.srow').length,
      rings: document.querySelectorAll('.srow .srow__dot--ring').length,
      ranked: [...document.querySelectorAll('.spanel')].every((p) => { const x = [...p.querySelectorAll('.srow__elo')].map((e) => parseInt(e.firstChild.textContent, 10) || 0); return x.every((v, i) => !i || x[i - 1] >= v); }),
      past: document.querySelectorAll('.srow__past').length,
      text: document.querySelector('.dash')?.innerText ?? '',
      sideways: document.documentElement.scrollWidth > innerWidth || [...document.querySelectorAll('.dash, .spanel')].some((e) => e.scrollWidth > e.clientWidth),
      narrowest: Math.min(...plots.map((p) => p.width)),
      astray: dots.filter((d) => !plots.some((p) => d.left >= p.left - 6 && d.right <= p.right + 6 && d.top >= p.top && d.bottom <= p.bottom)).length,
    };
  });

export default {
  name: 'strength',
  async run({ browser, check }) {
    for (const [label, viewport] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 360, height: 780 }]]) {
      const page = await open(browser, viewport);
      try {
        const drawn = await until(page, async () => (await read(page)).rows === 20);
        const s = await read(page);
        check(`${label}: every level, engine and player has its row, and you once you have a number`, drawn, s.rows);
        check(`${label}: a level not live yet is a ring, one not measured has no dot`, s.rings === 4 && /–\s*$/m.test(s.text), s.rings);
        check(`${label}: a player has the number the usage page gives them, and one without it their place; a name goes before both`, /Player 7/.test(s.text) && /Top 1/.test(s.text) && /#1 User/.test(s.text) && !/Player 8/.test(s.text), s.text.slice(0, 300));
        check(`${label}: a range past the scale says so`, s.past >= 1, s.past);
        check(`${label}: every dot is on its own row's scale, wide enough to read`, s.astray === 0 && s.narrowest > 100, { astray: s.astray, narrowest: s.narrowest });
        check(`${label}: a row at 1000 stands on the 1000 line`, s.off < 1.5, s.off);
        check(`${label}: every game is ranked, strongest first, and never scrolls sideways`, s.ranked && !s.sideways, { ranked: s.ranked, sideways: s.sideways });
        check(`${label}: no errors`, page.errors.length === 0, page.errors);
        await shot(page, `strength-${label}`);
      } finally {
        await page.context().close();
      }
    }
    // A tester's browser (src/ui/tester.ts): nothing until the button, then Keep stats, a code, and it stays set.
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await page.goto(`${BASE}/?tester`);
    const kept = () => page.evaluate(() => [localStorage.getItem('whimsy-whist:tester:v1'), localStorage.getItem('whimsy-whist:privacy:v1')].join());
    await page.getByRole('button', { name: 'Yes, set it up' }).waitFor();
    check('the tester’s link changes nothing by itself', (await kept()) === ',', await kept());
    await page.evaluate(() => document.querySelector('.tester .btn--primary').click());
    check('set up, it keeps stats and shows its code', (await until(page, async () => /^[0-9a-f]{4}(-[0-9a-f]{4}){2}$/.test((await page.locator('.tester__code').textContent().catch(() => '')) ?? ''))) && (await kept()) === '1,keep', await kept());
    await shot(page, 'tester');
    await page.context().close();
    const none = await open(browser, { width: 390, height: 844 }, false);
    check('with no numbers published, it says so', await until(none, async () => /No numbers here yet/.test((await read(none)).text)));
    await none.context().close();
  },
};
