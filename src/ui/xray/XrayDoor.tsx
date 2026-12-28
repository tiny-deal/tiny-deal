// SPDX-License-Identifier: AGPL-3.0-or-later
import { lazy, Suspense } from 'react';
import { FEATURES } from '../features';
import { useXray } from './mode';

// Its own chunk, fetched only by a pre-release tab that turned it on.
const Xray = lazy(() => import('./Xray'));

export function XrayDoor() {
  const { on } = useXray();
  if (!FEATURES.xray || !on) return null;
  return (
    <Suspense fallback={null}>
      <Xray />
    </Suspense>
  );
}
