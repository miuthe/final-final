// The app itself. It receives its tools (storage, Jira, Confluence) from the caller,
// so the same code runs on Forge and in the tests.
import {
  adfText,
  diffFacts,
  factId,
  factsFromAdf,
  outdated,
  pageIdFromUrl,
  says,
  staleFacts,
  suggestFacts,
  toFacts,
  verdict,
} from './core.js';

/** An error whose message is written for the person using the app. */
export class UserError extends Error {}

const MAX_TASKS = 100;
const DEMO_FACTS = [
  { name: 'Price', value: '$49' },
  { name: 'Tagline', value: 'Run further.' },
  { name: 'Offer ends', value: 'January 31' },
];
const DEMO_TASKS = [
  {
    summary: 'Launch video',
    uses: ['price', 'tagline'],
    text: 'Thirty seconds. The end card says: Run further. Now $49.',
  },
  {
    summary: 'Billboard poster',
    uses: ['price', 'offer ends'],
    text: 'Huge shoe, huge $49. Small print: until January 31.',
    done: true,
  },
  { summary: 'Social post', uses: ['price'], text: 'Caption: new sneakers, $49, link in bio.' },
  { summary: 'Launch email', uses: ['tagline'], text: 'Subject line: Run further.', done: true },
];

const doc = (...content) => ({
  type: 'doc',
  version: 1,
  content: [{ type: 'paragraph', content }],
});
const textOf = (issue) => `${issue.fields.summary} ${adfText(issue.fields.description)}`;
const text = (t) => ({ type: 'text', text: t });

