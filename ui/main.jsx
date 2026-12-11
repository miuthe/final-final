import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import { Brief } from './brief.jsx';
import { FirstVisit, Opening, OPENING_MS } from './opening.jsx';
import {
  call,
  Change,
  Chips,
  Dossier,
  ErrorBar,
  FactRows,
  plural,
  Proof,
  Sel,
  seenBy,
  useRun,
} from './parts.jsx';

function ProjectSelect({ projects, value, onChange }) {
  if (projects.length < 2) return null;
  return (
    <label className="field">
      Where are the tasks?
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  );
}

const EXAMPLES = [
  ['Price', '$49'],
  ['Launch date', 'March 3'],
  ['Slogan', 'Run further.'],
];

function NewBrief({ projects, projectId, setProjectId, done, cancel }) {
  const [source, setSource] = useState('type'); // or 'page'
  const [pages, setPages] = useState(null);
  const [pageUrl, setPageUrl] = useState('');
  const [name, setName] = useState('');
  const [rows, setRows] = useState(EXAMPLES.map(() => ({ name: '', value: '' })));
  const { busy, error, run, clear } = useRun();
  const fromPage = source === 'page';

  const usePage = () => {
    setSource('page');
    if (!pages) run(async () => setPages(await call('factPages')));
  };
  const create = () =>
    run(async () => {
      const facts = rows.filter((r) => r.name.trim());
      done(await call('createBrief', { projectId, ...(fromPage ? { pageUrl } : { name, facts }) }));
    });
  const ready = fromPage ? pageUrl.trim() : name.trim() && rows.some((r) => r.name.trim());

  return (
    <Dossier mood="purple">
      <ErrorBar error={error} clear={clear} />
      <button className="oval" onClick={cancel}>
        ← Back
      </button>
      <h1 className="tight">
        What must be <Sel>right?</Sel>
      </h1>
      <p className="lead">
        A price, a date, a name. Anything that hurts if one task gets it wrong.
      </p>
      <div className="chips">
        <button className="chip" aria-pressed={!fromPage} onClick={() => setSource('type')}>
          Type it here
        </button>
        <button className="chip" aria-pressed={fromPage} onClick={usePage}>
          Use a Confluence page
        </button>
      </div>
      {fromPage ? (
        <>
          {!pages && busy && <p className="soft">Looking for pages with a table…</p>}
          {pages?.length > 0 && <p className="field">Pages with a table</p>}
          {pages?.map((p) => (
            <label className="line pick" key={p.url}>
              <input
                type="radio"
                name="page"
                checked={pageUrl === p.url}
                onChange={() => setPageUrl(p.url)}
              />
              <span className="grow">
                <b>{p.title}</b>
                <span className="who">{p.facts.join(', ')}</span>
              </span>
            </label>
          ))}
          <label className="field">
            {pages?.length ? 'Or paste a page link' : 'Paste a page link'}
            <input
              type="text"
              placeholder="https://…/wiki/spaces/…/pages/…"
              value={pageUrl.startsWith('/wiki') ? '' : pageUrl}
              onChange={(e) => setPageUrl(e.target.value)}
            />
            <span className="soft">
              The page needs a table: facts on the left, values on the right.
            </span>
          </label>
        </>
      ) : (
        <>
          <label className="field">
            What are you working on?
            <input
              type="text"
              autoFocus
              placeholder="Spring launch"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <p className="field">The facts</p>
          <FactRows rows={rows} setRows={setRows} examples={EXAMPLES} />
        </>
      )}
      <ProjectSelect projects={projects} value={projectId} onChange={setProjectId} />
      <p className="foot">
        <button className="btn big" disabled={busy || !ready} onClick={create}>
          {busy && ready ? 'One moment…' : 'Next: find the tasks'}
        </button>
      </p>
    </Dossier>
  );
}

