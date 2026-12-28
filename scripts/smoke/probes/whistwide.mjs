// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * German Whist's table on a screen wider than tall (the owner, 2026-10-25): the won build tricks centred on the
 * table, the pack about a third of the way across rather than at the edge, and trump's chip just right of the pack,
 * never on the card on offer. On a phone, the won tricks lie in two rows at most (rows of seven, the card-size
 * board's C). Drawn on German Whist's reference deal at its most crowded (step 25).
 */
import { BASE, VIEWS } from '../lib.mjs';

const measure = () => {
  const r = (e) => e.getBoundingClientRect();
  const table = r(document.querySelector('.gwtable'));
  const places = [...document.querySelectorAll('.kit__place')].map((p) => {
    const groups = [...p.querySelectorAll('.kit-pins__group')].map(r);
    if (!groups.length) return null;
    const left = Math.min(...groups.map((g) => g.left));
    const right = Math.max(...groups.map((g) => g.right));
    // Rows by the gaps between them: each group is jittered a pixel or two.
    const tops = groups.map((g) => g.top).sort((a, b) => a - b);
    const rows = 1 + tops.slice(1).filter((t, k) => t - tops[k] > 8).length;
    return { centre: (left + right) / 2, rows };
  });
  const pack = document.querySelector('.kit__stock .kit-pack');
  const offer = document.querySelector('.gwstock__offer');
  const chip = document.querySelector('.kit-trumpspot .trumpchip');
  const hit = (a, b) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
  return {
    tableCentre: (table.left + table.right) / 2,
    width: table.width,
    left: table.left,
    places,
    pack: pack ? (r(pack).left + r(pack).right) / 2 : null,
    packRight: pack ? r(pack).right : null,
    chipLeft: chip ? r(chip).left : null,
    chipOnOffer: chip && offer ? hit(r(chip), r(offer)) : null,
  };
};

export default {
  name: 'whistwide',
  async run({ browser, check }) {
    for (const [label, view] of [
      ['laptop', VIEWS.laptop],
      ['wide laptop', { viewport: { width: 1440, height: 900 } }],
    ]) {
      const ctx = await browser.newContext(view);
      const page = await ctx.newPage();
      await page.goto(`${BASE}/german-whist?stage=replay#25`);
      await page.waitForSelector('.gwtable');
      await page.waitForTimeout(900);
      const m = await page.evaluate(measure);
      for (const [i, p] of m.places.entries()) {
        if (p) check(`${label}: the won tricks of place ${i} are centred on the table`, Math.abs(p.centre - m.tableCentre) < m.width * 0.05, m);
      }
      const at = (m.pack - m.left) / m.width;
      check(`${label}: the pack lies a quarter to a third of the way across`, at > 0.2 && at < 0.36, { at, m });
      check(
        `${label}: trump's chip is right of the pack, off the card on offer`,
        m.chipLeft !== null && m.chipLeft >= m.packRight - 2 && m.chipOnOffer === false,
        m,
      );
      await ctx.close();
    }
    const ctx = await browser.newContext(VIEWS.phone);
    const page = await ctx.newPage();
    for (const step of [25, 26]) {
      await page.goto(`${BASE}/german-whist?stage=replay#${step}`);
      await page.waitForSelector('.gwtable');
      await page.waitForTimeout(900);
      const m = await page.evaluate(measure);
      if (step === 25) {
        check("phone: trump's chip is right of the pack, off the card on offer (queue 19)", m.chipLeft !== null && m.chipLeft >= m.packRight - 2 && m.chipOnOffer === false, m);
      }
      check(
        `phone, step ${step}: the won tricks lie in two rows at most`,
        m.places.every((p) => !p || p.rows <= 2),
        m,
      );
    }
    await ctx.close();
  },
};
