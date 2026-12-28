// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The one-time notice (docs/records.md): what recording means, said once, the moment a records server exists to say
 * it about. A notice, not a consent dialog: nothing waits on it, play is never blocked by it, and its one button,
 * *Okay*, acknowledges rather than agrees. The choices it names live in Settings, always.
 *
 * Mounted once, outside any one game's table, but centered on the table when one is on the page: on a wide screen
 * the window also holds the side panel, and a card centered on the window sat off the felt's middle (the owner,
 * 2026-10-17). With no table, the window.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { NOTICE_LINES, NOTICE_TITLE, NOTICE_WHERE, markNoticeSeen, noticeSeen } from './privacy';
import { roomsUrl } from './rooms';
import { countVisit } from './visits';
import { AT_HOME } from './home';
import { APP_CHANNEL } from '../version';

/** `?notice` shows it again to a browser that has closed it, to look at a change to it; never on the released site. */
const AGAIN = APP_CHANNEL !== 'prod' && new URLSearchParams(location.search).has('notice');

type Box = { left: number; top: number; width: number; height: number };

/**
 * The felt's place in the window, measured when the notice opens and when the window is resized, never per render
 * (CLAUDE.md, rule 10). A table that mounts a moment after the notice is looked for again for a second's frames.
 * `placed` turns true once there is an answer, felt or none, so the card never shows in one place and jumps.
 */
function useFeltBox(active: boolean): { box: Box | null; placed: boolean } {
  const [state, setState] = useState<{ box: Box | null; placed: boolean }>({ box: null, placed: false });
  useLayoutEffect(() => {
    if (!active) return;
    let frame = 0;
    let tries = 0;
    const measure = () => {
      const felt = document.querySelector<HTMLElement>('.felt');
      if (!felt) {
        if (tries++ < 60) frame = requestAnimationFrame(measure);
        else setState({ box: null, placed: true });
        return;
      }
      const r = felt.getBoundingClientRect();
      const left = Math.max(0, r.left);
      const top = Math.max(0, r.top);
      const right = Math.min(window.innerWidth, r.right);
      const bottom = Math.min(window.innerHeight, r.bottom);
      setState({ box: right > left && bottom > top ? { left, top, width: right - left, height: bottom - top } : null, placed: true });
    };
    measure();
    const onResize = () => {
      cancelAnimationFrame(frame);
      tries = 0;
      frame = requestAnimationFrame(measure);
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
    };
  }, [active]);
  return state;
}

export function Disclosure() {
  const [seen, setSeen] = useState(() => noticeSeen() && !AGAIN);
  // Not on the splash: nothing is played there, and it would cover the games. The first table shows it.
  const shown = !seen && !!roomsUrl() && !AT_HOME;
  const { box, placed } = useFeltBox(shown);
  const ref = useRef<HTMLDivElement>(null);
  const ok = () => {
    markNoticeSeen();
    setSeen(true);
    // Not before: nothing is counted until the notice has said so.
    countVisit();
  };
  useEffect(() => {
    if (!shown || !placed) return;
    ref.current?.querySelector<HTMLButtonElement>('.btn--primary')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && ok();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shown, placed]);
  if (!shown) return null;
  const frame: CSSProperties = box ? { left: box.left, top: box.top, width: box.width, height: box.height } : { inset: 0 };
  return (
    <div className="disclosure__backdrop">
      <div className="disclosure__frame" style={frame}>
        <div
          ref={ref}
          className="disclosure__card"
          role="alertdialog"
          aria-labelledby="disclosure-title"
          style={placed ? undefined : { visibility: 'hidden' }}
        >
          <h2 id="disclosure-title" className="disclosure__title">
            {NOTICE_TITLE}
          </h2>
          <ul className="disclosure__list">
            {NOTICE_LINES.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="disclosure__aside">{NOTICE_WHERE}</p>
          <div className="disclosure__row">
            <button type="button" className="btn btn--primary" onClick={ok}>
              Okay
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