const BADGE = { FINAL: 'Final final', NOT_FINAL: 'Not final', EMPTY: 'Draft' };

function Home() {
  const [data, setData] = useState(null);
  const [projectId, setProjectId] = useState('');
  const [screen, setScreen] = useState({ at: 'home' });
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setOpened(true), OPENING_MS);
    return () => clearTimeout(timer);
  }, []);
  const { busy, error, run, clear } = useRun();
  const refresh = useCallback(
    () =>
      run(async () => {
        const d = await call('home');
        setData(d);
        setProjectId((p) => p || d.projects[0]?.id || '');
        return d;
      }),
    [run],
  );
  // With a single brief there is nothing to choose: open it.
  useEffect(() => {
    refresh().then((d) => {
      if (d?.only) setScreen({ at: 'brief', id: d.only.brief.id, data: d.only });
    });
  }, [refresh]);
  const goHome = useCallback(() => {
    setScreen({ at: 'home' });
    refresh();
  }, [refresh]);

  const open = (id) => setScreen({ at: 'brief', id });
  if (!opened || (!data && !error)) return <Opening />;
  if (!data)
    return (
      <Dossier mood="orange">
        <ErrorBar error={error} clear={refresh} />
      </Dossier>
    );
  if (screen.at === 'brief')
    return (
      <Brief
        key={screen.id}
        id={screen.id}
        initial={screen.data}
        fresh={screen.fresh}
        back={goHome}
        startOwn={() => setScreen({ at: 'new' })}
      />
    );
  if (screen.at === 'new')
    return (
      <NewBrief
        projects={data.projects}
        projectId={projectId}
        setProjectId={setProjectId}
        done={(id) => setScreen({ at: 'brief', id, fresh: true })}
        cancel={goHome}
      />
    );

  const tryDemo = () => run(async () => open(await call('demo', { projectId })));
  const startOwn = () => setScreen({ at: 'new' });

  if (!data.projects.length && !data.briefs.length) {
    return (
      <Dossier mood="orange">
        <h1>
          First, a<br />
          Jira <Sel>project.</Sel>
        </h1>
        <p className="lead">Create one in Jira, any kind works, then reload this page.</p>
      </Dossier>
    );
  }
  if (!data.briefs.length) {
    return (
      <FirstVisit>
        <ErrorBar error={error} clear={clear} />
        <p className="lead">
          When a price, a date or a name changes, Final Final finds every task that is now wrong.
          Even the ones Jira calls done.
        </p>
        <div className="row">
          <button className="btn big" disabled={busy} onClick={tryDemo}>
            {busy ? 'Setting it up…' : 'Try the demo'}
          </button>
          <button className="link" disabled={busy} onClick={startOwn}>
            Use my own tasks
          </button>
        </div>
        <ProjectSelect projects={data.projects} value={projectId} onChange={setProjectId} />
        <p className="soft foot">
          The demo adds four sample tasks to this project, and a sample page if you use Confluence.
        </p>
      </FirstVisit>
    );
  }
  return (
    <Dossier mood={data.briefs.some((b) => b.verdict === 'NOT_FINAL') ? 'orange' : 'green'}>
      <ErrorBar error={error} clear={clear} />
      <h1>
        Is it <Sel>final final?</Sel>
      </h1>
      {data.briefs.map((b) => (
        <button className="task pick" key={b.id} onClick={() => open(b.id)}>
          <span className="grow">
            <span className="name">{b.name}</span>
            <span className="who">
              {b.stale
                ? `${b.stale} of ${plural(b.total, 'task')} to check`
                : plural(b.total, 'task')}
            </span>
          </span>
          <span className={`badge ${b.verdict}`}>{BADGE[b.verdict]}</span>
        </button>
      ))}
      {data.projects.length > 0 && (
        <div className="row foot">
          <button className="btn" disabled={busy} onClick={startOwn}>
            + New brief
          </button>
          <button className="link" disabled={busy} onClick={tryDemo}>
            {busy ? 'One moment…' : 'Add a demo'}
          </button>
        </div>
      )}
    </Dossier>
  );
}

