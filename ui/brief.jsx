// One brief: what to check first, everything else behind a tab.
import { useCallback, useEffect, useRef, useState } from 'react';
import { router } from '@forge/bridge';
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
import { Tour } from './tour.jsx';

const MOOD = { FINAL: 'green', NOT_FINAL: 'orange', EMPTY: 'purple' };
const REFRESH_EVERY = 30000;

/** One task. One click signs it off, one more takes it back. */
function Row({ task, checked, onCheck, onUndo }) {
  const late = task.stale.length > 0;
  return (
    <div className={`task ${late ? 'late' : ''}`}>
      <span className="grow">
        {task.key ? (
          <button className="name" onClick={() => router.open(`/browse/${task.key}`)}>
            {task.summary}
          </button>
        ) : (
          <span className="name">{task.summary}</span>
        )}
        <span className="who">
          {task.done && <b className={late ? 'isdone late' : 'isdone'}>Done in Jira</b>}
          {task.key && (
            <button className="open" onClick={() => router.open(`/browse/${task.key}`)}>
              Open {task.key} ↗
            </button>
          )}
          {task.assignee}
        </span>
        <Proof task={task} />
      </span>
      {late && (
        <span className="changes">
          {task.stale.map((s) => (
            <Change key={s.id} change={s} />
          ))}
        </span>
      )}
      {late && task.key && (
        <button className="btn" onClick={() => onCheck(task)}>
          Mark checked
        </button>
      )}
      {!late && checked && (
        <button className="btn done" onClick={() => onUndo(task)}>
          <span>✓ Checked</span>
          <i>Undo</i>
        </button>
      )}
      {!late && !checked && <span className="quiet">✓ Up to date</span>}
    </div>
  );
}

function CheckTab({
  brief,
  tasks,
  verdict,
  log,
  checked,
  onCheck,
  onUndo,
  changePrice,
  busy,
  goTasks,
  goBrief,
  leave,
}) {
  const late = tasks.filter((t) => t.stale.length);
  const tooSoon = late.filter((t) => t.done).length;
  const changed = [...new Set(late.flatMap((t) => t.stale.map((s) => s.name)))];
  // Tasks just checked keep their place, so nothing jumps under the mouse.
  const first = tasks.filter((t) => t.stale.length || checked[t.issueId]);
  const rest = tasks.filter((t) => !first.includes(t));
  return (
    <>
      <div aria-live="polite">
        {verdict === 'NOT_FINAL' && (
          <>
            <h1 className="tight">
              <Sel>Not final.</Sel> {late.length} to <Sel orange>check</Sel>
            </h1>
            <p className="lead">
              <b>{changed.join(' and ')} changed.</b> Fix{' '}
              {late.length === 1 ? 'this task, then mark it' : 'these tasks, then mark them'}{' '}
              checked.
              {tooSoon > 0 &&
                ` Careful: Jira says ${tooSoon === 1 ? 'one is' : `${tooSoon} are`} already done.`}
            </p>
          </>
        )}
        {verdict === 'FINAL' && (
          <>
            <h1 className="tight">
              It’s final. <Sel>Final final.</Sel>
            </h1>
            <p className="lead">
              Every task matches the facts. If a fact changes, you’ll see it here.
            </p>
          </>
        )}
        {verdict === 'EMPTY' && (
          <h1 className="tight">
            Which tasks use <Sel>this?</Sel>
          </h1>
        )}
      </div>
      {verdict === 'EMPTY' && (
        <div className="center">
          <p className="lead">
            Link your Jira tasks to the facts they use. When a fact changes, they show up here.
          </p>
          <button className="btn big" onClick={goTasks}>
            Find them for me
          </button>
        </div>
      )}
      {brief.demo && (
        <Tour {...{ brief, tasks, verdict, log, busy, changePrice, leave }} openBrief={goBrief} />
      )}
      {[...first, ...rest].map((t) => (
        <Row
          key={t.issueId}
          task={t}
          checked={checked[t.issueId]}
          onCheck={onCheck}
          onUndo={onUndo}
        />
      ))}
    </>
  );
}

