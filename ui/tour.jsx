// The guided tour of the sample dossier: one sentence, one button, one step at a time.
import { useEffect, useState } from 'react';
import { router } from '@forge/bridge';

const keyOf = (id) => `final-final-tour-${id}`;

// Some browsers block storage inside an app. The tour then simply restarts on each visit.
function readStep(id) {
  try {
    return Number(localStorage.getItem(keyOf(id))) || 0;
  } catch {
    return 0;
  }
}

function saveStep(id, step) {
  try {
    localStorage.setItem(keyOf(id), String(step));
  } catch {
    // Nothing to do.
  }
}

export function Tour({ brief, tasks, verdict, log, busy, changePrice, openBrief, leave }) {
  const [step, setStep] = useState(() => readStep(brief.id));
  const next = () => setStep((s) => s + 1);
  useEffect(() => saveStep(brief.id, step), [brief.id, step]);

  // Doing what a step asks moves the tour along.
  const taglineChanged = log.some((l) => l.text.startsWith('changed “Tagline”'));
  useEffect(() => {
    if (step === 0 && verdict === 'NOT_FINAL') setStep(1);
    if (step === 1 && verdict === 'FINAL') setStep(2);
    if (step === 2 && taglineChanged) setStep(3);
  }, [step, verdict, taglineChanged]);

  const late = tasks.find((t) => t.stale.length && t.key) ?? tasks.find((t) => t.key);
  const steps = [
    {
      say: 'Everything is ready. Then, the day before launch…',
      button: busy ? 'One moment…' : 'Change the price',
      act: changePrice,
    },
    {
      say: 'These tasks are wrong now, and Jira still calls one of them done. Pretend you fixed them: press “Looks right” on each.',
    },
    {
      say: brief.pageId
        ? 'Now the real way. Open the Confluence page, edit the tagline, publish, and come back here.'
        : 'Now the real way. Open the Brief tab, edit the tagline, save, and come back here.',
      button: brief.pageId ? 'Open the page' : 'Open the brief',
      act: brief.pageId ? () => router.open(brief.pageUrl) : openBrief,
    },
    {
      say: 'The people doing the work see it too. Open this task: there is a new comment, and a Final Final panel on the right.',
      button: `Open ${late?.key ?? 'a task'}`,
      act: () => late && router.open(`/browse/${late.key}`),
    },
    {
      say: 'Last one. Press Ask Rovo at the top of Jira, pick the Final Final agent, and ask: “Can we ship?”',
    },
    {
      say: 'That’s everything. Want to try it on your own work?',
      button: 'Start my own',
      act: leave,
    },
  ];

  if (step >= steps.length) {
    if (verdict !== 'FINAL') return null;
    return (
      <p className="cue">
        <span className="tape">
          <b>The day before launch…</b>{' '}
          <button disabled={busy} onClick={changePrice}>
            {busy ? 'one moment…' : 'change the price'}
          </button>
        </span>
      </p>
    );
  }

  const { say, button, act } = steps[step];
  return (
    <aside className="tour" aria-label="Guided tour">
      <span className="count">
        {step + 1}/{steps.length}
      </span>
      <p className="grow" aria-live="polite">
        {say}
      </p>
      {button && (
        <button className="btn" disabled={busy} onClick={act}>
          {button}
        </button>
      )}
      <button className="link" onClick={next}>
        {step === steps.length - 1 ? 'Close' : 'Skip'}
      </button>
    </aside>
  );
}
