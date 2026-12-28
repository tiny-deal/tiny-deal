// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Send feedback, in the gear sheet's About (the owner, 2026-10-17: "feedback channel looks great"; docs/records.md,
 * *Feedback is not a record*). Anonymous both ways: the note goes with the details listed under it, shown before it
 * is sent, and nothing else; there is no reply. At a solo table, the game so far can go with it, if ticked.
 *
 * A side feature (CLAUDE.md rule 9): building the attachment can never take the table down. If it throws, the note
 * goes without it.
 */
import { useMemo, useState } from 'react';
import { APP_CHANNEL, APP_VERSION } from '../version';
import { gameLabel, type GameKey } from './gameList';
import { roomsUrl } from './rooms';

const MAX_TEXT = 2000;
const CHANNEL_NAME = { pre: 'pre-release', prod: 'released', dev: 'local' } as const;

/** The game so far, if one can be attached: what the note's sender sees counted, and what is sent. */
export interface Attachment {
  moves: number;
  build(): unknown;
}

/**
 * How the page is laid out, in words and pixels: what the browser gave it (which the screen's size doesn't say), any
 * zoom, the text's size against what was asked for, the edges reported, the card, and where your hand's ends lie.
 */
function layout(): string {
  try {
    const px = (n: number) => String(Math.round(n * 10) / 10);
    const root = getComputedStyle(document.documentElement);
    const parts = [`page ${innerWidth}×${innerHeight}`];
    const v = window.visualViewport;
    if (v) parts.push(`showing ${px(v.width)}×${px(v.height)} from ${px(v.offsetLeft)},${px(v.offsetTop)} at ${px(v.scale * 100)}%`);
    const probe = document.createElement('div');
    probe.style.cssText =
      'position:fixed;visibility:hidden;font-size:100px;line-height:1em;height:1em;' +
      'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
    document.body.append(probe);
    const p = getComputedStyle(probe);
    parts.push(`text ${px(parseFloat(p.fontSize))}%`, `edges ${[p.paddingTop, p.paddingRight, p.paddingBottom, p.paddingLeft].map((e) => px(parseFloat(e))).join(' ')}`);
    probe.remove();
    const cards = [...document.querySelectorAll('[data-anchor="hand"] .card')].map((c) => c.getBoundingClientRect());
    if (cards.length > 0) {
      parts.push(`card ${root.getPropertyValue('--card-w').trim()} ×${root.getPropertyValue('--hs').trim()}`);
      parts.push(`hand of ${cards.length} from ${px(Math.min(...cards.map((c) => c.left)))} to ${px(Math.max(...cards.map((c) => c.right)))}`);
    }
    return parts.join(', ');
  } catch {
    return '';
  }
}

function device() {
  try {
    return { browser: navigator.userAgent, screen: `${screen.width}×${screen.height} @${Math.round(devicePixelRatio * 100) / 100}x`, language: navigator.language, layout: layout() };
  } catch {
    return { browser: '', screen: '', language: '', layout: '' };
  }
}

export function Feedback({ game, attachment }: { game?: GameKey; attachment?: Attachment | null }) {
  const [text, setText] = useState('');
  const [attach, setAttach] = useState(true);
  const [state, setState] = useState<'writing' | 'sending' | 'sent' | 'failed'>('writing');
  const details = useMemo(device, []);
  const base = roomsUrl();

  if (!base) return <p>Feedback needs the game’s server, which this copy of the game doesn’t have.</p>;
  if (state === 'sent')
    return (
      <p role="status">
        Sent. Thank you. <button type="button" className="btn btn--quiet btn--small" onClick={() => (setText(''), setState('writing'))}>Write another</button>
      </p>
    );

  const send = async () => {
    setState('sending');
    let attached: unknown = null;
    if (attach && attachment) {
      try {
        attached = attachment.build();
      } catch (err) {
        console.error('could not attach the game to the feedback; the note goes without it', err);
      }
    }
    try {
      const res = await fetch(`${base.replace(/\/+$/, '')}/feedback`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, game: game ?? null, version: APP_VERSION, channel: APP_CHANNEL, device: details, attached }),
      });
      setState(res.ok ? 'sent' : 'failed');
    } catch {
      setState('failed');
    }
  };

  return (
    <div className="feedback">
      <p>What’s working, what isn’t, what you’d like. It reaches the person who makes the game, without your name. There’s no way to reply.</p>
      <textarea className="feedback__text" value={text} maxLength={MAX_TEXT} rows={4} aria-label="Your feedback" placeholder="Write here" onChange={(e) => setText(e.target.value)} />
      {attachment && attachment.moves > 0 && (
        <label className="feedback__attach">
          <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} /> Include this game so far ({attachment.moves} moves)
        </label>
      )}
      <p className="feedback__details">
        Sent with it: {game ? `${gameLabel(game)}, ` : ''}version {APP_VERSION} ({CHANNEL_NAME[APP_CHANNEL]}), screen {details.screen}, language {details.language},
        {details.layout ? ` layout (${details.layout}),` : ''} and
        what your browser says it is: <span className="feedback__ua">{details.browser}</span>
      </p>
      <span className="feedback__row">
        <button type="button" className="btn btn--primary btn--small" disabled={text.trim().length === 0 || state === 'sending'} onClick={() => void send()}>
          {state === 'sending' ? 'Sending…' : 'Send'}
        </button>
        {state === 'failed' && <span role="status">Couldn’t reach the server. Try again.</span>}
      </span>
    </div>
  );
}
