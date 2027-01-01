// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, type ReactNode } from 'react';

/**
 * A bottom sheet over the felt: the game log, or settings. Tap outside, Close, or Esc to dismiss.
 *
 * Docked (the refresh on a laptop; Astra, round 6), it opens in the right-hand column in place of the strip and the
 * log, with no backdrop: it never covers the felt, which stays playable. Close and Esc still dismiss it.
 */
export function Sheet({ open, title, onClose, children, docked, close = 'Close' }: { open: boolean; title: string; /** What the way back is called: *Back to Table*. */ close?: string; onClose(): void; children: ReactNode; docked?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  const sheet = (
    <div className={`sheet ${docked ? 'sheet--rail' : ''}`} role="dialog" aria-modal={docked ? undefined : true} aria-label={title} onClick={docked ? undefined : (e) => e.stopPropagation()}>
      <div className="sheet__head">
        <span className="sheet__title">{title}</span>
        <button type="button" className="btn btn--quiet btn--small" onClick={onClose}>
          {close}
        </button>
      </div>
      <div className="sheet__body">{children}</div>
    </div>
  );
  if (docked) return sheet;
  return (
    <div className="sheet__backdrop" onClick={onClose}>
      {sheet}
    </div>
  );
}