/** `bot` calls Jira as the app itself, to post comments. */
export function createService({
  store,
  jira,
  confluence,
  bot = null,
  now = () => new Date().toISOString(),
  newId,
}) {
  const enc = encodeURIComponent;

  // ---- storage -----------------------------------------------------------
  const briefKey = (id) => `brief:${id}`;
  const taskListKey = (id) => `tasks:${id}`;
  const taskKey = (id, issueId) => `task:${id}:${issueId}`;
  const logKey = (id) => `log:${id}`;
  const issueKey = (issueId) => `issue:${issueId}`;
  const pageKey = (pageId) => `page:${pageId}`;
  const toldKey = (id, issueId) => `told:${id}:${issueId}`;
  const list = async (key) => (await store.get(key)) ?? [];

  // The history keeps account ids, never names: names are looked up when someone reads it.
  async function log(briefId, by, ...texts) {
    if (!texts.length) return;
    const entries = await list(logKey(briefId));
    await store.set(
      logKey(briefId),
      [...texts.map((t) => ({ at: now(), by, text: t })).reverse(), ...entries].slice(0, 60),
    );
  }

  async function me() {
    try {
      return (await jira('GET', '/rest/api/3/myself')).accountId ?? null;
    } catch {
      return null;
    }
  }

  async function history(briefId) {
    const entries = await list(logKey(briefId));
    const ids = [...new Set(entries.map((e) => e.by).filter(Boolean))].slice(0, 50);
    let names = new Map();
    if (ids.length) {
      try {
        const found = await jira(
          'GET',
          `/rest/api/3/user/bulk?maxResults=50&${ids.map((i) => `accountId=${enc(i)}`).join('&')}`,
        );
        names = new Map((found.values ?? []).map((u) => [u.accountId, u.displayName]));
      } catch {
        /* the history is still useful without names */
      }
    }
    return entries.map(({ at, by, text: t }) => ({ at, who: names.get(by) ?? 'Someone', text: t }));
  }

  // ---- access ------------------------------------------------------------
  // Storage belongs to the app, so every read is checked against what the user may see in Jira
  // and, for a Confluence brief, on the page itself.
  async function openBrief(id) {
    const brief = await store.get(briefKey(id));
    if (!brief) throw new UserError('This brief no longer exists.');
    try {
      await jira('GET', `/rest/api/3/project/${enc(brief.projectId)}`);
    } catch (e) {
      if (e.status === 404 || e.status === 403 || e.status === 401)
        throw new UserError("You don't have access to this brief's project.");
      throw e;
    }
    return brief;
  }

  async function mustEdit(brief) {
    const { permissions } = await jira(
      'GET',
      `/rest/api/3/mypermissions?permissions=EDIT_ISSUES&projectId=${enc(brief.projectId)}`,
    );
    if (!permissions?.EDIT_ISSUES?.havePermission)
      throw new UserError('You need permission to edit issues in this project.');
  }

  async function readPage(pageId) {
    try {
      const page = await confluence(
        'GET',
        `/wiki/api/v2/pages/${enc(pageId)}?body-format=atlas_doc_format`,
      );
      return {
        title: page.title,
        version: page.version?.number ?? 0,
        authorId: page.version?.authorId,
        facts: factsFromAdf(JSON.parse(page.body?.atlas_doc_format?.value || '{}')),
      };
    } catch (e) {
      if ([401, 403, 404].includes(e.status))
        throw new UserError(
          "Can't read the Confluence page. Check that it still exists and that you can open it.",
        );
      throw e;
    }
  }

  async function saveFacts(brief, facts, who) {
    const changes = diffFacts(brief.facts, facts);
    if (!changes.length) return brief;
    const past = { ...brief.past };
    for (const c of changes) {
      if (!c.from) continue;
      const key = factId(c.name);
      past[key] = [c.from, ...(past[key] ?? []).filter((v) => v !== c.from)].slice(0, 10);
    }
    const next = { ...brief, facts, past, updatedAt: now() };
    await store.set(briefKey(brief.id), next);
    await log(
      brief.id,
      who,
      ...changes.map((c) =>
        c.from === null
          ? `added “${c.name}”: ${c.to}`
          : c.to === null
            ? `removed “${c.name}”`
            : `changed “${c.name}”: ${c.from} → ${c.to}`,
      ),
    );
    return next;
  }

  async function sync(brief) {
    if (!brief.pageId) return brief;
    const page = await readPage(brief.pageId);
    if (page.version < (brief.pageVersion ?? 0)) return brief; // a late event must not undo a newer read
    if (!diffFacts(brief.facts, page.facts).length) return brief;
    return saveFacts({ ...brief, pageVersion: page.version }, page.facts, page.authorId ?? null);
  }

  // ---- reading -----------------------------------------------------------
  async function loadTasks(brief) {
    const ids = await list(taskListKey(brief.id));
    const stored = (await Promise.all(ids.map((i) => store.get(taskKey(brief.id, i))))).filter(
      Boolean,
    );
    let found = new Map();
    if (stored.length) {
      const res = await jira('POST', '/rest/api/3/issue/bulkfetch', {
        issueIdsOrKeys: stored.map((t) => t.issueId),
        fields: ['summary', 'status', 'assignee', 'description'],
      });
      found = new Map((res.issues ?? []).map((i) => [String(i.id), i]));
    }
    return stored.map((t) => {
      const issue = found.get(String(t.issueId));
      const written = `${issue?.fields?.summary ?? ''} ${adfText(issue?.fields?.description)}`;
      return {
        issueId: t.issueId,
        key: issue?.key ?? null,
        summary: issue?.fields?.summary ?? 'A task you cannot see (or that was deleted)',
        assignee: issue?.fields?.assignee?.displayName ?? null,
        done: issue?.fields?.status?.statusCategory?.key === 'done',
        uses: t.uses,
        // `written`: the task's own text still shows the old value.
        stale: staleFacts(t.uses, brief.facts).map((s) => ({
          ...s,
          written: says(written, s.from),
        })),
      };
    });
  }

  async function view(id) {
    const brief = await sync(await openBrief(id));
    const tasks = await loadTasks(brief);
    return { brief, tasks, verdict: verdict(tasks), log: await history(id) };
  }

  async function visibleBriefs() {
    const all = await Promise.all(
      (await list('briefs')).map(async (id) => {
        try {
          const brief = await openBrief(id);
          const tasks = await loadTasks(brief);
          return {
            id,
            name: brief.name,
            verdict: verdict(tasks),
            total: tasks.length,
            stale: tasks.filter((t) => t.stale.length).length,
          };
        } catch (e) {
          if (e instanceof UserError) return null;
          throw e;
        }
      }),
    );
    return all.filter(Boolean);
  }

  async function home() {
    const visible = await visibleBriefs();
    const projects =
      (await jira('GET', '/rest/api/3/project/search?maxResults=50&action=create')).values ?? [];
    // Regular projects first: service desks often demand extra fields on new tasks,
    // and Product Discovery does not show app panels on its ideas.
    const rank = { business: 0, software: 0, service_desk: 2 };
    const order = (p) => rank[p.projectTypeKey] ?? 1;
    projects.sort((a, b) => order(a) - order(b));
    // A single dossier opens straight away, so send it along.
    const only = visible.length === 1 ? await view(visible[0].id).catch(() => null) : null;
    return {
      briefs: visible,
      only,
      projects: projects.map((p) => ({ id: String(p.id), key: p.key, name: p.name })),
    };
  }

  // ---- writing -----------------------------------------------------------
  async function createBrief({ name, projectId, pageUrl, facts = [], demo = false }) {
    const project = await jira('GET', `/rest/api/3/project/${enc(projectId)}`).catch(() => {
      throw new UserError('Pick a Jira project first.');
    });
    const brief = {
      id: newId(),
      name: String(name ?? '')
        .trim()
        .slice(0, 80),
      projectId: String(project.id),
      projectKey: project.key,
      facts: toFacts(facts),
      pageId: null,
      pageUrl: null,
      pageVersion: 0,
      demo,
      updatedAt: now(),
    };
    await mustEdit(brief);
    if (pageUrl) {
      brief.pageId = pageIdFromUrl(pageUrl);
      if (!brief.pageId)
        throw new UserError(
          'That is not a Confluence page link. Open the page and copy the address from your browser.',
        );
      if (await store.get(pageKey(brief.pageId)))
        throw new UserError('This page already has a brief.');
      const page = await readPage(brief.pageId);
      if (!page.facts.length)
        throw new UserError(
          'No table found on that page. Add one with two columns: the fact, then its value.',
        );
      Object.assign(brief, {
        pageUrl: `/wiki/pages/viewpage.action?pageId=${brief.pageId}`,
        pageVersion: page.version,
        facts: page.facts,
        name: brief.name || page.title,
      });
    }
    if (!brief.name) throw new UserError('Give your brief a name.');
    await store.set(briefKey(brief.id), brief);
    if (brief.pageId) await store.set(pageKey(brief.pageId), brief.id);
    await store.set('briefs', [brief.id, ...(await list('briefs'))]);
    await log(brief.id, await me(), 'created this brief');
    return brief.id;
  }

  /** Recently edited Confluence pages that hold a fact table, so nobody has to paste a link. */
  async function factPages() {
    let pages;
    try {
      const path =
        '/wiki/api/v2/pages?sort=-modified-date&status=current&limit=25&body-format=atlas_doc_format';
      pages = (await confluence('GET', path)).results ?? [];
    } catch (e) {
      console.warn('No page list:', e.message);
      return [];
    }
    const found = [];
    for (const page of pages) {
      const facts = factsFromAdf(JSON.parse(page.body?.atlas_doc_format?.value || '{}'));
      if (!facts.length || (await store.get(pageKey(page.id)))) continue;
      const url = `/wiki/pages/viewpage.action?pageId=${page.id}`;
      found.push({ url, title: page.title, facts: facts.slice(0, 4).map((f) => f.name) });
      if (found.length === 5) break;
    }
    return found;
  }

  async function setFacts({ id, facts }) {
    const brief = await openBrief(id);
    await mustEdit(brief);
    if (brief.pageId) throw new UserError('These facts live in Confluence. Edit the page instead.');
    await announce(await saveFacts(brief, toFacts(facts), await me()));
    return view(id);
  }

  /** Links tasks to facts. `links` is a list of { issueId, factIds }. */
  async function link(brief, links) {
    const { id } = brief;
    const res = await jira('POST', '/rest/api/3/issue/bulkfetch', {
      issueIdsOrKeys: links.map((l) => String(l.issueId)),
      fields: ['project', 'summary', 'description'],
    });
    const found = new Map((res.issues ?? []).map((i) => [String(i.id), i]));
    const ids = await list(taskListKey(id));
    // A task written before the last change may still show an old value: it starts out wrong.
    const writtenValue = (issue, fact) => {
      const words = textOf(issue);
      return says(words, fact.value)
        ? fact.value
        : (outdated(words, [fact], brief.past)[0]?.says ?? fact.value);
    };
    const done = [];
    for (const { issueId, factIds } of links) {
      const realId = String(issueId);
      const issue = found.get(realId);
      if (!issue) throw new UserError('You cannot see that task.');
      if (String(issue.fields.project.id) !== brief.projectId)
        throw new UserError('That task belongs to another project.');
      const owner = await store.get(issueKey(realId));
      if (owner && owner !== id && (await store.get(briefKey(owner))))
        throw new UserError('That task already follows another brief.');
      const old = (await store.get(taskKey(id, realId)))?.uses ?? {};
      const uses = {};
      // A fact already followed keeps its signed-off value: re-saving must never hide a pending change.
      for (const f of brief.facts)
        if (factIds.includes(f.id))
          uses[f.id] = old[f.id] ?? { name: f.name, value: writtenValue(issue, f) };
      if (!Object.keys(uses).length) continue;
      if (!ids.includes(realId)) {
        if (ids.length >= MAX_TASKS)
          throw new UserError(`A brief can follow up to ${MAX_TASKS} tasks.`);
        ids.push(realId);
        await store.set(taskListKey(id), ids);
      }
      await store.set(taskKey(id, realId), { issueId: realId, uses });
      await store.set(issueKey(realId), id);
      done.push(
        `linked ${issue.key} to ${Object.values(uses)
          .map((u) => u.name)
          .join(', ')}`,
      );
    }
    await log(id, await me(), ...done);
  }

  async function setUses({ id, issueId, factIds }) {
    const brief = await openBrief(id);
    await mustEdit(brief);
    if (!brief.facts.some((f) => factIds.includes(f.id))) return removeTask({ id, issueId });
    await link(brief, [{ issueId, factIds }]);
    return view(id);
  }

  async function linkMany({ id, links }) {
    const brief = await openBrief(id);
    await mustEdit(brief);
    await link(brief, links.slice(0, 30));
    return view(id);
  }

  async function removeTask({ id, issueId }) {
    const brief = await openBrief(id);
    await mustEdit(brief);
    const ids = await list(taskListKey(id));
    if (ids.includes(String(issueId))) {
      await store.set(
        taskListKey(id),
        ids.filter((i) => i !== String(issueId)),
      );
      await store.delete(taskKey(id, issueId));
      await store.delete(issueKey(issueId));
      await store.delete(toldKey(id, issueId));
      await log(id, await me(), `unlinked task ${issueId}`);
    }
    return view(id);
  }

  /** Signs off the value the person was looking at, never a newer one. */
  async function confirm({ id, issueId, seen }) {
    const brief = await sync(await openBrief(id));
    await mustEdit(brief);
    const issue = await jira('GET', `/rest/api/3/issue/${enc(issueId)}?fields=summary`);
    const task = await store.get(taskKey(id, issueId));
    if (!task) throw new UserError('This task is no longer linked.');
    const stale = staleFacts(task.uses, brief.facts);
    if (stale.some((s) => !seen || seen[s.id] !== s.to))
      throw new UserError('The brief just changed again. Take another look.');
    for (const s of stale) {
      if (s.to === null) delete task.uses[s.id];
      else task.uses[s.id] = { name: s.name, value: s.to };
    }
    await store.set(taskKey(id, issueId), task);
    if (stale.length)
      await log(
        id,
        await me(),
        `checked ${issue.key} ${issue.fields.summary} (${stale.map((s) => `${s.name}: ${s.to ?? 'removed'}`).join(', ')})`,
      );
    return view(id);
  }

  /** Takes a sign-off back, to the values the task had before. */
  async function undo({ id, issueId, previous }) {
    const brief = await openBrief(id);
    await mustEdit(brief);
    const issue = await jira('GET', `/rest/api/3/issue/${enc(issueId)}?fields=summary`);
    const task = await store.get(taskKey(id, issueId));
    if (!task) throw new UserError('This task is no longer linked.');
    for (const { id: fact, name, from } of (previous ?? []).slice(0, 50)) {
      const current = brief.facts.find((f) => f.id === fact);
      // Skip facts unlinked meanwhile, and never let an undo mark a task as up to date.
      if (current && (!task.uses[fact] || current.value === from)) continue;
      task.uses[fact] = { name: String(name).slice(0, 80), value: String(from).slice(0, 500) };
    }
    await store.set(taskKey(id, issueId), task);
    await log(id, await me(), `reopened ${issue.key} ${issue.fields.summary}`);
    return view(id);
  }

  async function findIssues({ id, query }) {
    const brief = await openBrief(id);
    const words = String(query ?? '')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .trim();
    return search(brief, words ? ` AND summary ~ "${words}*"` : '', 20);
  }

  async function search(brief, filter, maxResults) {
    const taken = new Set(await list(taskListKey(brief.id)));
    const res = await jira('POST', '/rest/api/3/search/jql', {
      jql: `project = ${brief.projectId}${filter} ORDER BY created DESC`,
      maxResults,
      fields: ['summary', 'description'],
    });
    return (res.issues ?? [])
      .filter((i) => !taken.has(String(i.id)))
      .map((i) => ({
        issueId: String(i.id),
        key: i.key,
        summary: i.fields.summary,
        suggested: brief.facts
          .filter(
            (f) =>
              suggestFacts(textOf(i), [f]).length || outdated(textOf(i), [f], brief.past).length,
          )
          .map((f) => f.id),
      }));
  }

  /** Reads the project's recent tasks and proposes those that mention a fact. A person confirms. */
  async function scan({ id }) {
    const brief = await sync(await openBrief(id));
    const likely = (await search(brief, '', 100)).filter((i) => i.suggested.length);
    const free = await Promise.all(
      likely.map(async (i) => {
        const owner = await store.get(issueKey(i.issueId));
        return !owner || !(await store.get(briefKey(owner)));
      }),
    );
    return likely.filter((_, n) => free[n]).slice(0, 30);
  }

  async function deleteBrief({ id }) {
    const brief = await openBrief(id);
    await mustEdit(brief);
    await store.set(
      'briefs',
      (await list('briefs')).filter((b) => b !== id),
    );
    for (const issueId of await list(taskListKey(id))) {
      await store.delete(taskKey(id, issueId));
      await store.delete(issueKey(issueId));
      await store.delete(toldKey(id, issueId));
    }
    if (brief.pageId) await store.delete(pageKey(brief.pageId));
    await store.delete(taskListKey(id));
    await store.delete(logKey(id));
    await store.delete(briefKey(id));
    return true;
  }

  async function issueState({ issueId }) {
    const id = await store.get(issueKey(issueId));
    if (id && (await store.get(briefKey(id)))) {
      const v = await view(id);
      return {
        view: { ...v, log: [] },
        task: v.tasks.find((t) => t.issueId === String(issueId)) ?? null,
      };
    }
    const issue = await jira('GET', `/rest/api/3/issue/${enc(issueId)}?fields=project`);
    const choices = [];
    for (const b of await list('briefs')) {
      const brief = await store.get(briefKey(b));
      if (brief?.projectId !== String(issue.fields.project.id)) continue;
      try {
        const synced = await sync(await openBrief(b));
        choices.push({ id: b, name: synced.name, facts: synced.facts });
      } catch (e) {
        if (!(e instanceof UserError)) throw e;
      }
    }
    return { choices };
  }

  // ---- demo --------------------------------------------------------------
  async function createDemoPage(stamp) {
    const rows = DEMO_FACTS.map(
      (f) => `<tr><td><p>${f.name}</p></td><td><p>${f.value}</p></td></tr>`,
    ).join('');
    const value = `<p>Change a value in this table, then go back to Final Final in Jira.</p><table><tbody><tr><th><p>Fact</p></th><th><p>Value</p></th></tr>${rows}</tbody></table>`;
    try {
      const spaces =
        (await confluence('GET', '/wiki/api/v2/spaces?limit=10&status=current')).results ?? [];
      for (const space of spaces.slice(0, 4)) {
        try {
          const page = await confluence('POST', '/wiki/api/v2/pages', {
            spaceId: space.id,
            status: 'current',
            title: `Sneaker launch brief (demo ${stamp})`,
            body: { representation: 'storage', value },
          });
          return `/wiki/pages/viewpage.action?pageId=${page.id}`;
        } catch (e) {
          if (!e.status) throw e;
        } // no right to write here: try the next space
      }
    } catch (e) {
      console.warn('Demo falls back to facts kept in the app:', e.message);
    }
    return null;
  }

  async function createDemoTask(projectId, typeId, task) {
    const fields = {
      project: { id: String(projectId) },
      issuetype: { id: typeId },
      summary: task.summary,
    };
    const create = (more) => jira('POST', '/rest/api/3/issue', { fields: { ...fields, ...more } });
    const issue = await create({ description: doc(text(task.text)) }).catch((e) => {
      if (e.status !== 400) throw e;
      return create({}); // some projects hide the description
    });
    if (task.done) {
      try {
        const { transitions } = await jira('GET', `/rest/api/3/issue/${enc(issue.id)}/transitions`);
        const finish = transitions?.find((t) => t.to?.statusCategory?.key === 'done');
        if (finish)
          await jira('POST', `/rest/api/3/issue/${enc(issue.id)}/transitions`, {
            transition: { id: finish.id },
          });
      } catch (e) {
        console.warn('Demo task stays open:', e.message);
      }
    }
    return issue;
  }

  async function demo({ projectId }) {
    const types =
      (await jira('GET', `/rest/api/3/issue/createmeta/${enc(projectId)}/issuetypes`)).issueTypes ??
      [];
    const type =
      types.find((t) => t.name === 'Task') ??
      types.find((t) => !t.subtask && t.hierarchyLevel === 0) ??
      types.find((t) => !t.subtask);
    if (!type) throw new UserError('You cannot create tasks in this project. Pick another one.');
    const make = (task) => createDemoTask(projectId, type.id, task);
    let issues;
    try {
      const first = await make(DEMO_TASKS[0]); // alone first: a refusal must not leave stray tasks behind
      issues = [first, ...(await Promise.all(DEMO_TASKS.slice(1).map(make)))];
    } catch (e) {
      if (e.status === 400 || e.status === 403)
        throw new UserError(
          'This project asks for extra fields on new tasks. Try the demo in a blank project.',
        );
      throw e;
    }
    const stamp = now().slice(0, 16).replace('T', ' ').replace(':', '.');
    const pageUrl = await createDemoPage(stamp);
    const id = await createBrief({
      name: 'Sneaker launch',
      projectId,
      pageUrl,
      facts: pageUrl ? [] : DEMO_FACTS,
      demo: true,
    });
    await link(
      await store.get(briefKey(id)),
      issues.map((issue, n) => ({ issueId: issue.id, factIds: DEMO_TASKS[n].uses })),
    );
    return id;
  }

  /** The demo's "someone changes the price" button. */
  async function demoChange({ id }) {
    const brief = await openBrief(id);
    await mustEdit(brief);
    if (!brief.demo) throw new UserError('Only the demo can do that.');
    const next = brief.facts.find((f) => f.id === 'price')?.value === '$49' ? '$59' : '$49';
    if (!brief.pageId) {
      await announce(
        await saveFacts(
          brief,
          brief.facts.map((f) => (f.id === 'price' ? { ...f, value: next } : f)),
          await me(),
        ),
      );
    } else {
      const page = await confluence(
        'GET',
        `/wiki/api/v2/pages/${enc(brief.pageId)}?body-format=storage`,
      );
      const value = page.body.storage.value.replace(/\$(49|59)/, () => next);
      await confluence('PUT', `/wiki/api/v2/pages/${enc(brief.pageId)}`, {
        id: brief.pageId,
        status: 'current',
        title: page.title,
        body: { representation: 'storage', value },
        version: { number: page.version.number + 1 },
      });
    }
    return view(id);
  }

  // ---- telling people ------------------------------------------------------
  /** Comments once, as the app, on each task a change made wrong. */
  async function announce(brief) {
    if (!bot || brief.quiet) return;
    const late = [];
    for (const issueId of await list(taskListKey(brief.id))) {
      const task = await store.get(taskKey(brief.id, issueId));
      const stale = task ? staleFacts(task.uses, brief.facts) : [];
      const news = stale.map((s) => `${s.id}=${s.to}`).join('|');
      const told = (await store.get(toldKey(brief.id, issueId))) ?? '';
      if (news === told) continue;
      await store.set(toldKey(brief.id, issueId), news);
      if (stale.length) late.push({ issueId, stale });
    }
    if (!late.length) return;
    try {
      const res = await bot('POST', '/rest/api/3/issue/bulkfetch', {
        issueIdsOrKeys: late.map((l) => l.issueId),
        fields: ['assignee', 'status'],
      });
      const found = new Map((res.issues ?? []).map((i) => [String(i.id), i.fields]));
      await Promise.all(
        late.map(async ({ issueId, stale }) => {
          const fields = found.get(issueId);
          if (!fields) return;
          const changes = stale
            .map((s) => `${s.name} was ${s.from || 'empty'}, now ${s.to ?? 'removed'}.`)
            .join(' ');
          const done =
            fields.status?.statusCategory?.key === 'done'
              ? 'This task is marked done, but it may be wrong now. '
              : '';
          const who = fields.assignee?.accountId
            ? [{ type: 'mention', attrs: { id: fields.assignee.accountId } }, text(' ')]
            : [];
          await bot('POST', `/rest/api/3/issue/${enc(issueId)}/comment`, {
            body: doc(
              ...who,
              text(
                `${brief.name} changed. ${changes} ${done}Check it, then press “Mark checked” in the Final Final panel.`,
              ),
            ),
          }).catch((e) => console.warn('No comment:', e.message));
        }),
      );
    } catch (e) {
      console.warn('No comments:', e.message);
    }
  }

  async function setQuiet({ id, quiet }) {
    const brief = await openBrief(id);
    await mustEdit(brief);
    await store.set(briefKey(id), { ...brief, quiet: Boolean(quiet) });
    return view(id);
  }

  /** Confluence told us a page changed. */
  async function pageChanged(pageId) {
    const id = await store.get(pageKey(pageId));
    const brief = id && (await store.get(briefKey(id)));
    if (brief) await announce(await sync(brief));
  }

  // ---- Rovo and MCP ------------------------------------------------------
  const pickBriefs = async (name) => {
    const wanted = String(name ?? '')
      .trim()
      .toLowerCase();
    return (await visibleBriefs()).filter((b) => !wanted || b.name.toLowerCase().includes(wanted));
  };

  async function askVerdict({ brief: name }) {
    const out = [];
    for (const b of (await pickBriefs(name)).slice(0, 5)) {
      const v = await view(b.id);
      out.push({
        brief: v.brief.name,
        verdict: v.verdict,
        facts: v.brief.facts.map(({ name: n, value }) => ({ name: n, value })),
        tasksToReview: v.tasks
          .filter((t) => t.stale.length)
          .map((t) => ({
            key: t.key,
            summary: t.summary,
            assignee: t.assignee,
            alreadyDoneInJira: t.done,
            changes: t.stale.map(({ name: n, from, to }) => ({ fact: n, from, to })),
          })),
      });
    }
    return out.length ? { briefs: out } : { message: 'No matching brief.' };
  }

  /** Does a draft still use a value that has changed since? */
  async function askText({ text: draft, brief: name }) {
    const body = String(draft ?? '').slice(0, 20000);
    const out = [];
    for (const b of (await pickBriefs(name)).slice(0, 5)) {
      const { brief } = await view(b.id);
      out.push({
        brief: brief.name,
        outdated: outdated(body, brief.facts, brief.past),
        currentFacts: brief.facts.map(({ name: n, value }) => ({ name: n, value })),
      });
    }
    return out.length
      ? {
          result: out.some((o) => o.outdated.length) ? 'OUTDATED' : 'NO_OLD_VALUE_FOUND',
          briefs: out,
        }
      : { message: 'No matching brief.' };
  }

  async function askImpact({ fact, brief: name }) {
    const wanted = String(fact ?? '')
      .trim()
      .toLowerCase();
    const out = [];
    for (const b of (await pickBriefs(name)).slice(0, 5)) {
      const v = await view(b.id);
      for (const f of v.brief.facts.filter((x) => wanted && x.id.includes(wanted))) {
        out.push({
          brief: v.brief.name,
          fact: f.name,
          currentValue: f.value,
          tasksToReviewIfItChanges: v.tasks
            .filter((t) => t.uses[f.id])
            .map((t) => ({ key: t.key, summary: t.summary, assignee: t.assignee })),
        });
      }
    }
    return out.length ? { impact: out } : { message: 'No fact with that name.' };
  }

  return {
    home,
    view: ({ id }) => view(id),
    createBrief,
    factPages,
    setFacts,
    setUses,
    removeTask,
    confirm,
    undo,
    findIssues,
    deleteBrief,
    issueState,
    demo,
    demoChange,
    pageChanged,
    askVerdict,
    askImpact,
    askText,
    scan,
    linkMany,
    setQuiet,
  };
}
