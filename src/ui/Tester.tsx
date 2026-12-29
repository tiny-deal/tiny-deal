// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * `?tester`, once on each browser of someone working on the game (tester.ts): its visits stop being counted, Keep stats
 * goes on, and it shows the code that finds its games in the records. Nothing changes until the button is pressed, so
 * the link does nothing to a stranger who follows it.
 */
import { useEffect, useState } from 'react';
import { copyByHand, CopyLinkCard } from './CopyLink';
import { ensureStatsId, setPrivacy, statsId } from './privacy';
import { deviceCode, isTester, setTester } from './tester';

export function Tester() {
  const [on, setOn] = useState(() => isTester() && statsId() !== null);
  const [code, setCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (on) void deviceCode(ensureStatsId()).then(setCode);
  }, [on]);
  const start = () => {
    setTester(true);
    setPrivacy('keep');
    ensureStatsId();
    setOn(true);
  };
  const stop = () => {
    setTester(false);
    setOn(false);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code!);
    } catch {
      await copyByHand(code!);
    }
    setCopied(true);
  };
  return (
    <main className="tester">
      <h1 className="tester__title">{on ? 'This browser is a tester’s' : 'Is this a tester’s browser?'}</h1>
      {on ? (
        <>
          <p>Its visits are not counted. Its games are kept, linked to this code.</p>
          <p className="tester__code">{code ?? '…'}</p>
          <button type="button" className="btn btn--primary" disabled={!code} onClick={() => void copy()}>
            {copied ? 'Copied' : 'Copy the code'}
          </button>
          <button type="button" className="btn btn--quiet" onClick={stop}>
            Count its visits again
          </button>
        </>
      ) : (
        <>
          <p>For people working on the game. Visits from this browser will stop being counted, and Keep stats will be on, so its games are linked to each other.</p>
          <button type="button" className="btn btn--primary" onClick={start}>
            Yes, set it up
          </button>
        </>
      )}
      <a className="tester__play" href={import.meta.env.BASE_URL}>
        Play
      </a>
      <CopyLinkCard />
    </main>
  );
}
