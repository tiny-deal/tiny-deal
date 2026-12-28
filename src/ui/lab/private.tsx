// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The private league table (docs/lab-dashboard.md, private views): the same
 * table as /lab, rendered from a private digest that the page carries in
 * itself (window.__LAB_DIGEST__), with a row for each Keep-stats player with
 * enough games. Built into one file by scripts/lab/private-page.mts and
 * published only as a private claude.ai page; never part of the site.
 */
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/instrument-sans/wdth.css';
import '../styles/base.css';
import '../styles/lab.css';
import type { Digest } from './digest';
import { LeagueTable } from './LeagueTable';

declare global {
  interface Window {
    __LAB_DIGEST__?: Digest;
  }
}

const digest = window.__LAB_DIGEST__;
createRoot(document.getElementById('root')!).render(
  <main className="dash">
    <header className="dash__head">
      <h1 className="dash__title">The Lab, privately</h1>
      <span className="dash__fresh">{digest ? <>Digest of {new Date(digest.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })} · players by letter, this pull only</> : 'No digest in this page.'}</span>
    </header>
    {digest && <LeagueTable digest={digest} />}
  </main>,
);
