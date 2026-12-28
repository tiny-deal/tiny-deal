// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A sheet is as tall as its content, up to most of the screen: on a tall monitor the settings sheet must not scroll
 * when it would fit (the feedback tool, 2026-10-18: 3440 x 1440, Firefox).
 */
import { open } from '../lib.mjs';

export default {
  name: 'sheet',
  async run({ browser, check }) {
    const page = await open(browser, { view: { viewport: { width: 3440, height: 1440 } }, game: 'hearts' });
    await page.locator('.feltbar button[aria-label="Player Settings"]').click();
    await page.waitForTimeout(500);
    const [content, shown] = await page.evaluate(() => {
      const b = document.querySelector('.sheet__body');
      return [b.scrollHeight, b.clientHeight];
    });
    check('on a tall screen, the settings sheet shows whole, no scrolling', content <= shown + 1, { content, shown });
    await page.context().close();
  },
};
