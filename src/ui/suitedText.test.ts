// SPDX-License-Identifier: AGPL-3.0-or-later
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SuitedText } from './CardView';

// A speech bubble saying "♥" must print it as a card does (the owner caught a black heart in Euchre).
describe('SuitedText', () => {
  it('marks every suit symbol with its suit, and leaves the words alone', () => {
    const html = renderToStaticMarkup(createElement(SuitedText, { text: '♥ alone, over ♠' }));
    expect(html).toBe('<span class="suited suited--H">♥</span> alone, over <span class="suited suited--S">♠</span>');
  });
  it('is plain text when there is no suit', () => {
    expect(renderToStaticMarkup(createElement(SuitedText, { text: 'pass' }))).toBe('pass');
  });
});
