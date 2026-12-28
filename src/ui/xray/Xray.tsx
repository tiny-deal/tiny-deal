// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * X-ray's canvas over the page and its small tab, which opens the choices and lists what did not meet. Neither is part of
 * the table: the canvas takes no tap, and nothing on the felt moves for them (CLAUDE.md, rule 1).
 */
import { useEffect, useRef, useState } from 'react';
import { draw, INK } from './draw';
import { LAYERS, setXray, SLOW, useXray, xray, type Layer } from './mode';
import { Watcher, type Seam } from './scan';

const SAYS: Record<Layer, string> = { moves: 'Movement', cards: 'Cards', places: 'Places', boxes: 'Every box' };

export default function Xray() {
  const { layers, slow } = useXray();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [open, setOpen] = useState(false);
  const [tally, setTally] = useState<{ met: number; missed: number; off: Seam[] }>({ met: 0, missed: 0, off: [] });

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const watch = new Watcher();
    let told = -1;
    let frame = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const [w, h, dpr] = [window.innerWidth, window.innerHeight, window.devicePixelRatio || 1];
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr);
        el.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const on = xray().layers;
      try {
        draw(ctx, w, h, watch.look(now, on.boxes), watch, on, now);
      } catch (err) {
        // It looks at the game; it must never be what stops it (CLAUDE.md, rule 9).
        cancelAnimationFrame(frame);
        console.error('tiny-deal: x-ray stopped', err);
        return;
      }
      if (watch.met + watch.missed !== told) {
        told = watch.met + watch.missed;
        setTally({ met: watch.met, missed: watch.missed, off: watch.seams.filter((s) => s.off).slice(-6).reverse() });
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div className="xray">
      <canvas ref={canvas} className="xray__canvas" aria-hidden="true" />
      <div className="xray__dock">
        <button type="button" className="xray__tab" aria-expanded={open} onClick={() => setOpen(!open)}>
          X-ray{tally.missed > 0 && <span className="xray__bad"> {tally.missed} off</span>}
        </button>
        {open && (
          <div className="xray__panel" role="group" aria-label="X-ray">
            {LAYERS.map((l) => (
              <button key={l} type="button" className="xray__do" aria-pressed={layers[l]} onClick={() => setXray({ layers: { ...layers, [l]: !layers[l] } })}>
                <span className="xray__ink" style={{ borderColor: INK[l] }} />
                {SAYS[l]}
              </button>
            ))}
            <div className="xray__row" role="group" aria-label="Speed">
              {SLOW.map((s) => (
                <button key={s} type="button" className="xray__do" aria-pressed={slow === s} onClick={() => setXray({ slow: s })}>
                  {s === 1 ? 'Usual' : `${s}× slower`}
                </button>
              ))}
            </div>
            <p className="xray__line">
              {tally.met} met, {tally.missed} off
            </p>
            {tally.off.map((s) => (
              <p key={`${s.at}${s.name}`} className="xray__line">
                {s.name} <span className="xray__bad">{s.off}</span>
              </p>
            ))}
            <button type="button" className="xray__do" onClick={() => setXray({ on: false })}>
              Turn off
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
