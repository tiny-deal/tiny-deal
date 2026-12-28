// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The game-over sheet is whole on every screen (gameover.css), at the table that leaves it least room: Oh Sh*t's, where
 * it stands under the others' columns, with four, five and six rows. It was laid out by the screen's height, not by that
 * room, so six names ran off the bottom of a short laptop window and of a phone just too tall to count as short. Each
 * size is tried on felt and on wood (its headline is handwritten), and with a winner whose name takes two lines.
 */
import { BASE, quickContext, roomsServer, shot, until } from '../lib.mjs';

const PORT = Number(process.env.SMOKE_GAMEOVER_PORT ?? 8796);
const SIZES = [
  [320, 568],
  [360, 640],
  [375, 667],
  [390, 701],
  [393, 727],
  [390, 750],
  [390, 844],
  [430, 932],
  [1366, 600],
  [1280, 632],
  [1366, 768],
  [1440, 900],
  [1920, 1080],
];

/** How much of the sheet doesn't show: what it would scroll, or what the stage's edge cuts off. */
const cut = (page) =>
  page.evaluate(() => {
    const paper = document.querySelector('.gameover__paper');
    if (!paper) return { gone: true };
    const r = paper.getBoundingClientRect();
    const stage = document.querySelector('.stage').getBoundingClientRect();
    return { scrolls: paper.scrollHeight - paper.clientHeight, above: Math.round(stage.top - r.top), below: Math.round(r.bottom - stage.bottom) };
  });

async function atSeats(browser, check, api, game, seats) {
  const ctx = await quickContext(browser, 'laptop', { api });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/${game}?rules=seats:${seats}`);
  await page.locator('.invitecard__card').click();
  await page.waitForURL(/\?table/, { timeout: 15_000 });
  await page.waitForSelector('.seating__table');
  const code = await page.evaluate(() => sessionStorage.getItem('whimsy-whist:room'));
  await page.locator('.seating__ready').click();
  await page.waitForSelector('.table', { timeout: 20_000 });
  // The game's end, as a browser reports it (pastFirstHand.mjs does the same): only the sheet is looked at.
  const token = await page.evaluate((c) => JSON.parse(localStorage.getItem(`whimsy-whist.room.${c}`)).token, code);
  await fetch(`${api}/rooms/${code}/table`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, type: 'over', game: 0, winners: [0], lastDealer: 0 }) });
  const up = await until(page, async () => (await page.locator('.gameover__row').count()) === seats);
  if (!check(`${game}, ${seats} seats: the sheet comes up with everyone on it`, up)) return ctx.close();
  // Held as it is: the table moves on by itself in fifteen seconds, sooner than every size can be tried.
  await page.evaluate(() => {
    const sheet = document.querySelector('.gameover');
    const held = sheet.cloneNode(true);
    sheet.style.display = 'none';
    held.style.animation = 'none';
    sheet.after(held);
    sheet.classList.remove('gameover');
    sheet.querySelectorAll('[class]').forEach((e) => e.removeAttribute('class'));
  });
  const wrong = [];
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    for (const texture of ['', 'wood'])
      for (const headline of ['You win!', 'Maximiliana Wolfenbarger wins!']) {
        await page.evaluate(
          ([texture, headline]) => {
            if (texture) document.documentElement.dataset.texture = texture;
            else delete document.documentElement.dataset.texture;
            document.querySelector('.gameover__headline').textContent = headline;
          },
          [texture, headline],
        );
        // The cards are fitted to the new size a frame or two later.
        await page.waitForTimeout(80);
        const c = await cut(page);
        if (c.gone || c.scrolls > 0 || c.above > 0 || c.below > 0) wrong.push({ at: `${width}x${height}`, texture, headline, ...c });
        if (!texture && headline === 'You win!' && seats === 6 && (height === 600 || height === 727)) await shot(page, `gameover-${game}-six-${width}x${height}`);
      }
  }
  check(`${game}, ${seats} seats: the whole sheet shows, on every screen`, wrong.length === 0, wrong);
  await ctx.close();
}

export default {
  name: 'gameover',
  async run({ browser, check }) {
    const server = await roomsServer(PORT);
    try {
      check('the local rooms API starts', server.up);
      await Promise.all([['oh-sht', 4], ['oh-sht', 5], ['oh-sht', 6], ['knockout-whist', 6]].map(([game, n]) => atSeats(browser, check, server.api, game, n)));
    } finally {
      server.stop();
    }
  },
};