function BriefTab({ brief, tasks, run, busy, setData }) {
  const [rows, setRows] = useState(brief.facts);
  // Refreshes must not wipe what someone is typing: only a real change resets the form.
  const version = JSON.stringify(brief.facts);
  useEffect(() => setRows(JSON.parse(version)), [version]);
  const tell = (
    <label className="tell">
      <input
        type="checkbox"
        checked={!brief.quiet}
        disabled={busy}
        onChange={(e) => {
          const quiet = !e.target.checked;
          run(async () => setData(await call('setQuiet', { id: brief.id, quiet })));
        }}
      />
      When a fact changes, comment on the tasks that use it
    </label>
  );
  if (brief.pageId) {
    return (
      <>
        <h2>The facts</h2>
        <p className="lead">Change one, and the tasks that use it need a check.</p>
        {brief.facts.map((f) => {
          const used = tasks.filter((t) => t.uses[f.id]).length;
          return (
            <div className="line" key={f.id}>
              <span className="grow">
                {f.name}
                <span className="who">
                  {used ? `used by ${plural(used, 'task')}` : 'not used yet'}
                </span>
              </span>
              <b>{f.value}</b>
            </div>
          );
        })}
        <p className="foot">
          <button className="btn" onClick={() => router.open(brief.pageUrl)}>
            Edit in Confluence
          </button>
        </p>
        {tell}
      </>
    );
  }
  const save = () =>
    run(async () => setData(await call('setFacts', { id: brief.id, facts: rows })));
  return (
    <>
      <h2>The facts</h2>
      <p className="lead">Change one, and the tasks that use it need a check.</p>
      <FactRows rows={rows} setRows={setRows} />
      <p className="foot">
        <button className="btn" disabled={busy || JSON.stringify(rows) === version} onClick={save}>
          Save
        </button>
      </p>
      {tell}
    </>
  );
}

