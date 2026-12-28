// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState } from 'react';

/** The query shell.css puts the strip beside the felt with: a screen wider than it is tall, and wide enough. */
export const WIDE = '(min-width: 900px) and (min-aspect-ratio: 5/4)';

/** Whether the strip is beside the felt (a laptop), not under it (a phone). */
export function useWide(): boolean {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(WIDE).matches);
  useEffect(() => {
    const q = window.matchMedia(WIDE);
    const on = () => setWide(q.matches);
    on();
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return wide;
}
