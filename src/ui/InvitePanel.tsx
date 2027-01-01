// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Inviting friends (ADR 0023), in one place wherever it is offered: the game's screen and the table's sheet. Streamer-safe
 * by construction (the owner, 2026-10-17, 2026-12-31): the way in is a choice, *Copy link*, which puts the link on the
 * clipboard and shows nothing, or *Show QR code*, a second and separate tap. Neither the code nor the link is ever drawn
 * because something else happened, a refused clipboard included.
 *
 * At a table only you can reach, either one opens a real table first and goes there (docs/plans/02-unify.md), where this
 * same panel comes up again, saying what was done.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { encode } from 'uqr';
import { copyByHand } from './CopyLink';
import { DEMO } from './demo/mode';
import type { InviteActions } from './rooms';

/** What was asked for at your own table, for the real one it opened to say: *copied*, or the QR code. */
const ASKED_KEY = 'whimsy-whist:show-invite';
export type Asked = 'copied' | 'qr';
const leaveAsked = (asked: Asked) => {
  try {
    sessionStorage.setItem(ASKED_KEY, asked);
  } catch {
    // No storage: the new table opens with the panel shut, a tap away.
  }
};
export function takeAsked(): Asked | null {
  try {
    const asked = sessionStorage.getItem(ASKED_KEY);
    sessionStorage.removeItem(ASKED_KEY);
    return asked === 'copied' || asked === 'qr' ? asked : null;
  } catch {
    return null;
  }
}

/** The QR code as one path of dark squares, crisp at any size. */
function QrCode({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const qr = encode(text, { ecc: 'M', border: 2 });
    let d = '';
    qr.data.forEach((row, y) => row.forEach((dark, x) => dark && (d += `M${x} ${y}h1v1h-1z`)));
    return { size: qr.size, path: d };
  }, [text]);
  return (
    <svg className="invite__qr" viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" role="img" aria-label="The invite link as a QR code">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#111" />
    </svg>
  );
}

/**
 * Put a link on the clipboard, one still being made included: the browser is promised it inside the tap, since some
 * (Safari, Firefox) refuse a copy asked for a moment later. False when it is refused.
 */
async function copyLink(link: string | Promise<string>): Promise<boolean> {
  // A demo's table is in its own tab: its link is no use to anyone, and your clipboard is yours.
  if (DEMO) return Promise.resolve(link).then(() => true, () => false);
  try {
    if (typeof link !== 'string' && typeof ClipboardItem !== 'undefined') {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': link.then((t) => new Blob([t], { type: 'text/plain' })) })]);
        return true;
      } catch {
        // Not this way round, then: once it is here, below.
      }
    }
    await navigator.clipboard.writeText(await link);
    return true;
  } catch {
    return false;
  }
}

const SAID_MS = 1100;
type Did = 'nothing' | 'opening' | 'copied' | 'again' | 'refused' | 'failed';
const SAYS: Record<Did, string> = {
  nothing: 'It goes to your clipboard and never on the screen. Anyone with it can sit down.',
  opening: 'Opening a table…',
  copied: 'Link copied. Paste it to a friend.',
  again: 'Your browser held the copy back. Tap Copy link once more.',
  refused: 'Your browser won’t copy for us. You can show the link and copy it yourself.',
  failed: 'The table could not be opened. Try again?',
};

export function InvitePanel({ real, invite, asked = null, noQr }: { /** A table others can already reach. */ real: boolean; invite: InviteActions; asked?: Asked | null; /** Mid-hand at your own table: it moves to a real one as it is copied, with nowhere to draw a code. */ noQr?: boolean }) {
  const [did, setDid] = useState<Did>(asked === 'copied' ? 'copied' : 'nothing');
  const [qr, setQr] = useState<string | null>(null);
  // Held from a first try, so the second copies inside its own tap, and never opens a second table.
  const link = useRef<string | null>(null);
  const actions = useRef(invite);
  actions.current = invite;
  useEffect(() => {
    if (asked === 'qr') void actions.current.getUrl().then(setQr);
  }, [asked]);

  const copy = async () => {
    const held = link.current;
    const making = held ?? invite.getUrl();
    if (!real) setDid('opening');
    const copied = await copyLink(making);
    try {
      const url = await making;
      link.current = url;
      if (!copied) return setDid(held === null ? 'again' : 'refused');
      setDid('copied');
      if (real) return;
      leaveAsked('copied');
      // The table's screen says it again; a hand in progress has nowhere to, so it is said here long enough to read.
      invite.afterShare(url, noQr ? SAID_MS : 0);
    } catch {
      setDid('failed');
    }
  };
  const show = async () => {
    if (qr) return setQr(null);
    try {
      if (!real) setDid('opening');
      const url = link.current ?? (await invite.getUrl());
      if (real) return setQr(url);
      leaveAsked('qr');
      invite.afterShare(url);
    } catch {
      setDid('failed');
    }
  };
  return (
    <div className="invite">
      <button type="button" className="btn btn--primary btn--play invite__copy" onClick={() => void copy()} disabled={did === 'opening'}>
        {did === 'copied' ? '✓ Link copied' : 'Copy link'}
      </button>
      <p className="invite__says" role="status">
        {SAYS[did]}
      </p>
      {did === 'refused' && (
        <button type="button" className="btn btn--quiet invite__byhand" onClick={() => {
            const url = link.current;
            // The link is out: the table is where you are going, as when it copies.
            if (url) void copyByHand(url).then(() => real || invite.afterShare(url));
          }}>
          Show the link
        </button>
      )}
      {!noQr && (
        <button type="button" className="btn btn--quiet invite__show" aria-pressed={qr !== null} onClick={() => void show()} disabled={did === 'opening'}>
          {qr ? 'Hide QR code' : 'Show QR code'}
        </button>
      )}
      {qr && (
        <figure className="invite__card">
          <QrCode text={qr} />
          <figcaption>Scan to sit down</figcaption>
        </figure>
      )}
    </div>
  );
}