/** The panel inside a Jira task. */
function IssuePanel({ issueId }) {
  const [state, setState] = useState(null);
  const [picked, setPicked] = useState({ brief: null, facts: [] });
  const { busy, error, run, clear } = useRun();
  const fetchState = useCallback(
    async () => setState(await call('issueState', { issueId })),
    [issueId],
  );
  const load = useCallback(() => run(fetchState), [run, fetchState]);
  useEffect(() => {
    load();
  }, [load]);
  if (!state)
    return (
      <div className="mini">
        <ErrorBar error={error} clear={load} />
        {!error && <p className="loading">Checking…</p>}
      </div>
    );

  const { task, choices } = state;
  if (task) {
    const late = task.stale.length > 0;
    const confirm = () =>
      run(async () => {
        await call('confirm', { id: state.view.brief.id, issueId, seen: seenBy(task) });
        await fetchState();
      });
    return (
      <div className={`mini ${late ? 'orange' : 'green'}`}>
        <ErrorBar error={error} clear={load} />
        <h2>
          <Sel orange={late}>{late ? 'Not final.' : 'Final final.'}</Sel>
        </h2>
        {late ? (
          <>
            {task.done && (
              <p>
                <b>Jira says done, but something changed.</b>
              </p>
            )}
            {task.stale.map((s) => (
              <p key={s.id}>
                <Change change={s} />
              </p>
            ))}
            <Proof task={task} />
            <p>Fix this task, then mark it checked.</p>
            <p className="foot">
              <button className="btn" disabled={busy} onClick={confirm}>
                {busy ? 'One moment…' : 'Mark checked'}
              </button>
            </p>
          </>
        ) : (
          <p>This task matches the facts.</p>
        )}
        <p className="soft foot">
          {state.view.brief.name}:{' '}
          {Object.values(task.uses)
            .map((u) => u.name)
            .join(', ')}
        </p>
      </div>
    );
  }

  const usable = (choices ?? []).filter((c) => c.facts.length);
  const save = () =>
    run(async () => {
      await call('setUses', { id: picked.brief, issueId, factIds: picked.facts });
      await fetchState();
    });
  return (
    <div className="mini">
      <ErrorBar error={error} clear={clear} />
      {usable.length ? (
        <>
          <h2>What does this task use?</h2>
          <p>Tap the facts. If one changes, you’ll see it here.</p>
        </>
      ) : (
        <p>
          No brief in this project yet. Open <b>Apps → Final Final</b> to make one.
        </p>
      )}
      {usable.map((c) => (
        <div key={c.id}>
          <p className="soft">{c.name}</p>
          {/* A task follows one brief, so picking in one clears the others. */}
          <Chips
            facts={c.facts}
            picked={picked.brief === c.id ? picked.facts : []}
            onChange={(facts) => setPicked({ brief: c.id, facts })}
          />
        </div>
      ))}
      {picked.facts.length > 0 && (
        <button className="btn" disabled={busy} onClick={save}>
          Save
        </button>
      )}
    </div>
  );
}

function App() {
  const [context, setContext] = useState(null);
  useEffect(() => {
    view.getContext().then(setContext);
  }, []);
  if (!context) return null;
  const issueId = context.extension?.issue?.id;
  return issueId ? <IssuePanel issueId={String(issueId)} /> : <Home />;
}

// The opening is mostly lettering, so wait (briefly) for its fonts.
const fonts = Promise.all(['40px Gothic', '16px Tight'].map((f) => document.fonts.load(f)));
Promise.race([
  fonts,
  new Promise((done) => {
    setTimeout(done, 1500);
  }),
])
  .catch(() => {})
  .then(() => {
    createRoot(document.getElementById('root')).render(<App />);
  });
