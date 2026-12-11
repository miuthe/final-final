// The first seconds: files called "final" pile up, then the plan changes.
import { useEffect, useState } from 'react';
import { Dossier, Sel } from './parts.jsx';

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const FILES = [
  ['final', -5],
  ['final_v2', 4],
  ['final_v7_FINAL', -3],
  ['final_FINAL_ok', 6],
  ['final_use_THIS_one', -2],
];
export const OPENING_MS = still() ? 0 : 1500;

/** Shown while the app loads. */
export function Opening() {
  return (
    <div className="desk" role="status" aria-label="Opening Final Final">
      <div className="pile" aria-hidden="true">
        {FILES.map(([name, turn], i) => (
          <div
            key={name}
            className="file"
            style={{ '--turn': `${turn}deg`, animationDelay: `${i * 230}ms` }}
          >
            {name}
          </div>
        ))}
      </div>
    </div>
  );
}

const USES = ['Launch video', 'Billboard poster', 'Social post'];

/** The first visit: everything is final... until it is not. */
export function FirstVisit({ children }) {
  const [changed, setChanged] = useState(still);
  useEffect(() => {
    const timer = setTimeout(() => setChanged(true), 1900);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Dossier mood={changed ? 'orange' : 'green'}>
      <div key={String(changed)} className={changed ? 'jolt' : ''}>
        {changed ? (
          <h1>
            The plan changed.
            <br />
            What’s <Sel orange>wrong</Sel> now?
          </h1>
        ) : (
          <h1>
            It’s final.
            <br />
            <Sel>Final final.</Sel>
          </h1>
        )}
      </div>
      <div className="tags" aria-hidden="true">
        {USES.map((name, i) => (
          <span
            key={name}
            className={`tag ${changed ? 'bad' : ''}`}
            style={{ transitionDelay: `${i * 140}ms` }}
          >
            {name}{' '}
            {changed ? (
              <>
                <s>$49</s>
                <b>$59</b>
              </>
            ) : (
              <b>$49</b>
            )}
          </span>
        ))}
      </div>
      {children}
    </Dossier>
  );
}
