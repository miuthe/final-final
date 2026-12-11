// Pure logic: no Forge, no network. Everything here is unit-tested.

const clean = (text) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();

/** A fact keeps its identity through its name: "Price" and " price " are the same fact. */
export const factId = (name) => clean(name).toLowerCase();

/** Flattens an Atlassian Document Format node to plain text. */
export function adfText(node) {
  if (!node) return '';
  switch (node.type) {
    case 'text':
      return node.text ?? '';
    case 'hardBreak':
      return ' ';
    case 'status':
    case 'mention':
      return node.attrs?.text ?? '';
    case 'emoji':
      return node.attrs?.text ?? node.attrs?.shortName ?? '';
    case 'inlineCard':
      return node.attrs?.url ?? '';
    case 'date': {
      const day = new Date(Number(node.attrs?.timestamp));
      return Number.isNaN(day.getTime()) ? '' : day.toISOString().slice(0, 10);
    }
    default: {
      const isBlockList = [
        'doc',
        'tableCell',
        'tableHeader',
        'bulletList',
        'orderedList',
        'listItem',
      ].includes(node.type);
      return (node.content ?? []).map(adfText).join(isBlockList ? ' ' : '');
    }
  }
}

/** Turns raw {name, value} rows into facts: trimmed, unnamed rows dropped, duplicates numbered. */
export function toFacts(rows) {
  const seen = new Set();
  const facts = [];
  for (const row of rows) {
    const base = clean(row.name).slice(0, 80);
    if (!base) continue;
    let name = base;
    for (let n = 2; seen.has(factId(name)); n += 1) name = `${base} (${n})`;
    seen.add(factId(name));
    facts.push({ id: factId(name), name, value: clean(row.value).slice(0, 500) });
  }
  return facts.slice(0, 50);
}

/** Reads every two-column row of every table on a Confluence page. */
export function factsFromAdf(doc) {
  const rows = [];
  const visit = (node) => {
    if (node?.type === 'tableRow') {
      const cells = node.content ?? [];
      const isHeading = cells.every((cell) => cell.type === 'tableHeader');
      if (!isHeading && cells.length >= 2)
        rows.push({ name: adfText(cells[0]), value: adfText(cells[1]) });
      return;
    }
    (node?.content ?? []).forEach(visit);
  };
  visit(doc);
  return toFacts(rows);
}

/** Which facts has this task not caught up with? `uses` maps a fact id to the value last signed off. */
export function staleFacts(uses, facts) {
  return Object.entries(uses ?? {}).flatMap(([id, signed]) => {
    const fact = facts.find((f) => f.id === id);
    if (fact && fact.value === signed.value) return [];
    return [
      {
        id,
        name: fact?.name ?? signed.name ?? id,
        from: signed.value,
        to: fact ? fact.value : null,
      },
    ];
  });
}

/** EMPTY: nothing to judge yet. NOT_FINAL: someone must look. FINAL: everything is signed off. */
export function verdict(tasks) {
  const linked = tasks.filter((t) => Object.keys(t.uses).length > 0);
  if (!linked.length) return 'EMPTY';
  return linked.some((t) => t.stale.length) ? 'NOT_FINAL' : 'FINAL';
}

/** What changed between two versions of a brief. */
export function diffFacts(before, after) {
  const changes = [];
  for (const fact of after) {
    const old = before.find((f) => f.id === fact.id);
    if (!old) changes.push({ name: fact.name, from: null, to: fact.value });
    else if (old.value !== fact.value)
      changes.push({ name: fact.name, from: old.value, to: fact.value });
  }
  for (const old of before) {
    if (!after.some((f) => f.id === old.id))
      changes.push({ name: old.name, from: old.value, to: null });
  }
  return changes;
}

export function pageIdFromUrl(url) {
  return (
    String(url ?? '').match(/\/pages\/(?:edit-v2\/)?(\d+)/)?.[1] ??
    String(url ?? '').match(/[?&]pageId=(\d+)/)?.[1] ??
    null
  );
}

// Drops quotes, brackets and end punctuation, but keeps "$49.99" and "10:30" whole.
const searchable = (text) =>
  clean(
    clean(text)
      .toLowerCase()
      .replace(/[()"“”]/g, ' ')
      .replace(/[.,;:!?]+(?=\s|$)/g, ' '),
  );

/** Is this value written, as a whole word, in this text? */
export function says(text, value) {
  const needle = searchable(value);
  return needle.length > 1 && ` ${searchable(text)} `.includes(` ${needle} `);
}

/** Facts a task most likely relies on: their name or value is written in the task. */
export function suggestFacts(text, facts) {
  return facts.filter((f) => says(text, f.name) || says(text, f.value)).map((f) => f.id);
}

/** Old values of a fact that this text still uses. `past` maps a fact id to the values it used to have. */
export function outdated(text, facts, past = {}) {
  return facts.flatMap((f) =>
    (past[f.id] ?? [])
      .filter((old) => factId(old) !== factId(f.value) && says(text, old))
      .map((old) => ({ fact: f.name, says: old, shouldSay: f.value })),
  );
}
