// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';

/** The commit being built, or 'dev'. A release builds an older commit than the one its workflow runs on: APP_SHA. */
const version = (process.env.APP_SHA || process.env.GITHUB_SHA || 'dev').slice(0, 7);
/** Which site this build is for: the pre-release site, the released one (prod), or a local build (dev). */
const channel = process.env.VITE_CHANNEL ?? 'dev';
/** A branch preview's name (branch-preview.yml), shown on every page of it; empty for every other build. */
const branch = process.env.VITE_BRANCH ?? '';
/** Where the site lives, for link previews, which need whole addresses (the workflows set it). No trailing slash. */
const siteUrl = (process.env.SITE_URL ?? '').replace(/\/+$/, '');
/**
 * Where this build's source is, once it is public (docs/public-copy.md). Set, it is said in the page, at the top of
 * every script, in About and in LICENSE.txt; empty, the build says nothing, since a licence with no source is no offer.
 */
const sourceUrl = process.env.VITE_SOURCE_URL ?? '';
if (sourceUrl && !/^https:\/\/[\w./~-]+$/.test(sourceUrl)) throw new Error(`VITE_SOURCE_URL is not a plain https address: ${sourceUrl}`);
/** What it is, whose, under what terms and where the source is: first in the page and in every script, for whoever opens the file. */
const about = `tiny-deal: small trick-taking card games, played at https://tiny-deal.net
The project: https://github.com/tiny-deal

Free software under the GNU Affero General Public License, version 3 or
later (SPDX: AGPL-3.0-or-later). Use it, change it and share it; if you
share a version, or run one for others, give them that version's source
under the same licence.

Source of this version: ${sourceUrl}
Licence in full: /LICENSE.txt
Other people's work in it: /third-party/licences.txt`;
/** `/*!` and `@license` keep it through the minifier. */
const banner = sourceUrl ? `/*!\n * @license\n${about.replace(/^/gm, ' * ').replace(/ +$/gm, '')}\n */` : '';

/** The packages whose code or fonts are in the site; each asks that its licence travel with it. */
const PACKAGES = ['react', 'react-dom', 'scheduler', 'uqr', '@fontsource-variable/instrument-sans', '@fontsource/patrick-hand'];
const licences = () =>
  PACKAGES.map((name) => `${name}\n${'='.repeat(name.length)}\n\n${readFileSync(new URL(`node_modules/${name}/LICENSE`, import.meta.url), 'utf8').trim()}\n`).join('\n\n');

/**
 * What a shared link shows: the name, the tagline and a picture of a table (docs/design.md, Brand: "Pull up a
 * chair", the owner's, 2026-10-18). A search result shows the plain description instead.
 */
const PREVIEW = {
  title: 'tiny-deal',
  tagline: 'Pull up a chair.',
  description: 'Card games against friendly AIs: Hearts, Euchre, German Whist, Knockout Whist, Ninety-Nine, Oh Sh*t and Spades. Play solo or at a table with friends. Free, nothing to sign up for.',
  image: 'og.png',
};
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/**
 * The files beside index.html that depend on the build, not the source. `version.json`, uncached, so an open tab
 * can ask whether a newer build has shipped (src/ui/useUpdate.ts) and offer to refresh. `robots.txt`, and in the
 * page a robots tag: only the released site is for search engines, never the pre-release one.
 */
function siteFiles(): Plugin {
  const hidden = channel !== 'prod';
  return {
    name: 'site-files',
    apply: 'build',
    transformIndexHtml(html) {
      const image = siteUrl ? `${siteUrl}/${PREVIEW.image}` : `/${PREVIEW.image}`;
      const tags = [
        `<meta name="description" content="${esc(PREVIEW.description)}" />`,
        `<meta property="og:type" content="website" />`,
        `<meta property="og:title" content="${esc(PREVIEW.title)}" />`,
        `<meta property="og:description" content="${esc(PREVIEW.tagline)}" />`,
        `<meta property="og:image" content="${esc(image)}" />`,
        `<meta property="og:image:width" content="1200" />`,
        `<meta property="og:image:height" content="630" />`,
        ...(siteUrl ? [`<meta property="og:url" content="${esc(siteUrl)}/" />`] : []),
        `<meta name="twitter:card" content="summary_large_image" />`,
        ...(hidden ? ['<meta name="robots" content="noindex, nofollow" />'] : []),
      ];
      const page = html.replace('</head>', `    ${tags.join('\n    ')}\n  </head>`);
      if (!sourceUrl) return page;
      // In words too, for whoever reads the page as text, a coding agent say: some readers drop comments on the way.
      const notice = `<noscript><p>tiny-deal is free software under the GNU Affero General Public License, version 3 or later (AGPL-3.0-or-later). The project: <a href="https://github.com/tiny-deal">https://github.com/tiny-deal</a>. Its source code: <a href="${sourceUrl}">${sourceUrl}</a>. If you share a version of it, share that version's source too. <a href="/LICENSE.txt">The licence</a>.</p></noscript>`;
      return page.replace('<div id="root"></div>', `<div id="root"></div>\n    ${notice}`).replace(/^<!doctype html>/i, `$&\n<!--\n${about}\n-->`);
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'third-party/licences.txt', source: licences() });
      if (sourceUrl) this.emitFile({ type: 'asset', fileName: 'LICENSE.txt', source: readFileSync(new URL('LICENSE', import.meta.url), 'utf8') });
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version, channel }) + '\n' });
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: hidden ? 'User-agent: *\nDisallow: /\n' : 'User-agent: *\nDisallow: /lab\n' });
    },
  };
}

// GitHub Pages serves the site under /<repo>/, so the asset base must match.
// Locally (and later on a real domain) it is simply "/".
const base = process.env.VITE_BASE ?? '/';

export default defineConfig({
  plugins: [react(), siteFiles()],
  base,
  // Sent with every record (docs/records.md rule 5; see src/version.ts): the
  // commit GitHub Actions is building, or 'dev' anywhere else.
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __APP_CHANNEL__: JSON.stringify(channel),
    __APP_BRANCH__: JSON.stringify(branch),
  },
  // The AIs' workers are bundled apart from the page, so each is told.
  build: { rollupOptions: { output: { banner } } },
  worker: { rollupOptions: { output: { banner } } },
  test: {
    include: ['src/**/*.test.ts'],
  },
});
