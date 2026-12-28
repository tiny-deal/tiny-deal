// SPDX-License-Identifier: AGPL-3.0-or-later
import { forgetShown, type TeachLevel } from './teach/cue';
import { useId, useRef, useState, type ReactNode } from 'react';
import { About } from './About';
import type { Attachment } from './Feedback';
import { CardBack, CardView } from './CardView';
import { Segmented } from './Felt';
import { BACKS, COLOURS, FACES, INKS, type Look } from './look';
import { SURFACES } from './surfaces';
import { DISCLOSURE, LEVEL_LABELS, LEVEL_LINES, ensureStatsId, forgetStatsId, setPrivacy, usePrivacy, type Privacy } from './privacy';
import { deleteAll, unlinkAll } from './records';
import type { ConfirmMode, Prefs, SpeedPref } from './storage';
import { FRIEND, setFriend } from './friend/mode';
import { DEMO, switchDemo } from './demo/mode';
import { FEATURES } from './features';
import { setXray, useXray } from './xray/mode';
import type { HandSort } from './handSort';
import type { GameKey } from '../rooms/protocol';

const TEACH: { value: TeachLevel; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'teach', label: 'Teach me' },
  { value: 'remind', label: 'Remind me' },
];
const CONFIRM: { value: ConfirmMode; label: string }[] = [
  { value: 'auto', label: 'On touch' },
  { value: 'always', label: 'Always' },
  { value: 'never', label: 'Never' },
];
const SPEED: { value: SpeedPref; label: string }[] = [
  { value: 'slow', label: 'Slow' },
  { value: 'normal', label: 'Normal' },
  { value: 'fast', label: 'Fast' },
];
const SORT: { value: HandSort; label: string }[] = [
  { value: 'trump', label: 'Trump first' },
  { value: 'spades', label: 'Spades first' },
];
const PRIVACY: { value: Privacy; label: string }[] = (['private', 'default', 'keep'] as const).map((value) => ({ value, label: LEVEL_LABELS[value] }));

/**
 * Private preferences only holds one project decision, not a display
 * preference (docs/records.md), so it gets its own component: choosing a
 * level is instant, except leaving Keep stats, which asks what happens to
 * your past games first.
 */
function PrivacySetting() {
  const level = usePrivacy();
  const [leavingFor, setLeavingFor] = useState<Privacy | null>(null);
  const [failed, setFailed] = useState(false);

  const choose = (next: Privacy) => {
    if (level === 'keep' && next !== 'keep') {
      setFailed(false);
      setLeavingFor(next);
      return;
    }
    if (next === 'keep') ensureStatsId();
    setPrivacy(next);
  };

  const finish = async (action: 'unlink' | 'delete') => {
    const ok = action === 'unlink' ? await unlinkAll() : await deleteAll();
    if (!ok) {
      setFailed(true);
      return;
    }
    forgetStatsId();
    setPrivacy(leavingFor!);
    setLeavingFor(null);
  };

  return (
    <div className="setting">
      <span className="setting__label">Privacy</span>
      <Segmented label="Privacy" options={PRIVACY} value={level} onChange={choose} disabled={leavingFor !== null} />
      <p className="hint">{LEVEL_LINES[level]}</p>
      <p className="hint">{DISCLOSURE}</p>
      {leavingFor && (
        <span className="settings__confirm" role="group" aria-label="Your past games">
          <span className="settings__ask">Your past games:</span>
          <button type="button" className="btn btn--primary" onClick={() => void finish('unlink')}>
            Unlink them
          </button>
          <button type="button" className="btn btn--pass" onClick={() => void finish('delete')}>
            Delete them
          </button>
          <button type="button" className="btn btn--quiet" onClick={() => setLeavingFor(null)}>
            Cancel
          </button>
        </span>
      )}
      {failed && <p className="hint">Couldn’t reach the server. Try again.</p>}
    </div>
  );
}

/**
 * Your door (the gear): private preferences only (docs/flows.md: shared state
 * on the felt, private state in settings; docs/design.md: two doors). What
 * the table decides together, and the ways in and out of it, are behind the
 * other door, the game's name (TableSheet.tsx).
 */
interface SettingsProps {
  prefs: Prefs;
  onPrefs(p: Prefs): void;
  game?: GameKey;
  attachment?: Attachment | null;
}

export function Settings(props: SettingsProps) {
  return <PlayerPreferences {...props} />;
}

const PAGES = [
  { id: 'play', label: 'Play' },
  { id: 'look', label: 'Look' },
  { id: 'more', label: 'More' },
] as const;
type Page = (typeof PAGES)[number]['id'];

