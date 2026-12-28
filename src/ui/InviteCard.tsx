// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The invite, in the middle of the seating (the owner, 2026-10-26: the QR code in place of the old carousel card). A
 * card, face down until tapped, because a code on screen is a room an audience could join (the owner, 2026-10-17:
 * *"audience can't join unless the streamer releases the code or join link on purpose"*). Turned over at a table, its
 * face is the invite link as a QR code, for a friend across the room; Copy link under it is for a chat. At a table only
 * you can reach, turning it over opens a real one first (docs/plans/02-unify.md), which then shows its code at once.
 */
import { useEffect, useMemo, useState } from 'react';
import { encode } from 'uqr';
import { useCopy } from './Felt';
import type { InviteActions } from './rooms';

const SHOW_KEY = 'whimsy-whist:show-invite';

/** The QR code as one path of dark squares, crisp at any size. */
function QrCode({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const qr = encode(text, { ecc: 'M', border: 1 });
    let d = '';
    qr.data.forEach((row, y) => row.forEach((dark, x) => dark && (d += `M${x} ${y}h1v1h-1z`)));
    return { size: qr.size, path: d };
  }, [text]);
  return (
    <svg className="invitecard__qr" viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" role="img" aria-label="The invite link as a QR code">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#111" />
    </svg>
  );
}

export function InviteCard({ code, invite }: { code: string | null; invite: InviteActions }) {
  // Asked for at your own table: the real one it opened shows its code at once.
  const [shown, setShown] = useState(() => {
    try {
      const asked = sessionStorage.getItem(SHOW_KEY) === '1';
      sessionStorage.removeItem(SHOW_KEY);
      return asked && code !== null;
    } catch {
      return false;
    }
  });
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, copy] = useCopy();
  useEffect(() => {
    if (!code || !shown || url) return;
    void invite.getUrl().then(setUrl);
  }, [code, shown, url, invite]);

  const turn = async () => {
    if (code) return setShown((s) => !s);
    // Your own table: open a real one, and go there, its code turned up.
    setBusy(true);
    try {
      const to = await invite.getUrl();
      try {
        sessionStorage.setItem(SHOW_KEY, '1');
      } catch {
        // No storage: it opens face down, a tap away.
      }
      invite.afterShare(to);
    } catch {
      setBusy(false);
    }
  };

  return (
    <div className="invitecard">
      <button
        type="button"
        className={`invitecard__card ${shown ? 'invitecard__card--up' : ''}`}
        aria-pressed={shown}
        aria-label={shown ? 'Hide the invite code' : code ? 'Show the invite code' : 'Invite: open this table to friends'}
        onClick={() => void turn()}
        disabled={busy}
      >
        {shown && url ? (
          <>
            <QrCode text={url} />
            <span className="invitecard__face-note">Scan to sit down</span>
          </>
        ) : (
          <span className="invitecard__back">
            <span className="invitecard__title">{busy ? 'Opening a table…' : 'Invite'}</span>
            <span className="invitecard__hint">{code ? <>tap for<br />QR code</> : 'tap for a code and a link'}</span>
          </span>
        )}
      </button>
      {code && (
        <button type="button" className="btn btn--quiet invitecard__copy invite__copy" onClick={() => void invite.getUrl().then(copy)}>
          {copied ?? 'Copy link'}
        </button>
      )}
    </div>
  );
}
