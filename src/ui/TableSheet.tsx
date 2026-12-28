// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The table's door (the wordmark and the game, *tiny ♦ deal · Hearts*; docs/design.md → two doors): this table, then
 * the way out. What is being played and where, Invite (and who else is playing, the AIs written as the felt writes
 * them), This game (ending it, with the vote count), and Go to: Home (the owner, 2026-10-25, the getting-around
 * board: N3 A, you leave a real table by going somewhere, asked once; N4 B, the splash is the one place games are
 * chosen).
 */
import { useEffect, useState } from 'react';
import { useCopy } from './Felt';

export interface TableParts {
  /** What is being played: the sheet's title says the game; this is for a screen reader's label. */
  playing: string;
  /** The house rules this game is played by, if they aren't the usual ones: *Wild cards: none*. */
  rules?: readonly string[];
  /** The room's code; null for a table only you are at. */
  code: string | null;
  /** Resolves to the invite link — for a local table, only once tapping it
   *  has promoted it to a real one (docs/plans/02-unify.md). */
  invite(): Promise<string>;
  /** Set once `invite()` has resolved to a *new* room: this tab follows it. */
  afterInvite?(url: string): void;
  /** During a game: how many of those playing want to stop, of how many, and whether you do. */
  stop: { votes: number; of: number; mine: boolean; onToggle(): void } | null;
  /** Home: the five games (the owner, 2026-10-26: its name wherever we offer the way back). */
  goHome(): void;
  /** Going anywhere leaves a real table (the AI takes your seat), so it asks first. Your own table waits for you. */
  leaves: boolean;
  /** Who is at the table without a seat: Ghosts leave almost no mark, so they are listed here. */
  watching?: readonly string[];
  /** Who has gone quiet and lost their chair: they may be back. */
  away?: readonly string[];
  /** During a game: each AI and how it plays, on two lines as the felt has them (*Theresa* over *Hard*). */
  ais?: readonly { top: string; bottom: string }[];
}

export function TableSheet({ table }: { table: TableParts }) {
  const [copied, copy] = useCopy();
  const [asking, setAsking] = useState(false);
  // Ending alone takes a second tap, right here (the owner, 2026-10-26: no separate box). Unanswered, it settles back.
  const [arming, setArming] = useState(false);
  useEffect(() => {
    if (!arming) return;
    const t = window.setTimeout(() => setArming(false), 4000);
    return () => window.clearTimeout(t);
  }, [arming]);
  const [inviting, setInviting] = useState<'idle' | 'busy' | 'failed'>('idle');
  const invite = async () => {
    setInviting('busy');
    try {
      const url = await table.invite();
      await copy(url);
      table.afterInvite?.(url);
      setInviting('idle');
    } catch {
      setInviting('failed');
    }
  };
  const stop = table.stop;
  // Who is here first, then the invite, then where to go, and ending the game last (Astra, round 6: a place, not a form).
  return (
    <div className="tablesheet">
      <div className="tablesheet__head" aria-label={table.playing}>
        {table.code ? <RoomCode code={table.code} /> : <span className="hint">Just you and the AIs</span>}
        {table.rules && table.rules.length > 0 && <span className="hint tablesheet__rules">Table rules · {table.rules.join(' · ')}</span>}
      </div>

      {table.ais && table.ais.length > 0 && (
        <div className="tablesheet__ais">
          <span className="hint">Playing with</span>
          <div className="tablesheet__ai-row">
            {table.ais.map((a, i) => (
              <span key={i} className="tablesheet__ai">
                <span className="tablesheet__ai-name">{a.top}</span>
                <span>{a.bottom}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="setting tablesheet__invite">
        <span className="setting__label">Invite</span>
        <button type="button" className="btn btn--quiet" onClick={() => void invite()} disabled={inviting === 'busy'}>
          {copied ?? (inviting === 'failed' ? 'Could not open a room. Try again?' : inviting === 'busy' ? 'Opening a room…' : 'Copy invite link')}
        </button>
        <p className="hint">Anyone with the link can join this table.</p>
        {table.watching && table.watching.length > 0 && <p className="hint">Watching: {table.watching.join(', ')}</p>}
        {table.away && table.away.length > 0 && <p className="hint">Away: {table.away.join(', ')}</p>}
      </div>

      <div className="setting tablesheet__goto">
        <span className="setting__label">Go to</span>
        {!asking ? (
          <button type="button" className="btn btn--quiet tablesheet__home" onClick={() => (table.leaves ? setAsking(true) : table.goHome())}>
            Home
          </button>
        ) : (
          <span className="settings__confirm" role="group" aria-label="Leave this table?">
            <span className="settings__ask">Leave this table? The AI takes your seat.</span>
            <button type="button" className="btn btn--pass" onClick={table.goHome}>
              Leave
            </button>
            <button type="button" className="btn btn--primary" onClick={() => setAsking(false)}>
              Stay
            </button>
          </span>
        )}
      </div>

      {stop && (
        <div className="setting tablesheet__game">
          <span className="setting__label">This game</span>
          <button
            type="button"
            className={`btn ${arming ? 'btn--pass tablesheet__end--arm' : 'btn--quiet'} tablesheet__end ${stop.mine ? 'tablesheet__end--on' : ''}`}
            aria-pressed={stop.mine}
            onClick={() => {
              // Alone, a vote to stop passes at once: a second tap, rather than
              // the game ending under a single one (docs/plans/02-unify.md).
              if (stop.of === 1 && !stop.mine && !arming) return setArming(true);
              setArming(false);
              stop.onToggle();
            }}
          >
            {stop.mine ? 'Take back your vote to end' : arming ? 'Tap again to end it' : 'End the game'}
          </button>
          <p className="hint">
            {stop.of === 1 ? (arming ? 'Ended, it can’t be picked up again.' : 'It can’t be picked up again.') : `${stop.votes} of ${stop.of} want to end it; more than half ends it.`}
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * The room's code, hidden until tapped (roomCode.ts: streamer-safe). Releasing it is a choice: tap to show it, or
 * copy the invite link.
 */
function RoomCode({ code }: { code: string }) {
  const [shown, setShown] = useState(false);
  return (
    <span className="hint tablesheet__code">
      Room{' '}
      <button type="button" className="tablesheet__reveal" aria-pressed={shown} aria-label={shown ? `Room code ${code}; tap to hide` : 'Show the room code'} onClick={() => setShown(!shown)}>
        {shown ? code : '•••••'}
      </button>
      {!shown && <span> · tap to show</span>}
    </span>
  );
}
