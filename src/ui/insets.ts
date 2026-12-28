// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Which of the screen's edges the page really reaches, where the browser's own report can't be trusted (base.css,
 * `--inset-top` and `--inset-bottom`). Set once on <html> as `data-bars`, before the first paint:
 *
 * - `tab`: Chrome on Android, and the browsers built on it. The address bar or the status bar is always above the
 *   page, so a top inset is never the page's to keep clear of. The bottom is: Chrome draws a page under a gesture bar.
 * - `between`: any other Android browser. DuckDuckGo (WebView; its user agent says `wv`) and Firefox report the
 *   system's bars as insets while drawing the page between them, which left a band of empty felt above the table and
 *   an empty strip under the scoreboard (the owner's screenshots, 2026-12-21).
 *
 * Anywhere else (an iPhone, a desktop, an app added to a home screen) the browser's report stands.
 */
export function barsFor(userAgent: string, standalone: boolean): 'tab' | 'between' | null {
  if (standalone || !/Android/i.test(userAgent)) return null;
  return /Chrome\//.test(userAgent) && !/; wv\)/.test(userAgent) ? 'tab' : 'between';
}

export function applyBars(): void {
  try {
    const standalone = !window.matchMedia('(display-mode: browser)').matches;
    const bars = barsFor(navigator.userAgent, standalone);
    if (bars) document.documentElement.dataset.bars = bars;
  } catch {
    // No window (a test): nothing to set.
  }
}
