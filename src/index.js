// Connects the app to Forge.
import Resolver from '@forge/resolver';
import api, { assumeTrustedRoute } from '@forge/api';
import { kvs } from '@forge/kvs';
import { randomUUID } from 'node:crypto';
import { createService, UserError } from './service.js';

const store = {
  get: (k) => kvs.get(k),
  set: (k, v) => kvs.set(k, v),
  delete: (k) => kvs.delete(k),
};

// Every dynamic part of a path is encoded in service.js before it gets here.
const caller = (request) => async (method, path, body) => {
  const res = await request(assumeTrustedRoute(path), {
    method,
    headers: {
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) {
    const error = new Error(
      `${method} ${path.split('?')[0]} failed with ${res.status}: ${(await res.text()).slice(0, 300)}`,
    );
    error.status = res.status;
    throw error;
  }
  return res.status === 204 ? {} : res.json();
};

const serviceAs = (identity) =>
  createService({
    store,
    jira: caller((r, o) => identity.requestJira(r, o)),
    confluence: caller((r, o) => identity.requestConfluence(r, o)),
    bot: caller((r, o) => api.asApp().requestJira(r, o)),
    newId: () => randomUUID().slice(0, 8),
  });

const resolver = new Resolver();
const METHODS = [
  'home',
  'view',
  'createBrief',
  'factPages',
  'setFacts',
  'setUses',
  'removeTask',
  'confirm',
  'undo',
  'findIssues',
  'scan',
  'linkMany',
  'setQuiet',
  'deleteBrief',
  'issueState',
  'demo',
  'demoChange',
];
for (const name of METHODS) {
  resolver.define(name, async ({ payload }) => {
    try {
      return { ok: true, data: await serviceAs(api.asUser())[name](payload ?? {}) };
    } catch (e) {
      if (e instanceof UserError) return { ok: false, message: e.message };
      // Forge uses this error to show its own consent screen, so it must pass through.
      if (e?.constructor?.name === 'NeedsAuthenticationError') throw e;
      console.error(`${name}:`, e.message);
      return { ok: false, message: 'Something went wrong. Please try again.' };
    }
  });
}
export const handler = resolver.getDefinitions();

export async function onPageUpdated(event) {
  if (event?.content?.id) await serviceAs(api.asApp()).pageChanged(String(event.content.id));
}

export const getVerdict = (payload) => serviceAs(api.asUser()).askVerdict(payload ?? {});
export const checkText = (payload) => serviceAs(api.asUser()).askText(payload ?? {});
export const getImpact = (payload) => serviceAs(api.asUser()).askImpact(payload ?? {});
