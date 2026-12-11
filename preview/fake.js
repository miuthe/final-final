// A tiny fake Jira + Confluence, for the tests and the design preview.
export function createFake({ confluenceOn = true, canEdit = true } = {}) {
  const data = new Map();
  const state = {
    confluenceOn,
    canEdit,
    canBrowse: true,
    issues: [],
    comments: [],
    pages: new Map(),
  };
  const fail = (status) => {
    throw Object.assign(new Error(`HTTP ${status}`), { status });
  };
  const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const store = {
    get: async (k) => copy(data.get(k)),
    set: async (k, v) => {
      data.set(k, copy(v));
    },
    delete: async (k) => {
      data.delete(k);
    },
  };

  const jira = async (method, path, body) => {
    if (path.startsWith('/rest/api/3/myself'))
      return { accountId: 'alex', displayName: 'Alex Kim' };
    if (path.startsWith('/rest/api/3/user/bulk'))
      return { values: [{ accountId: 'alex', displayName: 'Alex Kim' }] };
    if (path.startsWith('/rest/api/3/project/search'))
      return { values: [{ id: '1', key: 'SHOE', name: 'Sneaker launch' }] };
    if (path.startsWith('/rest/api/3/project/'))
      return state.canBrowse ? { id: '1', key: 'SHOE' } : fail(404);
    if (path.startsWith('/rest/api/3/mypermissions'))
      return { permissions: { EDIT_ISSUES: { havePermission: state.canEdit } } };
    if (path.includes('/createmeta/'))
      return {
        issueTypes: [
          { id: '9', name: 'Epic', hierarchyLevel: 1 },
          { id: '7', name: 'Task', hierarchyLevel: 0 },
        ],
      };
    if (path === '/rest/api/3/issue/bulkfetch')
      return { issues: state.issues.filter((i) => body.issueIdsOrKeys.includes(i.id)) };
    if (path === '/rest/api/3/search/jql') return { issues: state.issues };
    if (method === 'POST' && path === '/rest/api/3/issue') {
      const n = state.issues.length + 1;
      const who = ['Sam Rivera', 'Priya Nair', 'Jo Martin', null][(n - 1) % 4];
      const issue = {
        id: String(100 + n),
        key: `SHOE-${n}`,
        fields: {
          summary: body.fields.summary,
          description: body.fields.description,
          project: { id: '1' },
          assignee: who && { displayName: who, accountId: who },
        },
      };
      state.issues.push(issue);
      return issue;
    }
    const move = path.match(/^\/rest\/api\/3\/issue\/([^/?]+)\/transitions$/);
    if (move) {
      if (method === 'GET')
        return { transitions: [{ id: '31', to: { statusCategory: { key: 'done' } } }] };
      state.issues.find((i) => i.id === move[1]).fields.status = {
        statusCategory: { key: 'done' },
      };
      return {};
    }
    if (method === 'POST' && path.endsWith('/comment')) {
      state.comments.push({
        issueId: path.split('/')[5],
        text: body.body.content[0].content.map((c) => c.text ?? '@').join(''),
      });
      return {};
    }
    const one = path.match(/^\/rest\/api\/3\/issue\/([^/?]+)/);
    if (one) return state.issues.find((i) => i.id === one[1] || i.key === one[1]) ?? fail(404);
    throw new Error(`Fake Jira does not know ${method} ${path}`);
  };

  const cellToAdf = ([, tag, text]) => ({
    type: tag === 'th' ? 'tableHeader' : 'tableCell',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  });
  const toAdf = (html) => ({
    type: 'doc',
    content: [
      {
        type: 'table',
        content: [...html.matchAll(/<tr>(.*?)<\/tr>/g)].map(([, row]) => ({
          type: 'tableRow',
          content: [...row.matchAll(/<(t[hd])><p>(.*?)<\/p>/g)].map(cellToAdf),
        })),
      },
    ],
  });

  const confluence = async (method, path, body) => {
    if (!state.confluenceOn) fail(403);
    if (path.startsWith('/wiki/api/v2/pages?')) {
      const body = (p) => ({ atlas_doc_format: { value: JSON.stringify(toAdf(p.value)) } });
      return {
        results: [...state.pages].map(([id, p]) => ({ id, title: p.title, body: body(p) })),
      };
    }
    if (path.includes('/spaces')) return { results: [{ id: '5' }] };
    if (method === 'POST') {
      const id = String(900 + state.pages.size);
      state.pages.set(id, { title: body.title, value: body.body.value, version: 1 });
      return { id };
    }
    const id = path.match(/pages\/(\d+)/)[1];
    const page = state.pages.get(id) ?? fail(404);
    if (method === 'PUT') {
      if (body.version.number !== page.version + 1) fail(409);
      Object.assign(page, { value: body.body.value, version: body.version.number });
      return {};
    }
    return {
      title: page.title,
      version: { number: page.version, authorId: 'alex' },
      body: {
        storage: { value: page.value },
        atlas_doc_format: { value: JSON.stringify(toAdf(page.value)) },
      },
    };
  };

  let n = 0;
  return { store, jira, bot: jira, confluence, state, data, newId: () => `b${(n += 1)}` };
}
