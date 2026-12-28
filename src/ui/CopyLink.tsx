// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A link to copy by hand, when the clipboard refuses (the owner, 2026-10-26: no browser prompts, ever; they jar
 * against everything around them). Firefox, for one, refuses once a room has taken a moment to open, the tap that asked
 * for it being spent. So the link comes up on a card of our own, whose Copy is a fresh tap and so is allowed; failing
 * that, the link is selected for the reader's own copy. Whatever was waiting on the copy (a new room's address) waits
 * for Done.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

interface Ask {
  text: string;
  done(): void;
}

let current: Ask | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Show `text` to be copied by hand; resolves once the reader is done with it. */
export function copyByHand(text: string): Promise<void> {
  return new Promise((resolve) => {
    current = {
      text,
      done: () => {
        current = null;
        emit();
        resolve();
      },
    };
    emit();
  });
}

export function CopyLinkCard() {
  const ask = useSyncExternalStore(subscribe, () => current);
  const field = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setCopied(false);
    if (!ask) return;
    field.current?.focus();
    field.current?.select();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && ask.done();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ask]);
  if (!ask) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(ask.text);
      setCopied(true);
    } catch {
      field.current?.select();
    }
  };
  return (
    <div className="copylink__backdrop" onClick={ask.done}>
      <div className="confirm copylink" role="dialog" aria-label="Copy this link" onClick={(e) => e.stopPropagation()}>
        <p className="confirm__question">Copy this link</p>
        <input ref={field} className="copylink__field" readOnly value={ask.text} onFocus={(e) => e.currentTarget.select()} aria-label="The link" />
        <div className="confirm__row">
          <button type="button" className="btn btn--primary copylink__copy" onClick={() => void copy()}>
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button type="button" className="btn btn--pass copylink__done" onClick={ask.done}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
