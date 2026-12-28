// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { barsFor } from './insets';

const CHROME = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const DDG = 'Mozilla/5.0 (Linux; Android 14; K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile DuckDuckGo/5 Safari/537.36';
const FIREFOX = 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

describe('which screen edges the page reaches', () => {
  it('Chrome on Android never runs under the status bar, but may under a gesture bar', () => {
    expect(barsFor(CHROME, false)).toBe('tab');
  });
  it('DuckDuckGo and Firefox on Android reach neither bar', () => {
    expect(barsFor(DDG, false)).toBe('between');
    expect(barsFor(FIREFOX, false)).toBe('between');
  });
  it("anywhere else, and an app on a home screen, the browser's report stands", () => {
    expect(barsFor(IPHONE, false)).toBeNull();
    expect(barsFor(CHROME, true)).toBeNull();
  });
});
