// SPDX-License-Identifier: AGPL-3.0-or-later
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/instrument-sans/wdth.css';
// The hand the wood tables write their notes in (styles/notes.css); fetched only when one is on.
import '@fontsource/patrick-hand/latin-400.css';
import { CopyLinkCard } from './ui/CopyLink';
import { Disclosure } from './ui/Disclosure';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { DemoDoor } from './ui/demo/DemoDoor';
import { PreviewTag } from './ui/PreviewTag';
import { Root } from './ui/Root';
import { XrayDoor } from './ui/xray/XrayDoor';
import { applyLook } from './ui/look';
import { applyBars } from './ui/insets';
import { loadPrefs } from './ui/storage';
import { startVisits } from './ui/visits';
import './ui/styles/index.css';

// Your look, before the first paint: the surface's colours reach everything, the sheets and dialogs included.
applyLook(loadPrefs().look);
// Which screen edges the page really reaches (insets.ts), before the first paint too.
applyBars();

// Today's visit, counted without saying whose (visits.ts); not until the privacy notice has been closed.
startVisits();

// No pinch zoom (the owner, 2026-12-20): Safari on iPhone ignores the viewport's user-scalable, so its pinch is refused
// here. Its gesture events exist only there; nothing else is touched.
document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <Root />
      <Disclosure />
      <CopyLinkCard />
      <PreviewTag />
      <XrayDoor />
      <DemoDoor />
    </ErrorBoundary>
  </StrictMode>,
);
