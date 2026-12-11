import test from 'node:test';
import assert from 'node:assert/strict';
import {
  factsFromAdf,
  outdated,
  pageIdFromUrl,
  says,
  staleFacts,
  suggestFacts,
  toFacts,
  verdict,
} from '../src/core.js';
import { createService } from '../src/service.js';
import { createFake } from '../preview/fake.js';

const setup = async (options) => {
  const fake = createFake(options);
  const app = createService(fake);
  const id = await app.demo({ projectId: '1' });
  return { fake, app, id };
};
const seen = (t) => Object.fromEntries(t.stale.map((s) => [s.id, s.to]));
const reds = (v) => v.tasks.filter((t) => t.stale.length).map((t) => t.summary);

test('reads a Confluence table, skips the heading, keeps vertical headers', () => {
  const p = (type, text) => ({
    type,
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  });
  const row = (...content) => ({ type: 'tableRow', content });
  const doc = {
    type: 'doc',
    content: [
      {
        type: 'table',
        content: [
          row(p('tableHeader', 'Fact'), p('tableHeader', 'Value')),
          row(p('tableHeader', 'Price'), p('tableCell', ' $49 ')),
          row(p('tableCell', ''), p('tableCell', 'ignored')),
        ],
      },
    ],
  };
  assert.deepEqual(factsFromAdf(doc), [{ id: 'price', name: 'Price', value: '$49' }]);
  assert.deepEqual(factsFromAdf({}), []);
});

test('numbers duplicate facts', () => {
  assert.deepEqual(
    toFacts([
      { name: 'A', value: 1 },
      { name: 'a', value: 2 },
    ]).map((f) => f.id),
    ['a', 'a (2)'],
  );
});

test('reads page links', () => {
  assert.equal(pageIdFromUrl('https://x.atlassian.net/wiki/spaces/A/pages/123/Title'), '123');
  assert.equal(pageIdFromUrl('https://x.atlassian.net/wiki/pages/viewpage.action?pageId=45'), '45');
  assert.equal(pageIdFromUrl('hello'), null);
});

test('a removed fact is stale', () =>
  assert.equal(staleFacts({ a: { name: 'A', value: '1' } }, [])[0].to, null));
test('nothing linked is never FINAL', () => assert.equal(verdict([]), 'EMPTY'));

for (const confluenceOn of [true, false]) {
  test(`full story, Confluence ${confluenceOn ? 'on' : 'off'}`, async () => {
    const { app, id } = await setup({ confluenceOn });
    let v = await app.view({ id });
    assert.equal(v.verdict, 'FINAL');
    assert.equal(Boolean(v.brief.pageId), confluenceOn);
    v = await app.demoChange({ id });
    assert.equal(v.verdict, 'NOT_FINAL');
    assert.deepEqual(reds(v), ['Launch video', 'Billboard poster', 'Social post']);
    for (const t of v.tasks.filter((x) => x.stale.length))
      v = await app.confirm({ id, issueId: t.issueId, seen: seen(t) });
    assert.equal(v.verdict, 'FINAL');
    assert.equal(v.log.length > 5, true);
  });
}

test('undoing the change makes everything final again', async () => {
  const { app, id } = await setup();
  await app.demoChange({ id });
  assert.equal((await app.demoChange({ id })).verdict, 'FINAL');
});

test('cannot sign off a value nobody looked at', async () => {
  const { app, id } = await setup({ confluenceOn: false });
  const v = await app.demoChange({ id });
  const t = v.tasks[0];
  await app.setFacts({
    id,
    facts: v.brief.facts.map((f) => (f.id === 'price' ? { ...f, value: '$99' } : f)),
  });
  await assert.rejects(app.confirm({ id, issueId: t.issueId, seen: seen(t) }), /changed again/);
});

test('editing the linked facts does not hide a pending change', async () => {
  const { app, id } = await setup();
  const v = await app.demoChange({ id });
  const after = await app.setUses({
    id,
    issueId: v.tasks[0].issueId,
    factIds: ['price', 'offer ends'],
  });
  assert.equal(after.tasks[0].stale.length, 1);
});

test('people without access see nothing, readers cannot write', async () => {
  const { app, id, fake } = await setup();
  fake.state.canEdit = false;
  await assert.rejects(app.demoChange({ id }), /permission/);
  await assert.rejects(app.deleteBrief({ id }), /permission/);
  fake.state.canBrowse = false;
  await assert.rejects(app.view({ id }), /access/);
  assert.equal((await app.home()).briefs.length, 0);
});

test('a Confluence event updates the brief', async () => {
  const { app, id, fake } = await setup();
  const [pageId, page] = [...fake.state.pages][0];
  page.value = page.value.replace('Run further.', 'Run faster.');
  page.version += 1;
  await app.pageChanged(pageId);
  assert.equal(fake.data.get(`brief:${id}`).facts[1].value, 'Run faster.');
});

test('a late event cannot undo a newer version', async () => {
  const { app, id, fake } = await setup();
  await app.demoChange({ id });
  const [pageId, page] = [...fake.state.pages][0];
  page.value = page.value.replace('$59', '$49');
  page.version = 1;
  await app.pageChanged(pageId);
  assert.equal(fake.data.get(`brief:${id}`).facts[0].value, '$59');
});

test('the Rovo answers', async () => {
  const { app, id } = await setup();
  const { impact } = await app.askImpact({ fact: 'Tagline' });
  assert.deepEqual(
    impact[0].tasksToReviewIfItChanges.map((t) => t.summary),
    ['Launch video', 'Launch email'],
  );
  await app.demoChange({ id });
  const { briefs } = await app.askVerdict({});
  assert.equal(briefs[0].verdict, 'NOT_FINAL');
  assert.equal(briefs[0].tasksToReview.length, 3);
});

