// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Motion for the lab's moving things (the Factory's shards and games, the
 * owner's "serene, hypnotic second screen"): FLIP. After each render, every
 * element under `root` matching `selector` with a `data-flip` key is measured
 * where layout put it; one that was elsewhere last time (another zone, or
 * pushed along a strip) is moved back there at once and then eased to its new
 * place. Measured by offsets, which a transform does not touch, so a render
 * in mid-flight never mistakes the flight for a move. The root must be the
 * offset parent (position: relative) of everything it moves. None of it under
 * prefers-reduced-motion.
 */
import { useLayoutEffect, useRef, type RefObject } from 'react';

function offsetIn(el: HTMLElement, root: HTMLElement): { x: number; y: number } {
  let x = 0, y = 0;
  for (let n: HTMLElement | null = el; n && n !== root; n = n.offsetParent as HTMLElement | null) {
    x += n.offsetLeft;
    y += n.offsetTop;
  }
  return { x, y };
}

export function useFlip(root: RefObject<HTMLElement | null>, selector: string, ms = 1100): void {
  const last = useRef(new Map<string, { x: number; y: number }>());
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const next = new Map<string, { x: number; y: number }>();
    for (const n of el.querySelectorAll<HTMLElement>(selector)) {
      const key = n.dataset.flip;
      if (!key) continue;
      const at = offsetIn(n, el);
      next.set(key, at);
      const was = last.current.get(key);
      if (still || !was || (Math.abs(was.x - at.x) < 0.5 && Math.abs(was.y - at.y) < 0.5)) continue;
      n.style.transition = 'none';
      n.style.transform = `translate(${was.x - at.x}px, ${was.y - at.y}px)`;
      void n.offsetWidth; // the inverted place, painted
      n.style.transition = `transform ${ms}ms cubic-bezier(0.25, 0.1, 0.25, 1)`;
      n.style.transform = '';
    }
    last.current = next;
  });
}
