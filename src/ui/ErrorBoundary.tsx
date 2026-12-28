// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The last line of defence: if something throws during render that nothing
 * closer to it caught, this is what stands between that and a blank black
 * screen (CLAUDE.md: the table is a fixed canvas; it should never just
 * vanish). It never happens by design — see `recordSoFar` in games.ts for
 * the one bug this project actually hit — but a game is played for real
 * money of attention, so there is a recoverable floor under it regardless of
 * what throws next.
 */
import { Component, type ReactNode } from 'react';
import { homeHref } from './gameList';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    console.error('tiny-deal crashed', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crashed">
        <div className="crashed__card">
          <p className="crashed__title">Something went wrong.</p>
          <p className="crashed__detail">Your last hand is saved. Reloading picks up where you left off.</p>
          <button type="button" className="btn btn--primary" onClick={() => location.reload()}>
            Reload
          </button>
          {/* If the same game throws again on reload, Home is the way out: Play now there starts afresh (the audit,
              2026-10-27; CLAUDE.md rule 9's crash that replayed itself). */}
          <a className="btn btn--quiet crashed__home" href={homeHref()}>
            Home
          </a>
        </div>
      </div>
    );
  }
}