test('deleting leaves no data behind', async () => {
  const { app, id, fake } = await setup();
  await app.deleteBrief({ id });
  assert.deepEqual([...fake.data.entries()], [['briefs', []]]);
});

test('undo brings the pending change back, and nothing else', async () => {
  const { app, id } = await setup();
  const t = (await app.demoChange({ id })).tasks[0];
  assert.equal(
    (await app.confirm({ id, issueId: t.issueId, seen: seen(t) })).tasks[0].stale.length,
    0,
  );
  const after = (await app.undo({ id, issueId: t.issueId, previous: t.stale })).tasks[0];
  assert.deepEqual(after.stale, t.stale);
});

test('undo can never sign a task off', async () => {
  const { app, id } = await setup();
  const t = (await app.demoChange({ id })).tasks[0];
  const after = await app.undo({
    id,
    issueId: t.issueId,
    previous: [{ id: 'price', name: 'Price', from: '$59' }],
  });
  assert.equal(after.tasks[0].stale.length, 1);
});

test('suggests the facts a task mentions', () => {
  const facts = toFacts([
    { name: 'Price', value: '$49' },
    { name: 'Tagline', value: 'Run further.' },
    { name: 'Offer ends', value: 'January 31' },
  ]);
  assert.deepEqual(suggestFacts('Poster with the $49 offer, "Run further."', facts), [
    'price',
    'tagline',
  ]);
  assert.deepEqual(suggestFacts('Priceless', facts), []);
});

test('finds a value only when it is really written', () => {
  assert.equal(says('Only $49!', '$49'), true);
  assert.equal(says('Only $49.99', '$49'), false);
  assert.equal(says('Only $490', '$49'), false);
  assert.equal(says('say (“Run further.”) loud', 'Run further.'), true);
});

test('spots old values in a draft', () => {
  const facts = [{ id: 'price', name: 'Price', value: '$59' }];
  assert.deepEqual(outdated('Now $49', facts, { price: ['$49'] }), [
    { fact: 'Price', says: '$49', shouldSay: '$59' },
  ]);
  assert.deepEqual(outdated('Now $59', facts, { price: ['$59', '$49'] }), []);
});

test('a done task can become wrong, and the proof is shown', async () => {
  const { app, id } = await setup();
  const poster = (await app.demoChange({ id })).tasks.find((t) => t.summary === 'Billboard poster');
  assert.equal(poster.done, true);
  assert.equal(poster.stale[0].written, true);
  const answer = await app.askText({ text: 'New sneakers, only $49.' });
  assert.equal(answer.result, 'OUTDATED');
  assert.equal(
    (await app.askText({ text: 'New sneakers, only $59.' })).result,
    'NO_OLD_VALUE_FOUND',
  );
});

test('comments once per change, and stays quiet when asked', async () => {
  const { app, fake, id } = await setup();
  await app.demoChange({ id });
  await app.pageChanged('900');
  await app.pageChanged('900');
  assert.equal(fake.state.comments.length, 3);
  assert.match(fake.state.comments[1].text, /Price was \$49, now \$59.*marked done/);
  await app.setQuiet({ id, quiet: true });
  await app.demoChange({ id });
  await app.demoChange({ id });
  await app.pageChanged('900');
  assert.equal(fake.state.comments.length, 3);
});

test('a brief without Confluence comments too', async () => {
  const { app, fake, id } = await setup({ confluenceOn: false });
  await app.demoChange({ id });
  assert.equal(fake.state.comments.length, 3);
});

test('finds and links the tasks that mention the facts', async () => {
  const { app, id } = await setup();
  for (const t of (await app.view({ id })).tasks) await app.removeTask({ id, issueId: t.issueId });
  assert.equal((await app.view({ id })).verdict, 'EMPTY');
  const found = await app.scan({ id });
  assert.equal(found.length, 4);
  const v = await app.linkMany({
    id,
    links: found.map((f) => ({ issueId: f.issueId, factIds: f.suggested })),
  });
  assert.equal(v.tasks.length, 4);
  assert.equal(v.verdict, 'FINAL');
  assert.deepEqual(await app.scan({ id }), []);
});

test('stores no name, and still shows who did what', async () => {
  const { app, fake, id } = await setup();
  await app.demoChange({ id });
  const v = await app.view({ id });
  assert.equal(
    v.log.every((l) => l.who === 'Alex Kim'),
    true,
  );
  assert.equal(JSON.stringify([...fake.data]).includes('Alex'), false);
});

test('a task that already shows an old price starts out wrong', async () => {
  const { app, id } = await setup({ confluenceOn: false });
  const poster = (await app.demoChange({ id })).tasks.find((t) => t.summary === 'Billboard poster');
  await app.removeTask({ id, issueId: poster.issueId });
  const [found] = await app.scan({ id });
  assert.equal(found.suggested.includes('price'), true);
  const v = await app.linkMany({
    id,
    links: [{ issueId: found.issueId, factIds: found.suggested }],
  });
  const again = v.tasks.find((t) => t.issueId === poster.issueId);
  assert.deepEqual(
    again.stale.map((s) => [s.id, s.from, s.to]),
    [['price', '$49', '$59']],
  );
});

test('offers the Confluence pages that hold facts, and no page twice', async () => {
  const { app, id } = await setup();
  assert.deepEqual(await app.factPages(), []);
  await app.deleteBrief({ id });
  const [page] = await app.factPages();
  assert.deepEqual(page.facts, ['Price', 'Tagline', 'Offer ends']);
  assert.equal(typeof (await app.createBrief({ projectId: '1', pageUrl: page.url })), 'string');
});

test('without Confluence there is simply no page to offer', async () => {
  const { app } = await setup({ confluenceOn: false });
  assert.deepEqual(await app.factPages(), []);
});
