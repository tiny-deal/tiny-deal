// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A match played out on its game's real table with nobody at it: behind the splash (Splash.tsx), and on the TV page
 * (lab/TvPage.tsx). Every move is in the log from the start, and the game's own controller applies them one at a time,
 * each when the table is still, with the flights of a real game. Put it under a BackdropContext, which keeps the shell
 * quiet: nothing is recorded or saved.
 */
import { Component, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { GameView, LoggedAction, RoomView } from '../rooms/protocol';
import { useGameApp, type BackdropMatch } from './gameRegistry';
import type { RoomController } from './useRoom';
import type { RoomSeatContext } from './useRoomLink';

/** How long the cards take to reach the next table's deck before it deals. */
export const GATHER_MS = 560;

/**
 * One of the tables of a run of matches (`.splash__layer`). Going, its cards fly from wherever they lie straight to the next table's deck, which then
 * deals (the owner, 2026-10-26: simpler than a pile before the Dealer, and plenty good enough).
 */
export function Layer({ leaving, children }: { leaving: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!leaving || !el) return;
    const cards = [...el.querySelectorAll<HTMLElement>('.card')];
    // The next table is set up underneath, its deck where its Dealer will deal from; it may take a frame or two to
    // appear. Failing that, the middle of the table.
    const deck = () => {
      const next = [...(el.parentElement?.querySelectorAll('.splash__layer:not(.splash__layer--leaving)') ?? [])].find((l) => l !== el);
      return next?.querySelector('[data-anchor="pack"], [data-anchor="stock"]')?.getBoundingClientRect() ?? null;
    };
    const middle = () =>
      (el.querySelector('.kit4__middle, .kit3__middle, .kit5__middle, .kit__middle') ?? el.querySelector('.felt'))?.getBoundingClientRect() ?? null;
    let raf = 0;
    let tries = 0;
    const fly = () => {
      const at = deck() ?? (++tries < 8 ? null : middle());
      if (!at || at.width === 0) {
        raf = requestAnimationFrame(fly);
        return;
      }
      const tx = at.left + at.width / 2;
      const ty = at.top + at.height / 2;
      cards.forEach((card, i) => {
        const r = card.getBoundingClientRect();
        if (r.width === 0) return;
        card.style.transition = `transform ${GATHER_MS - 160}ms cubic-bezier(0.4, 0, 0.2, 1) ${Math.min(i * 5, 80)}ms`;
        card.style.transform = `translate(${tx - (r.left + r.width / 2)}px, ${ty - (r.top + r.height / 2)}px)`;
      });
    };
    raf = requestAnimationFrame(fly);
    return () => cancelAnimationFrame(raf);
  }, [leaving]);
  return (
    <div ref={ref} className={`splash__layer ${leaving ? 'splash__layer--leaving' : ''}`}>
      {children}
    </div>
  );
}

/**
 * One match on its table. Nobody at it may move (the room's `me` is no one). `onOver` is called when the game is
 * over, or with `toEnd` when its last move has been seen, which is all there is so far of a game going on. Give it a
 * match that goes on from there, and it plays the rest and says so again.
 */
export function MatchTable({ view, played, match, me, start, toEnd = false, onOver }: { view: RoomView; played: GameView; match: BackdropMatch; /** The seat it is seen from. */ me: number; /** Shown and dealt. */ start: boolean; toEnd?: boolean; onOver(): void }) {
  const whole = useMemo<LoggedAction[]>(() => match.actions.map((action, index) => ({ index, seat: 0, action })), [match]);
  // A controller builds its game from the log it mounts with, without a flight: so the table mounts on an empty log,
  // and the match arrives just after, to be played out move by move.
  const [arrived, setArrived] = useState(false);
  // A match joined partway (`from`) mounts with what is already played, shown at once, and plays on from there.
  const joined = useMemo(() => whole.slice(0, match.from ?? 0), [whole, match]);
  const log = arrived ? whole : joined;
  const overRef = useRef(onOver);
  overRef.current = onOver;
  /** How long the match was when it was last said to be over. */
  const done = useRef(0);
  const net = useMemo<RoomSeatContext>(() => {
    const finish = () => {
      if (done.current >= log.length) return;
      done.current = log.length;
      overRef.current();
    };
    const room: RoomController = {
      room: view,
      log,
      logGame: played.number,
      logReady: true,
      moved: null,
      me: null,
      error: null,
      gone: false,
      move: async (m) => {
        if (m.type === 'over') finish();
      },
      append: async () => false,
    };
    // Waiting under the table going, it is drawn undealt, its deck before its Dealer, for the cards going to fly to;
    // shown, it deals (the owner, 2026-10-26).
    return {
      room,
      game: { ...played, seed: match.seed, dealer: match.dealer, dealt: start },
      me,
      leave: () => {},
      local: true,
      assisted: false,
      ...(toEnd ? { watching: true, ...(arrived ? { onShown: finish } : {}) } : {}),
    };
  }, [view, played, match, me, start, log, arrived, toEnd]);
  // Its table is its own chunk: the match arrives only once the table is here to mount on the empty log.
  const App = useGameApp(played.game);
  const ready = start && App !== null;
  useEffect(() => {
    if (ready) setArrived(true);
  }, [ready]);
  return App ? <App net={net} /> : null;
}

/**
 * A match is scenery, so it must never take the page down with it (CLAUDE.md rule 9): a match that fails is
 * dropped, quietly, and the next one starts.
 */
export class Quietly extends Component<{ onError(): void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: unknown) {
    console.warn('tiny-deal: a match played out failed, so the next one plays', err);
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
