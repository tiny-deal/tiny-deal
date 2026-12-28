// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The gear sheet's last section: which build this is, a refresh once a newer one has shipped (useUpdate.ts), and
 * the small print, each behind its own button so the sheet stays short.
 */
import { useState, type ReactNode } from 'react';
import { APP_BRANCH, APP_CHANNEL, APP_VERSION } from '../version';
import { SuitMark } from './CardView';
import { Feedback, type Attachment } from './Feedback';
import type { GameKey } from './gameList';
import { PrivacyPage } from './PrivacyPage';
import { refreshToUpdate, useUpdate } from './useUpdate';

const CHANNEL: Record<typeof APP_CHANNEL, string> = {
  pre: 'Pre-release: changes land here first.',
  prod: '',
  dev: 'A local build.',
};

export function About({ game, attachment }: { game?: GameKey; attachment?: Attachment | null }) {
  const update = useUpdate();
  const [open, setOpen] = useState<string | null>(null);
  const all: Record<string, { label: string; body: ReactNode }> = {
    feedback: { label: 'Send feedback', body: <Feedback game={game} attachment={attachment} /> },
    privacy: { label: 'Privacy', body: <PrivacyPage /> },
    credits: { label: 'Credits', body: <Credits /> },
  };
  const shown = open ? all[open] : undefined;
  return (
    <div className="setting about">
      <span className="setting__label">About</span>
      {update && (
        <span className="about__update" role="status">
          <span>A new version is ready.</span>
          <button type="button" className="btn btn--primary btn--small" onClick={refreshToUpdate}>
            Refresh
          </button>
        </span>
      )}
      <span className="about__row">
        {Object.entries(all).map(([key, page]) => (
          <button key={key} type="button" className={`btn btn--quiet btn--small ${open === key ? 'about__tab--on' : ''}`} aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>
            {page.label}
          </button>
        ))}
      </span>
      {shown && <div className="about__page">{shown.body}</div>}
      <p className="about__wordmark" aria-label="tiny-deal">
        tiny
        <SuitMark suit="D" />
        deal
      </p>
      <p className="hint about__version">
        Version {APP_VERSION}. {APP_BRANCH ? `A preview of the branch ${APP_BRANCH}, not yet on pre-release.` : CHANNEL[APP_CHANNEL]}
      </p>
      <p className="hint about__version">
        <a href="https://github.com/tiny-deal" target="_blank" rel="noreferrer">
          github.com/tiny-deal
        </a>
      </p>
    </div>
  );
}

/** Where this build's source is (vite.config.ts, docs/public-copy.md); empty until there is a public copy. */
const SOURCE_URL = (import.meta.env.VITE_SOURCE_URL as string | undefined) ?? '';

/** What the app is built from that it did not make itself, and what it is itself. */
function Credits() {
  return (
    <ul className="about__list">
      {/* Said by every build but tiny-deal.net's own, so a fork has the credit its licence asks for (COPYING.md, public copy). */}
      {APP_CHANNEL === 'dev' && (
        <li>
          Based on{' '}
          <a href="https://tiny-deal.net" target="_blank" rel="noreferrer">
            tiny-deal.net
          </a>
          .
        </li>
      )}
      {SOURCE_URL && (
        <li>
          <b>tiny-deal</b> is free software: take it, change it and share it under the{' '}
          <a href={`${import.meta.env.BASE_URL}LICENSE.txt`} target="_blank" rel="noreferrer">
            AGPL
          </a>
          .{' '}
          <a href={SOURCE_URL} target="_blank" rel="noreferrer">
            Get the source
          </a>
          .
        </li>
      )}
      <li>
        <b>Instrument Sans</b>, by Instrument, and <b>Patrick Hand</b>, by Patrick Wagesreiter: fonts under the SIL Open Font
        License 1.1.
      </li>
      <li>
        <b>euchre-lab</b>’s network, which plays Euchre in Lab mode, by Meskupie, under the MIT License.{' '}
        <a href={`${import.meta.env.BASE_URL}third-party/euchre-lab-LICENSE.txt`} target="_blank" rel="noreferrer">
          The licence
        </a>
        .
      </li>
      <li>
        <b>React</b>, by Meta and its contributors, under the MIT License.
      </li>
      <li>
        <b>uqr</b>, which draws the invite's QR code, by Anthony Fu, under the MIT License.
      </li>
      <li>
        <a href={`${import.meta.env.BASE_URL}third-party/licences.txt`} target="_blank" rel="noreferrer">
          The fonts’, React’s and uqr’s licences
        </a>{' '}
        in full.
      </li>
      <li>
        The rules as played follow <a href="https://www.pagat.com" target="_blank" rel="noreferrer">pagat.com</a>, John McLeod’s card game rules,
        where house rules don’t say otherwise.
      </li>
      <li>The suit shapes, card backs and felt were drawn for this game.</li>
    </ul>
  );
}
