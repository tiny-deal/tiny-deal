// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The lab's opponents (src/ai/lab.ts; docs/notebook.md, entry 104). With the
 * switch on, German Whist's AI seat reads "Lab" and can't be tapped to a
 * level; a game plays out to the end without an error, and its game-over
 * panel names the engine that played. With it off, the seat is as ever.
 * Ninety-Nine (entry 169–): both AI seats read "Lab", a deal plays through,
 * and the record sent after it says every AI move was hard@3's (Hard v3, its
 * value network fetched once).
 */
import { BASE, open, tapCard, VIEWS, wait, whistMyTurn } from '../lib.mjs';

const shownLevel = (page) =>
  page.evaluate(() => {
    const ai = document.querySelector('.kit-name__text--ai');
    const label = ai?.querySelector('.kit-name__label:not(.kit-name__label--off)');
    return { text: label ? label.textContent : null, tappable: !!ai?.matches('.kit-name__text--pick') };
  });

export default {
  name: 'labmode',
  async run({ browser, check }) {
    // The switch, at /lab: off at first, and On is kept.
    {
      const ctx = await browser.newContext(VIEWS.phone);
      const lab = await ctx.newPage();
      await lab.goto(BASE + '/lab');
      const group = lab.getByRole('radiogroup', { name: 'Lab opponents' });
      await group.waitFor();
      check('the lab has the switch, off at first', (await group.getByRole('radio', { name: 'Off' }).getAttribute('aria-checked')) === 'true');
      await group.getByRole('radio', { name: 'On' }).click();
      await wait(lab, 200);
      const kept = await lab.evaluate(() => JSON.parse(localStorage.getItem('whimsy-whist:prefs:v1') ?? '{}').labOpponents);
      check('turning it on is kept with the prefs', kept === true, kept);
      await ctx.close();
    }
    // Off (the default): the AI seat shows its level and can be moved on.
    {
      const page = await open(browser, { view: 'phone', game: 'whist' });
      await page.waitForSelector('.kit-name__text--ai');
      const seat = await shownLevel(page);
      check('switch off: the AI seat shows its level, and can be tapped', seat.text !== null && !/Lab/.test(seat.text) && seat.tappable, seat);
      await page.context().close();
    }
    // On: "Lab", untappable, a whole game, then the name.
    const page = await open(browser, { view: 'phone', game: 'whist', prefs: { labOpponents: true, speed: 'fast' } });
    await page.waitForSelector('.kit-name__text--ai');
    const seat = await shownLevel(page);
    check('switch on: the AI seat reads Lab', seat.text !== null && /Lab/.test(seat.text), seat);
    check('switch on: it cannot be tapped to a level', !seat.tappable, seat);
    let over = false;
    const deadline = Date.now() + 240_000;
    while (!over && Date.now() < deadline) {
      over = (await page.locator('.gameover').count()) > 0;
      if (over) break;
      const turn = page.getByRole('button', { name: 'Turn them over' });
      if (await turn.count()) await turn.click();
      else if (await whistMyTurn(page)) await tapCard(page.locator('.hand .card--playable').first());
      await wait(page, 120);
    }
    if (check('switch on: a game plays out to the end', over)) {
      const lab = await page.locator('.gameover__lab').innerText().catch(() => '');
      check('the game-over panel names the lab engine', /^Lab opponent: (Hard v4|MO-ISMCTS · Medium|Hard v2|Bare · BlindCount|Hard v7 · network search)$/.test(lab.trim()), lab);
    }
    check('no console errors', page.errors.length === 0, page.errors.slice(0, 3));
    await page.context().close();

    // Ninety-Nine, switch on: both AI seats read Lab; one deal through; its record names hard@2 for every AI move.
    {
      const nn = await open(browser, { view: 'phone', game: 'ninetyNine', prefs: { labOpponents: true, speed: 'fast' } });
      const sent = [];
      const valueFetches = [];
      nn.context().on('request', (r) => /nnet-value-2[^/]*\.bin/.test(r.url()) && valueFetches.push(r.url()));
      await nn.context().route('https://records.test/**', async (r) => {
        if (r.request().method() === 'POST' && /\/records$/.test(r.request().url())) sent.push(JSON.parse(r.request().postData() ?? '{}'));
        await r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      });
      await nn.evaluate(() => {
        globalThis.__whimsyRoomsUrl = 'https://records.test';
      });
      await nn.waitForSelector('.kit-name__text--ai');
      const labels = await nn.evaluate(() => [...document.querySelectorAll('.kit-name__text--ai .kit-name__label:not(.kit-name__label--off)')].map((e) => e.textContent));
      check('Ninety-Nine, switch on: both AI seats read Lab', labels.length === 2 && labels.every((t) => /Lab/.test(t ?? '')), labels);
      const btn = (re) => nn.evaluate((src) => [...document.querySelectorAll('.nnaction .btn')].some((b) => new RegExp(src).test(b.innerText)), re.source);
      let dealt = false;
      const until = Date.now() + 240_000;
      while (!dealt && Date.now() < until) {
        const s = await nn.evaluate(() => ({
          mine: !!document.querySelector('.nnseat--bottom.eseat--active'),
          hand: document.querySelectorAll('.nnhand [data-card]').length,
          picked: document.querySelectorAll('.nnhand .card--selected').length,
          pickable: document.querySelectorAll('.nnhand .card--playable').length,
        }));
        if (await btn(/^Deal$/)) dealt = true;
        else if (s.mine && s.picked === 3 && (await btn(/^(Bid \d|Choose \d)/))) await nn.locator('.nnaction .btn--play').click();
        else if (s.mine && s.hand === 12 && s.pickable > 0 && s.picked < 3) await tapCard(nn.locator('.nnhand .card--playable:not(.card--selected)').first());
        else if (s.mine && (await btn(/^Pass$/))) await nn.locator('.nnaction .btn', { hasText: 'Pass' }).first().click();
        else if (s.mine && s.pickable > 0 && s.hand <= 9) await tapCard(nn.locator('.nnhand .card--playable').first());
        await wait(nn, 120);
      }
      check('Ninety-Nine, switch on: a deal plays through', dealt);
      await wait(nn, 1500);
      const record = sent.at(-1);
      const ai = (record?.actions ?? []).filter((a) => a.seat !== 0 && a.by !== undefined);
      check('its record says every AI move was hard@3’s', ai.length > 20 && ai.every((a) => a.by === 'hard@3'), { sent: sent.length, by: [...new Set(ai.map((a) => a.by))], n: ai.length });
      check('and the record seats the AIs as hard@3', (record?.seats ?? []).filter((x) => x.kind === 'ai').every((x) => x.difficulty === 'hard@3'), record?.seats);
      check('the value network is fetched once', valueFetches.length === 1, valueFetches);
      check('Ninety-Nine: no console errors', nn.errors.length === 0, nn.errors.slice(0, 3));
      await nn.context().close();
    }
  },
};
