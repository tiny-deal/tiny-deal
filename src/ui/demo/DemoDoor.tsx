// SPDX-License-Identifier: AGPL-3.0-or-later
import { lazy, Suspense } from 'react';
import { DEMO } from './mode';

// Its own chunk, fetched only by a pre-release tab that turned it on.
const DemoPanel = lazy(() => import('./DemoPanel'));

export function DemoDoor() {
  if (!DEMO) return null;
  return (
    <Suspense fallback={null}>
      <DemoPanel />
    </Suspense>
  );
}
