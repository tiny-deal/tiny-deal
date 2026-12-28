// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What a table's seat names need to know about the AIs at it (docs/plans/
 * 17-the-cast.md): each AI's level as it stands, and how to move it on. The
 * shell knows the room; the tables only know their own seats, numbered from
 * yours. So the shell provides this, and `SeatName` asks it by local seat,
 * rather than every table and controller threading a room through.
 */
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { appLevel, DIFFICULTY_LABEL, type Level } from '../ai/types';
import type { RoomView } from '../rooms/protocol';
import { ruleSaid } from './dealRules';

export interface AiSeat {
  level: Level;
  /** Set it for everyone. Missing when you can't: players only. */
  onPick?(level: Level): void;
  /**
   * Shown in the level's place, and the seat can't be tapped: "Lab" while one
   * of the lab's engines plays it (src/ai/lab.ts), its name once the game is
   * looked back on.
   */
  label?: string;
}

/** The AI at a local seat, or null for a person's seat (yours included). */
export type AiSeats = (localSeat: number) => AiSeat | null;

const none: AiSeats = () => null;

export const AiSeatsContext = createContext<AiSeats>(none);

export function useAiSeat(localSeat: number | undefined): AiSeat | null {
  const seats = useContext(AiSeatsContext);
  return localSeat === undefined ? null : seats(localSeat);
}

/** How long the strip says who changed an AI's level. */
const NEWS_MS = 4500;

/**
 * Who just changed something for the whole table, for the strip: *Miriam set Gary to Hard*, *You set Play to: 100*, *Sam is back*. In
 * anarchy that line is the fun, and it is how nobody quietly flips your partner to Easy. Only news since this screen
 * opened, and only for a few seconds.
 */
export function useTableNews(view: RoomView | null, you: number | null): string | null {
  const nameOf = (by: number) => (by === you ? 'You' : view?.people.find((p) => p.id === by)?.name || 'Someone');
  // A rule someone else changes clears your Ready: if you were, the line asks for it again.
  const wasReady = useRef(false);
  const level = useNews(view !== null, view?.levelNews ?? null, (n) => `${nameOf(n.by)} set ${n.name} to ${DIFFICULTY_LABEL[appLevel(n.level) ?? 'medium']}`);
  const rule = useNews(view !== null, view?.ruleNews ?? null, (n) => {
    const said = view && ruleSaid(view.statusQuo, n.key, n.value);
    return said ? `${nameOf(n.by)} set ${said}${n.by !== you && wasReady.current ? '. Ready again?' : ''}` : null;
  });
  // After the news above has read what it was before this view.
  useEffect(() => {
    wasReady.current = view?.people.find((p) => p.id === you)?.ready ?? false;
  }, [view, you]);
  const back = useBack(view, you);
  const latest = [level, rule, back].filter((n) => n !== null).sort((a, b) => b.at - a.at)[0];
  return latest?.text ?? null;
}

/** Somebody who was lost has come back. */
function useBack(view: RoomView | null, you: number | null): { text: string; at: number } | null {
  const away = useRef<readonly number[]>([]);
  const [shown, setShown] = useState<{ text: string; at: number } | null>(null);
  useEffect(() => {
    if (!view) return;
    const back = view.people.filter((p) => away.current.includes(p.id) && p.role !== 'lapsed' && p.id !== you).map((p) => p.name || 'Someone');
    away.current = view.people.filter((p) => p.role === 'lapsed').map((p) => p.id);
    if (back.length > 0) setShown({ text: `${back.join(' and ')} ${back.length === 1 ? 'is' : 'are'} back`, at: Date.now() });
  }, [view, you]);
  useFade(shown, setShown);
  return shown;
}

function useNews<N extends { n: number }>(loaded: boolean, news: N | null, say: (news: N) => string | null): { text: string; at: number } | null {
  // The count of changes already on the table when this screen first saw it: old news.
  const seen = useRef<number | null>(null);
  const [shown, setShown] = useState<{ text: string; at: number } | null>(null);
  const sayRef = useRef(say);
  sayRef.current = say;
  useEffect(() => {
    if (!loaded) return;
    const n = news?.n ?? 0;
    if (seen.current === null) {
      seen.current = n;
      return;
    }
    if (!news || n === seen.current) return;
    seen.current = n;
    const text = sayRef.current(news);
    setShown(text === null ? null : { text, at: Date.now() });
  }, [loaded, news]);
  useFade(shown, setShown);
  return shown;
}

/** News goes after NEWS_MS. Its own timer, so a re-render in the meantime can't keep it up for ever. */
function useFade(shown: { text: string; at: number } | null, set: (none: null) => void): void {
  useEffect(() => {
    if (!shown) return;
    const t = window.setTimeout(() => set(null), NEWS_MS);
    return () => window.clearTimeout(t);
  }, [shown, set]);
}
