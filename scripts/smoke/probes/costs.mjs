// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The costs dashboard (docs/lab-dashboard.md, Costs) on made-up numbers, at desktop and phone widths: a bar and a row a
 * month that agree, the page never scrolling sideways, and what it says with no numbers.
 */
import { BASE, shot, until } from '../lib.mjs';

const month = (month, domains, compute, dns, site, lookups) => ({ month, lines: { domains, compute, dns, site, lookups } });
const numbers = {
  at: '2026-12-29T14:00:00Z',
  months: [month('2026-09', 0, 0, 0, 0.004, 0), month('2026-10', 2, 80, 1, 1.5, 0.5), month('2026-11', 4, 0, 1, 0.25, 0), month('2026-12', 4.25, 0, 1, 0.5, 0.25)],
  domains: [{ name: 'tiny-deal.net', paid: 20, from: '2026-10-17', to: '2027-10-17' }, { name: 'tiny-deal.com', paid: 25, from: '2026-10-26', to: '2027-10-26' }],
  unplaced: [{ service: 'AWS Something New', amount: 1.5 }],
};

async function open(browser, viewport, published = true) {
  const page = await (await browser.newContext({ viewport })).newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.route('**/lab/live/costs.json', (r) => (published ? r.fulfill({ json: numbers }) : r.fulfill({ contentType: 'text/html', body: '<!doctype html>' })));
  await page.goto(`${BASE}/costs`);
  return page;
}

export default {
  name: 'costs',
  async run({ browser, check }) {
    for (const [label, viewport] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 360, height: 780 }]]) {
      const page = await open(browser, viewport);
      check(`${label}: a bar for every month`, await until(page, async () => (await page.locator('.cbars__month').count()) === 4));
      const tiles = await page.locator('.ctiles').innerText();
      check(`${label}: this month so far, the last, and all of them, without the compute runs`, /December so far\s+\$6\.00/.test(tiles) && /November\s+\$5\.25/.test(tiles) && /Since September 2026\s+\$16\.25/.test(tiles), tiles);
      const seen = await page.evaluate(() => {
        const bars = [...document.querySelectorAll('.cbars__month')].map((m) => ({ total: m.querySelector('.cbars__total').textContent, high: m.querySelector('.cbars__bar').getBoundingClientRect().height, floor: Math.round(m.querySelector('.cbars__bar').getBoundingClientRect().bottom) }));
        const rows = [...document.querySelectorAll('.ctable tbody tr')].map((r) => r.lastElementChild.textContent).reverse();
        const table = document.querySelector('.ctable');
        return { bars, rows, cut: table.scrollWidth > table.parentElement.clientWidth, sideways: document.documentElement.scrollWidth > innerWidth || document.querySelector('.dash').scrollWidth > document.querySelector('.dash').clientWidth };
      });
      check(`${label}: the bars and the table agree, and the dearest month is the tallest`, seen.bars.every((b, i) => b.total === seen.rows[i]) && seen.bars.every((b, i) => i === 3 || b.high < seen.bars[3].high), seen);
      check(`${label}: every bar stands on one floor`, new Set(seen.bars.map((b) => b.floor)).size === 1, seen.bars);
      check(`${label}: the whole table is in view, and the page never scrolls sideways`, !seen.cut && !seen.sideways, seen);
      check(`${label}: a name says its term, and a charge nobody has placed is named`, /17 Oct 2026 to 17 Oct 2027/.test(await page.locator('.dash').innerText()) && /AWS Something New \$1\.50/.test(await page.locator('.cnote').innerText()));
      await shot(page, `costs-${label}`);
      await page.getByRole('button', { name: 'Compute runs' }).click();
      check(`${label}: a tap counts the compute runs, and the address keeps it`, (await until(page, async () => /\$96\.25/.test(await page.locator('.ctiles').innerText()))) && /compute=yes/.test(page.url()) && /\$80\.00/.test(await page.locator('.ctable').innerText()), page.url());
      check(`${label}: the table still fits with them`, await page.evaluate(() => { const t = document.querySelector('.ctable'); return t.scrollWidth <= t.parentElement.clientWidth; }));
      await page.getByRole('button', { name: 'Compute runs' }).click();
      check(`${label}: and another leaves them out again`, await until(page, async () => /\$16\.25/.test(await page.locator('.ctiles').innerText())));
      check(`${label}: no errors`, page.errors.length === 0, page.errors);
      await page.context().close();
    }
    // A week is as often as the bill is read, whatever is opened or deployed meanwhile.
    const kept = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await kept.clock.install({ time: new Date('2026-12-30T12:00:00Z') });
    let asked = 0;
    await kept.route('**/lab/live/costs.json', (r) => (asked++, r.fulfill({ json: numbers })));
    await kept.goto(`${BASE}/costs`);
    await until(kept, async () => (await kept.locator('.cbars__month').count()) === 4);
    await kept.reload();
    check('opened again within the week, it shows its copy and asks for nothing', (await until(kept, async () => (await kept.locator('.cbars__month').count()) === 4)) && asked === 1, asked);
    await kept.clock.fastForward(7 * 24 * 60 * 60_000);
    check('left open for a week, it asks again', await until(kept, async () => asked === 2), asked);
    await kept.context().close();
    const none = await open(browser, { width: 390, height: 844 }, false);
    check('with no numbers, it says so', await until(none, async () => /No numbers here yet/.test(await none.locator('.dash').innerText())));
    await none.context().close();
  },
};
