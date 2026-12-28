// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The Lab (docs/lab-dashboard.md): behind a door nothing links to, `/lab`.
 * Six tabs, each with one job (the owner, 2026-10-11 and 12):
 *
 * - **League**, the default: the engines, alloys and people, rated.
 * - **Reports**: a run's results written up, crosstabs, charts and all, and game books opening up games.
 * - **Notebook**: the lab notebook, an entry a page.
 * - **Vault**: every game the compute has played, searchable.
 * - **Analysis**: one game, move by move, with what the engines thought.
 * - **Factory**: the compute runs as they run, shard by shard, and the archive.
 *
 * And the Lab opponents switch, which is how a device opts in to playing the
 * lab's engines. Its data is the digest (scripts/lab/digest.mts, on its own
 * channel as /lab/digest.json) and the compute stack's status function.
 * Nothing here writes, records or sends anything.
 */
import { Knobs } from './Knobs';
import { useEffect, useState } from 'react';
import { Segmented } from '../Felt';
import { useShell } from '../GameShell';
import { setParams, useParam } from './address';
import { Analysis } from './Analysis';
import { fetchDigest, nameOf, type Digest } from './digest';
import { NamesContext } from './names';
import { Factory } from './Factory';
import { LeagueTable } from './LeagueTable';
import { Notebook } from './Notebook';
import { Results } from './Results';
import { Vault } from './Vault';

const LAB_SWITCH: { value: 'off' | 'on'; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'on', label: 'On' },
];
const DIGEST_EVERY = 60_000;
const TABS = [
  { key: 'league', label: 'League' },
  { key: 'reports', label: 'Reports' },
  { key: 'notebook', label: 'Notebook' },
  { key: 'vault', label: 'Vault' },
  { key: 'analysis', label: 'Analysis' },
  { key: 'factory', label: 'Factory' },
  { key: 'knobs', label: 'Knobs' },
] as const;
type Tab = (typeof TABS)[number]['key'];

function ago(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 90) return `${s} s ago`;
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

export function Lab() {
  const shell = useShell('Lab');
  const [digest, setDigest] = useState<Digest | null | undefined>(undefined);
  const [now, setNow] = useState(Date.now);
  // Reports was Results until 2026-10-12: its old links still open it.
  const raw = useParam('tab');
  const asked = raw === 'results' ? 'reports' : raw;
  const tab: Tab = TABS.some((t) => t.key === asked) ? (asked as Tab) : 'league';
  useEffect(() => {
    const load = () => void fetchDigest().then(setDigest);
    load();
    const id = setInterval(() => {
      setNow(Date.now());
      if (document.visibilityState === 'visible') load();
    }, DIGEST_EVERY);
    return () => clearInterval(id);
  }, []);
  const prefs = shell.prefs;
  return (
    <main className="dash">
      <header className="dash__head">
        <h1 className="dash__title">The Lab</h1>
        <span className="dash__fresh" role="status">
          {digest === undefined ? 'Fetching the digest…' : digest === null ? 'No digest published yet.' : <>Digest {ago(digest.at, now)} · {digest.commit}</>}
        </span>
        <div className="dash__switch" title="On, German Whist on this device plays one of the lab’s engines instead of its level, a different one game by game, Ninety-Nine plays Hard v3 (nsearch with the value network) in both AI seats, and Euchre plays euchre-lab’s network in every AI seat; the table says Lab until the game is over, then which it was.">
          <span className="dash__switch-label">Lab opponents</span>
          <Segmented label="Lab opponents" options={LAB_SWITCH} value={prefs.labOpponents ? 'on' : 'off'} onChange={(v) => shell.setPrefs({ ...prefs, labOpponents: v === 'on' })} />
        </div>
      </header>
      <nav className="dtabs" role="tablist" aria-label="The Lab">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={`dtabs__tab ${tab === t.key ? 'dtabs__tab--on' : ''}`} onClick={() => setParams({ tab: t.key === 'league' ? null : t.key }, true)}>
            {t.label}
          </button>
        ))}
      </nav>
      {/* The knob sheet needs no digest: it is this device's, and works offline. */}
      {tab === 'knobs' && <Knobs />}
      {digest && tab !== 'knobs' && (
        <NamesContext.Provider value={(id) => nameOf(digest, id)}>
        {tab === 'league' ? (
          <LeagueTable digest={digest} />
        ) : tab === 'reports' ? (
          <Results />
        ) : tab === 'notebook' ? (
          <Notebook />
        ) : tab === 'vault' ? (
          <Vault digest={digest} />
        ) : tab === 'analysis' ? (
          <Analysis digest={digest} />
        ) : (
          <Factory digest={digest} />
        )}
        </NamesContext.Provider>
      )}
    </main>
  );
}
