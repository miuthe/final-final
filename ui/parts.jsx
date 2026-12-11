// Shared pieces: talking to the server, and the paper the app is drawn on.
import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';

const OOPS = 'Something went wrong. Please try again.';

// Calls run one after the other, so quick clicks can never overwrite each other.
let line = Promise.resolve();
export function call(name, payload) {
  const next = line.then(async () => {
    const res = await invoke(name, payload);
    if (!res?.ok) throw new Error(res?.message ?? OOPS);
    return res.data;
  });
  line = next.catch(() => {});
  return next;
}

/** Runs a server call with a busy flag and a visible error. */
export function useRun() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = useCallback(async (job) => {
    setBusy(true);
    setError(null);
    try {
      return await job();
    } catch (e) {
      setError(e.message || OOPS);
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run, fail: setError, clear: () => setError(null) };
}

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function ErrorBar({ error, clear }) {
  if (!error) return null;
  return (
    <div className="error" role="alert">
      <span>{error}</span>
      <button className="link" onClick={clear}>
        OK
      </button>
    </div>
  );
}

/** Text held in a selection box, like an object picked in a design tool. */
export const Sel = ({ children, orange }) => (
  <span className={`sel ${orange ? 'o' : ''}`}>{children}</span>
);

function Clip() {
  const wire = 'M14 34v58a12 12 0 0 0 25 0V20a15 15 0 0 0-30 0v66';
  return (
    <svg className="clip" viewBox="0 0 52 120" fill="none" aria-hidden="true">
      <path d={wire} stroke="#55565a" strokeWidth="4.5" strokeLinecap="round" />
      <path
        d={wire}
        transform="translate(-1)"
        stroke="#b9bbc0"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function Binder() {
  return (
    <svg className="binder" viewBox="0 0 112 90" aria-hidden="true">
      <defs>
        <linearGradient id="metal" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#e8e8ea" />
          <stop offset=".3" stopColor="#77787c" />
          <stop offset=".55" stopColor="#c9cacd" />
          <stop offset="1" stopColor="#4a4b4f" />
        </linearGradient>
      </defs>
      <path
        d="M30 30C60 26 78 20 92 20a15 15 0 0 1 0 50c-14 0-32-6-62-10"
        fill="none"
        stroke="#85868a"
        strokeWidth="5"
      />
      <path d="M30 29C60 25 78 19 92 19" fill="none" stroke="#e7e7e9" strokeWidth="1.6" />
      <path d="M4 2h48l5 8v70l-5 8H4z" fill="url(#metal)" />
      <path d="M4 2h48l5 8H4zM4 80h53l-5 8H4z" fill="#2c2d30" opacity=".55" />
    </svg>
  );
}

const CONFETTI = Array.from({ length: 28 }, (_, i) => ({
  left: `${(i * 37) % 100}%`,
  background: ['#7d66cf', '#ff6a30', '#f0ede4', '#262423'][i % 4],
  animationDelay: `${(i % 9) * 60}ms`,
  animationDuration: `${1500 + ((i * 53) % 9) * 110}ms`,
}));

/** The dossier. `mood` sets the colour of the desk: orange, green or purple. */
let landed = false; // the dossier drops onto the desk only once per visit
export function Dossier({ mood, tabs, party, children }) {
  const [drop] = useState(!landed);
  useEffect(() => {
    landed = true;
  }, []);
  return (
    <div className={`desk ${mood}`}>
      {party && (
        <div className="confetti" aria-hidden="true">
          {CONFETTI.map((style, i) => (
            <i key={i} style={style} />
          ))}
        </div>
      )}
      <div className={`stack ${drop ? 'drop' : ''}`}>
        {tabs}
        <div className="sheet" />
        <div className="sheet b" />
        <Clip />
        <Binder />
        <main className="paper">{children}</main>
      </div>
    </div>
  );
}

export function Chips({ facts, picked, onChange }) {
  return (
    <div className="chips">
      {facts.map((f) => {
        const on = picked.includes(f.id);
        const toggle = () => onChange(on ? picked.filter((p) => p !== f.id) : [...picked, f.id]);
        return (
          <button key={f.id} className="chip" aria-pressed={on} onClick={toggle}>
            {f.name}
            <small>{f.value}</small>
          </button>
        );
      })}
    </div>
  );
}

export function FactRows({ rows, setRows, examples = [] }) {
  const edit = (i, part) => setRows(rows.map((r, n) => (n === i ? { ...r, ...part } : r)));
  return (
    <>
      {rows.map((r, i) => (
        <div className="line inputs" key={i}>
          <input
            type="text"
            aria-label="Fact"
            placeholder={examples[i]?.[0] ?? 'Fact'}
            value={r.name}
            onChange={(e) => edit(i, { name: e.target.value })}
          />
          <input
            type="text"
            aria-label="Value"
            placeholder={examples[i]?.[1] ?? 'Value'}
            value={r.value}
            onChange={(e) => edit(i, { value: e.target.value })}
          />
          <button
            className="link"
            aria-label="Remove this fact"
            onClick={() => setRows(rows.filter((_, n) => n !== i))}
          >
            ✕
          </button>
        </div>
      ))}
      <button className="link" onClick={() => setRows([...rows, { name: '', value: '' }])}>
        + Add a fact
      </button>
    </>
  );
}

/** "Price $49 → $59" */
export function Change({ change }) {
  return (
    <span className="change">
      <span className="what">{change.name}</span>
      <s>{change.from || 'empty'}</s>
      <span className="sr">is now</span>
      <b>{change.to === null ? 'removed' : change.to || 'empty'}</b>
    </span>
  );
}

/** What the person saw when they answered: the server refuses the answer if it changed since. */
export const seenBy = (task) => Object.fromEntries(task.stale.map((s) => [s.id, s.to]));

/** When the task's own text still shows the old value, say so. */
export function Proof({ task }) {
  const old = task.stale.filter((s) => s.written).map((s) => s.from);
  return old.length ? (
    <span className="proof">Its description still says {old.join(' and ')}</span>
  ) : null;
}