/**
 * Player Settings in the refresh (Astra, round 6): three places for three intentions. Play holds what changes how a
 * game plays for you, Look the table and the cards with the small table at its top, More your privacy and the app.
 * The tabs stay put while a page scrolls, and the sheet keeps its height from page to page.
 */
function PlayerPreferences({ prefs, onPrefs, game, attachment }: SettingsProps) {
  const [page, setPage] = useState<Page>('play');
  const id = useId();
  const tabs = useRef<HTMLDivElement>(null);
  const go = (index: number) => {
    const next = PAGES[index];
    if (!next) return;
    setPage(next.id);
    tabs.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[index]?.focus();
  };
  return (
    <div className="td-prefs">
      <div ref={tabs} className="td-tabs" role="tablist" aria-label="Player settings">
        {PAGES.map((p, i) => (
          <button
            key={p.id}
            type="button"
            id={`${id}-tab-${p.id}`}
            role="tab"
            aria-controls={`${id}-page-${p.id}`}
            aria-selected={page === p.id}
            tabIndex={page === p.id ? 0 : -1}
            onClick={() => setPage(p.id)}
            onKeyDown={(e) => {
              const n = PAGES.length;
              const next = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i + n - 1) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
              if (next < 0) return;
              e.preventDefault();
              go(next);
            }}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div id={`${id}-page-play`} role="tabpanel" aria-labelledby={`${id}-tab-play`} className="td-pref-page" hidden={page !== 'play'}>
        <PlayPage prefs={prefs} onPrefs={onPrefs} game={game} />
      </div>
      <div id={`${id}-page-look`} role="tabpanel" aria-labelledby={`${id}-tab-look`} className="td-pref-page" hidden={page !== 'look'}>
        <LookPage look={prefs.look} onLook={(look) => onPrefs({ ...prefs, look })} />
      </div>
      <div id={`${id}-page-more`} role="tabpanel" aria-labelledby={`${id}-tab-more`} className="td-pref-page" hidden={page !== 'more'}>
        <PrivacySetting />
        {FEATURES.friend && (
          <Field label="Pretend friend" hint="Pre-release only: a made-up player joins your table, so you can see how it waits, and what happens when they drop out. Changing this starts a new table.">
            <Segmented label="Pretend friend" options={ONOFF} value={FRIEND === null ? 'off' : 'on'} onChange={(v) => setFriend(v === 'on')} />
          </Field>
        )}
        {FEATURES.demo && (
          <Field label="Demo" hint="Pre-release only: the app plays itself, game after game, until you stop it. Its tab under the band pauses it or keeps it on one game. Nothing it plays is recorded.">
            <Segmented label="Demo" options={ONOFF} value={DEMO ? 'on' : 'off'} onChange={(v) => switchDemo(v === 'on', game)} />
          </Field>
        )}
        {FEATURES.xray && <XraySetting />}
        <About game={game} attachment={attachment} />
      </div>
    </div>
  );
}

/** A setting's name in sentence case, what it is set to beside it, the choice, and a line that answers to the choice. */
function Field({ label, current, hint, children }: { label: string; current?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="td-field">
      <div className="td-field-head">
        <h3>{label}</h3>
        {current && <span className="td-current">{current}</span>}
      </div>
      {children}
      {hint && <p className="hint">{hint}</p>}
    </section>
  );
}

const ONOFF = [
  { value: 'off', label: 'Off' },
  { value: 'on', label: 'On' },
] as const;

function XraySetting() {
  const { on } = useXray();
  return (
    <Field label="X-ray" hint="Pre-release only: outlines and names over everything as it moves, and a mark where a card’s movement and the card don’t meet.">
      <Segmented label="X-ray" options={ONOFF} value={on ? 'on' : 'off'} onChange={(v) => setXray({ on: v === 'on' })} />
    </Field>
  );
}

const TEACH_LINES: Record<TeachLevel, string> = {
  off: 'Play without cues on the felt.',
  teach: 'Cues say what is happening and what you may do. Only you see them.',
  remind: 'A short reminder when a particular rule applies. Only you see it.',
};
const CONFIRM_LINES: Record<ConfirmMode, string> = {
  auto: 'On a touchscreen, tap a card to lift it, then tap Play. Tap it again to put it back.',
  always: 'Lift a card, then choose Play. Choose the card again to put it back.',
  never: 'A legal card plays the moment you choose it.',
};

function PlayPage({ prefs, onPrefs, game }: Pick<SettingsProps, 'prefs' | 'onPrefs' | 'game'>) {
  return (
    <>
      {FEATURES.teach && (
        <Field label="Teach me this game" hint={TEACH_LINES[prefs.teach]}>
          <Segmented
            label="Teach me this game"
            options={TEACH}
            value={prefs.teach}
            onChange={(v) => {
              // Off and on again: every cue speaks again (thinning, plan 22).
              if (v === 'off') forgetShown();
              onPrefs({ ...prefs, teach: v });
            }}
          />
        </Field>
      )}
      <Field label="Confirm plays" hint={`${CONFIRM_LINES[prefs.confirmPlays]}${prefs.confirmPlays !== 'never' ? ' Off your turn, the button queues a premove.' : ''}`}>
        <Segmented label="Confirm plays" options={CONFIRM} value={prefs.confirmPlays} onChange={(v) => onPrefs({ ...prefs, confirmPlays: v })} />
      </Field>
      <Field
        label="Sort my hand"
        hint={game === 'hearts' ? 'Hearts has no trump: always ♠ ♥ ♣ ♦.' : prefs.sort === 'trump' ? 'Trump goes first, on the left.' : 'Always ♠ ♥ ♣ ♦, whatever trump is.'}
      >
        <Segmented label="Sort my hand" options={SORT} value={prefs.sort} onChange={(v) => onPrefs({ ...prefs, sort: v })} />
      </Field>
      <Field label="Speed">
        <Segmented label="Speed" options={SPEED} value={prefs.speed} onChange={(v) => onPrefs({ ...prefs, speed: v })} />
      </Field>
    </>
  );
}

function LookPage({ look, onLook }: { look: Look; onLook(l: Look): void }) {
  const set = (patch: Partial<Look>) => onLook({ ...look, ...patch });
  return (
    <>
      <div className="lookpreview td-preview" aria-hidden="true">
        <div className="lookpreview__frame" />
        <CardBack size="table" />
        <CardBack size="table" />
        <CardView card="AS" size="table" />
        <CardView card="TH" size="table" />
        <CardView card="QD" size="table" />
        <CardView card="KC" size="table" />
      </div>
      <Field label="Table" current={SURFACES[look.surface].label}>
        <div className="td-grid td-grid--surface" role="radiogroup" aria-label="Table">
          {Object.values(SURFACES).map((sf) => (
            <button
              key={sf.key}
              type="button"
              role="radio"
              aria-checked={look.surface === sf.key}
              className={`td-opt ${look.surface === sf.key ? 'look__opt--on' : ''}`}
              title={sf.label}
              aria-label={sf.label}
              onClick={() => set({ surface: sf.key })}
            >
              <span className={`lookswatch lookswatch--${sf.texture}`} style={{ backgroundColor: sf.surface }} />
            </button>
          ))}
        </div>
      </Field>
      <Field label="Card back" current={BACKS.find((b) => b.value === look.back)?.label}>
        <div className="td-grid td-grid--back" role="radiogroup" aria-label="Card backs">
          {BACKS.map((b) => (
            <button
              key={b.value}
              type="button"
              role="radio"
              aria-checked={look.back === b.value}
              className={`td-opt ${look.back === b.value ? 'look__opt--on' : ''}`}
              title={b.label}
              aria-label={b.label}
              onClick={() => set({ back: b.value })}
            >
              <span className={`card card--back card--mini back--${b.value}`} />
            </button>
          ))}
        </div>
      </Field>
      <Field label="Ink" current={INKS.find((i) => i.value === look.ink)?.label}>
        <div className="td-grid td-grid--ink" role="radiogroup" aria-label="Card back ink">
          {INKS.map((i) => (
            <button
              key={i.value}
              type="button"
              role="radio"
              aria-checked={look.ink === i.value}
              className={`td-opt ${look.ink === i.value ? 'look__opt--on' : ''}`}
              title={`${i.label} ink`}
              aria-label={`${i.label} ink`}
              onClick={() => set({ ink: i.value })}
            >
              <span className="lookink" style={{ backgroundColor: i.colour }} />
            </button>
          ))}
        </div>
      </Field>
      <Field label="Face">
        <Segmented label="Faces" options={FACES} value={look.face} onChange={(face) => set({ face })} />
      </Field>
      <Field label="Suit colours">
        <Segmented label="Suit colours" options={COLOURS} value={look.colours} onChange={(colours) => set({ colours })} />
      </Field>
    </>
  );
}