function TasksTab({ brief, tasks, run, busy, setData, scanFirst, goVerdict }) {
  const [found, setFound] = useState(null);
  const [query, setQuery] = useState('');
  const [scanned, setScanned] = useState(null); // tasks the app found by itself, with the ticked ones `on`
  const scan = () =>
    run(async () =>
      setScanned((await call('scan', { id: brief.id })).map((i) => ({ ...i, on: true }))),
    );
  const linkAll = () =>
    run(async () => {
      setData(
        await call('linkMany', {
          id: brief.id,
          links: scanned
            .filter((i) => i.on)
            .map((i) => ({ issueId: i.issueId, factIds: i.suggested })),
        }),
      );
      goVerdict();
    });
  useEffect(() => {
    if (scanFirst) scan();
  }, []);
  const [chosen, setChosen] = useState(null); // { issueId, summary, picked, linked }
  const search = (text) =>
    run(async () => setFound(await call('findIssues', { id: brief.id, query: text })));
  const save = () =>
    run(async () => {
      setData(
        await call('setUses', { id: brief.id, issueId: chosen.issueId, factIds: chosen.picked }),
      );
      setChosen(null);
      setFound(null);
      setQuery('');
    });
  const remove = (t) =>
    run(async () => {
      setData(await call('removeTask', { id: brief.id, issueId: t.issueId }));
      setChosen(null);
    });

  if (scanFirst && busy && !scanned) return <p className="loading">Looking for your tasks…</p>;
  if (chosen) {
    return (
      <>
        <h2>{chosen.summary}</h2>
        <p className="lead">Which facts does this task use?</p>
        <Chips
          facts={brief.facts}
          picked={chosen.picked}
          onChange={(picked) => setChosen({ ...chosen, picked })}
        />
        <div className="row foot">
          <button className="btn" disabled={busy || !chosen.picked.length} onClick={save}>
            Save
          </button>
          <button className="link" onClick={() => setChosen(null)}>
            Cancel
          </button>
          {chosen.linked && (
            <button className="link danger" disabled={busy} onClick={() => remove(chosen)}>
              Unlink this task
            </button>
          )}
        </div>
      </>
    );
  }
  if (scanned) {
    const on = scanned.filter((i) => i.on).length;
    const nameOf = (f) => brief.facts.find((x) => x.id === f)?.name;
    return (
      <>
        <h2>{scanned.length ? `Found ${plural(scanned.length, 'task')}` : 'Nothing found'}</h2>
        <p className="lead">
          {scanned.length
            ? 'They mention your facts. Untick any that don’t belong.'
            : 'No recent task mentions these facts. You can still add one yourself.'}
        </p>
        {scanned.map((i) => (
          <label className="line pick" key={i.issueId}>
            <input
              type="checkbox"
              checked={i.on}
              onChange={() => setScanned(scanned.map((x) => (x === i ? { ...x, on: !x.on } : x)))}
            />
            <span className="grow">
              <b>{i.summary}</b> <span className="soft">{i.key}</span>
              <span className="who">mentions {i.suggested.map(nameOf).join(', ')}</span>
            </span>
          </label>
        ))}
        <div className="row foot">
          {scanned.length > 0 && (
            <button className="btn" disabled={busy || !on} onClick={linkAll}>
              {busy ? 'One moment…' : `Link ${plural(on, 'task')}`}
            </button>
          )}
          <button
            className="link"
            onClick={() => {
              setScanned(null);
              search('');
            }}
          >
            Add one myself
          </button>
          <button className="link" onClick={() => setScanned(null)}>
            Cancel
          </button>
        </div>
      </>
    );
  }
  if (found !== null) {
    return (
      <>
        <h2>Add a task</h2>
        <form
          className="line inputs"
          onSubmit={(e) => {
            e.preventDefault();
            search(query);
          }}
        >
          <input
            type="text"
            autoFocus
            aria-label="Search tasks"
            placeholder={`Search in ${brief.projectKey}`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="btn" disabled={busy}>
            Search
          </button>
        </form>
        {found.map((i) => (
          <button
            className="line pick"
            key={i.issueId}
            onClick={() => setChosen({ ...i, picked: i.suggested })}
          >
            <span className="grow">
              <b>{i.summary}</b> <span className="soft">{i.key}</span>
            </span>
            <span>Add →</span>
          </button>
        ))}
        {!found.length && <p className="lead">No other task found in this project.</p>}
        <p className="foot">
          <button className="link" onClick={() => setFound(null)}>
            ← Back
          </button>
        </p>
      </>
    );
  }
  return (
    <>
      <h2>Linked tasks</h2>
      {tasks.map((t) => (
        <div className="line" key={t.issueId}>
          <span className="grow">
            <b>{t.summary}</b>
            <span className="who">
              uses{' '}
              {Object.values(t.uses)
                .map((u) => u.name)
                .join(', ') || 'nothing'}
            </span>
          </span>
          {t.key ? (
            <button
              className="link"
              onClick={() =>
                setChosen({
                  issueId: t.issueId,
                  summary: t.summary,
                  linked: true,
                  picked: Object.keys(t.uses),
                })
              }
            >
              Edit
            </button>
          ) : (
            <button className="link danger" disabled={busy} onClick={() => remove(t)}>
              Unlink
            </button>
          )}
        </div>
      ))}
      {brief.facts.length ? (
        <div className="row foot">
          <button className="btn" disabled={busy} onClick={scan}>
            {busy ? 'Looking…' : 'Find tasks for me'}
          </button>
          <button className="link" disabled={busy} onClick={() => search('')}>
            Add one myself
          </button>
        </div>
      ) : (
        <p className="lead">Add facts to the brief first.</p>
      )}
    </>
  );
}

function DeleteLink({ id, run, busy, back }) {
  const [asking, setAsking] = useState(false);
  const remove = () =>
    run(async () => {
      await call('deleteBrief', { id });
      back();
    });
  return (
    <div className="row foot">
      {asking ? (
        <>
          <span>Delete this brief? Your Jira tasks stay.</span>
          <button className="link danger" disabled={busy} onClick={remove}>
            Yes, delete
          </button>
          <button className="link" onClick={() => setAsking(false)}>
            Cancel
          </button>
        </>
      ) : (
        <button className="link soft" onClick={() => setAsking(true)}>
          Delete this brief
        </button>
      )}
    </div>
  );
}

function HistoryTab({ log, ...rest }) {
  return (
    <>
      <h2>Who did what</h2>
      {log.map((l, i) => (
        <div className="line" key={i}>
          <span className="grow">
            <b>{l.who}</b> {l.text}
          </span>
          <span className="soft">
            {new Date(l.at).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })}
          </span>
        </div>
      ))}
      <DeleteLink {...rest} />
    </>
  );
}

const TABS = [
  ['check', 'To check'],
  ['brief', 'Facts'],
  ['tasks', 'Tasks'],
  ['history', 'History'],
];

