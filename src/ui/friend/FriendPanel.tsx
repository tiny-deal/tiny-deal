// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The pretend friend's panel: a small tab at the felt's top edge that says what they are up to, and under it, opened
 * by a tap, everything they can be told to do. It is over the table and never part of it (CLAUDE.md, rule 1), and it
 * folds away as it is used, so what you asked for is seen on the table itself.
 */
import { useEffect, useState } from 'react';
import type { GameKey } from '../../rooms/protocol';
import type { Friend } from './friend';
import { friendNow, friendTable } from '.';
import { FRIEND, INVITED, setFriend } from './mode';
import { SCRIPTS } from './script';

const NOW: readonly { group: string; does: readonly (readonly [label: string, step: string])[] }[] = [
  { group: 'Between games', does: [['Ready', 'ready'], ['Not ready', 'unready'], ['Change a rule', 'rule'], ['Change an AI', 'level'], ['Shuffle', 'shuffle'], ['Watch', 'ghost'], ['Sit down', 'sit']] },
  { group: 'In a hand', does: [['Take a seat', 'take'], ['Leave', 'leave'], ['Come back', 'back']] },
  { group: 'Their move', does: [['Hold it', 'hold'], ['Move now', 'go']] },
  { group: 'Ending', does: [['Vote to end', 'stop'], ['Take it back', 'unstop'], ['Next game', 'onward']] },
  { group: 'Their signal', does: [['Drop', 'quiet'], ['Return', 'back']] },
  { group: 'Your signal', does: [['Drop', 'youquiet'], ['Return', 'youback'], ['Slow', 'lag 2.5'], ['Normal', 'lag 0']] },
];

export function FriendPanel({ game }: { game: GameKey }) {
  const [friend, setTheirs] = useState<Friend | null>(null);
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (FRIEND !== INVITED) return void friendTable(game).then((t) => setTheirs(t.friend));
    // Nobody until they are invited, and somebody new for each table.
    const t = window.setInterval(() => setTheirs(friendNow()), 250);
    return () => window.clearInterval(t);
  }, [game]);
  useEffect(() => {
    if (!friend) return;
    const say = () => setStatus(friend.status());
    say();
    const t = window.setInterval(say, 250);
    return () => window.clearInterval(t);
  }, [friend]);
  if (!friend && FRIEND === INVITED)
    return (
      <div className="friend">
        <button type="button" className="friend__tab" onClick={() => setFriend(false)} title="Play without Sam">
          Invite Sam
        </button>
      </div>
    );
  if (!friend) return null;

  const act = (fn: () => void) => () => {
    fn();
    setOpen(false);
  };
  const { name } = friend.seat;
  return (
    <div className="friend">
      <button type="button" className="friend__tab" aria-expanded={open} onClick={() => setOpen(!open)}>
        {status}
      </button>
      {open && (
        <div className="friend__panel" role="group" aria-label={`What ${name} does`}>
          <p className="friend__title">{name}’s script</p>
          <div className="friend__row">
            {Object.entries(SCRIPTS).map(([key, s]) => (
              <button key={key} type="button" className="friend__do" onClick={act(() => friend.run(key))}>
                {s.label}
              </button>
            ))}
          </div>
          <p className="friend__title">Right now</p>
          {NOW.map(({ group, does }) => (
            <div key={group} className="friend__row">
              <span className="friend__group">{group}</span>
              {does.map(([label, step]) => (
                <button key={step} type="button" className="friend__do" onClick={act(() => void friend.tell(step))}>
                  {label}
                </button>
              ))}
            </div>
          ))}
          <button type="button" className="friend__do friend__off" onClick={() => setFriend(false)}>
            Play without {name}
          </button>
        </div>
      )}
    </div>
  );
}
