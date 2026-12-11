// Replaces @forge/bridge in the design preview.
// Open preview/out/index.html, with ?screen=final, ?screen=not or ?screen=issue to jump ahead.
import { createService } from '../src/service.js';
import { createFake } from './fake.js';

const fake = createFake();
const service = createService(fake);
const screen = new URLSearchParams(location.search).get('screen');

const ready = (async () => {
  if (!screen) return;
  const id = await service.demo({ projectId: '1' });
  if (screen !== 'final') await service.demoChange({ id });
})();

export const view = {
  getContext: async () => {
    await ready;
    return { extension: screen === 'issue' ? { issue: { id: '101' } } : {} };
  },
};
export const router = { open: (url) => console.log('open', url) };
export async function invoke(name, payload) {
  await ready;
  try {
    return { ok: true, data: await service[name](payload ?? {}) };
  } catch (e) {
    return { ok: false, message: e.message };
  }
}

// ?click=Label,Label presses those buttons one after the other.
const clicks = (new URLSearchParams(location.search).get('click') ?? '').split(',').filter(Boolean);
const press = setInterval(() => {
  if (!clicks.length) {
    clearInterval(press);
    return;
  }
  const button = [...document.querySelectorAll('button')].find(
    (b) => b.textContent.includes(clicks[0]) && !b.disabled,
  );
  if (button) {
    clicks.shift();
    button.click();
  }
}, 150);