export function Brief({ id, initial, fresh, back, startOwn }) {
  const [data, setData] = useState(initial ?? null);
  const [tab, setTab] = useState(fresh ? 'tasks' : 'check');
  const [checked, setChecked] = useState({}); // issueId -> the changes that were signed off here
  const [party, setParty] = useState(false);
  const [scanFirst, setScanFirst] = useState(Boolean(fresh)); // a new brief starts by looking for its tasks
  const { busy, error, run, fail, clear } = useRun();
  const load = useCallback(() => run(async () => setData(await call('view', { id }))), [id, run]);
  useEffect(() => {
    if (!initial) load();
  }, [load, initial]);

  // Stay up to date: every 30 seconds, and as soon as someone comes back to this tab.
  useEffect(() => {
    const quiet = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        setData(await call('view', { id }));
      } catch {
        /* the next try will tell */
      }
    };
    const timer = setInterval(quiet, REFRESH_EVERY);
    document.addEventListener('visibilitychange', quiet);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', quiet);
    };
  }, [id]);

  const before = useRef(null);
  useEffect(() => {
    if (!data) return undefined;
    const won = before.current === 'NOT_FINAL' && data.verdict === 'FINAL';
    before.current = data.verdict;
    if (!won) return undefined;
    setParty(true);
    const timer = setTimeout(() => setParty(false), 3200);
    return () => clearTimeout(timer);
  }, [data?.verdict]);

  if (!data) {
    return (
      <Dossier mood="orange">
        <ErrorBar error={error} clear={back} />
        {error ? (
          <>
            <button className="oval" onClick={back}>
              ← All briefs
            </button>
            <DeleteLink id={id} run={run} busy={busy} back={back} />
          </>
        ) : (
          <p className="loading">Opening…</p>
        )}
      </Dossier>
    );
  }
  const { brief, tasks, verdict, log } = data;

  // The screen answers at once; the server confirms, and a refusal puts things back.
  const show = (issueId, stale) =>
    setData((d) => {
      const next = d.tasks.map((t) => (t.issueId === issueId ? { ...t, stale } : t));
      return {
        ...d,
        tasks: next,
        verdict: next.some((t) => t.stale.length) ? 'NOT_FINAL' : 'FINAL',
      };
    });
  const reload = async (e) => {
    fail(e.message);
    try {
      setData(await call('view', { id }));
    } catch {
      /* the message above is enough */
    }
  };
  const onCheck = async (task) => {
    clear();
    setChecked((c) => ({ ...c, [task.issueId]: task.stale }));
    show(task.issueId, []);
    try {
      await call('confirm', { id, issueId: task.issueId, seen: seenBy(task) });
    } catch (e) {
      setChecked(({ [task.issueId]: _, ...c }) => c);
      await reload(e);
    }
  };
  const onUndo = async (task) => {
    const previous = checked[task.issueId];
    clear();
    setChecked(({ [task.issueId]: _, ...c }) => c);
    show(task.issueId, previous);
    try {
      await call('undo', { id, issueId: task.issueId, previous });
    } catch (e) {
      await reload(e);
    }
  };
  const changePrice = () =>
    run(async () => {
      const next = await call('demoChange', { id });
      setChecked({});
      setData(next);
    });

  const late = tasks.filter((t) => t.stale.length).length;
  const shared = { brief, tasks, run, busy, setData };
  const tabs = (
    <nav className="tabs" aria-label="Brief">
      {TABS.map(([key, name]) => (
        <button
          key={key}
          aria-current={tab === key ? 'page' : undefined}
          onClick={() => {
            clear();
            setScanFirst(false);
            setTab(key);
            if (key === 'history') load();
          }}
        >
          {name}
          {key === 'check' && late > 0 && <b className="pip">{late}</b>}
        </button>
      ))}
    </nav>
  );
  return (
    <Dossier mood={MOOD[verdict]} tabs={tabs} party={party}>
      <ErrorBar error={error} clear={clear} />
      <div className="row where">
        <button className="oval" onClick={back}>
          ← All briefs
        </button>
        <b>{brief.name}</b>
      </div>
      {tab === 'check' && (
        <CheckTab
          {...shared}
          {...{ verdict, log, checked, onCheck, onUndo, changePrice }}
          goBrief={() => setTab('brief')}
          leave={startOwn}
          goTasks={() => {
            setScanFirst(true);
            setTab('tasks');
          }}
        />
      )}
      {tab === 'brief' && <BriefTab {...shared} />}
      {tab === 'tasks' && (
        <TasksTab {...shared} scanFirst={scanFirst} goVerdict={() => setTab('check')} />
      )}
      {tab === 'history' && <HistoryTab {...{ log, id, run, busy, back }} />}
    </Dossier>
  );
}
