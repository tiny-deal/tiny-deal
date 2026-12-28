// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ironic confetti (the owner, 2026-10-03), for a lay-down loner: a small,
 * slightly limp burst over the caller's name. They had it the moment they
 * picked up their cards, and the table knows it. Pure CSS: each piece gets
 * its own drift, spin and colour from its index, so the burst is the same on
 * every screen and needs no random numbers.
 */
import type { CSSProperties } from 'react';

const PIECES = 16;
const COLOURS = ['#e0bd68', '#c94f4f', '#4f7fc9', '#f4f1ea', '#6fb38a'];

export function Confetti() {
  return (
    <span className="laydown-confetti" aria-hidden="true">
      {Array.from({ length: PIECES }, (_, i) => {
        // A golden-angle spread, so neighbours never fly the same way.
        const angle = (i * 137.5) % 360;
        const reach = 28 + ((i * 53) % 34);
        const style = {
          '--dx': `${Math.round(Math.cos((angle * Math.PI) / 180) * reach)}px`,
          '--dy': `${Math.round(-Math.abs(Math.sin((angle * Math.PI) / 180)) * reach) - 10}px`,
          '--spin': `${(i % 2 ? 1 : -1) * (180 + ((i * 71) % 360))}deg`,
          '--delay': `${(i % 5) * 40}ms`,
          background: COLOURS[i % COLOURS.length],
        } as CSSProperties;
        return <i key={i} className="laydown-confetti__piece" style={style} />;
      })}
    </span>
  );
}
