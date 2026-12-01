import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { createAgentConnection } from '../dist/onboarding.js';
import { DEFAULT_COLLECTION_RULES } from '../dist/collection.js';

test('a source review defers automatic reads but Sync now collects new records inside the dialog', { timeout: 3000 }, async t => {
  const dialog = { open: false, querySelectorAll: () => [] };
  const document = Object.assign(new EventTarget(), {
    hidden: false,
    querySelector: selector => selector === '#sources-dialog' ? dialog : null
  });
  globalThis.document = document;
  globalThis.window = new EventTarget();

  const feed = {
    schema: 'signal.agent.v1',
    agent: { name: 'Northstar Care', runtime: 'local-rules' },
    runs: [{ id: 'order-lookup', agent: 'Northstar Care', timestamp: '2026-12-01T10:00:00Z', status: 'success' }]
  };
  let reads = 0, startRead, finishRead;
  const started = new Promise(resolve => { startRead = resolve; });
  const pending = new Promise(resolve => { finishRead = resolve; });
  t.mock.method(globalThis, 'fetch', async () => {
    if (++reads === 1) {
      startRead();
      await pending;
    }
    return Response.json(feed);
  });

  let runs = [], panelRefreshes = 0;
  const manager = createAgentConnection({
    initial: { endpoint: 'https://agent.example/captures', name: 'Northstar Care', runtime: 'local-rules' },
    escape: String,
    getRuns: () => runs,
    getRules: () => DEFAULT_COLLECTION_RULES,
    onData: incoming => { runs = incoming; },
    onSave() {},
    onSources: () => { panelRefreshes++; }
  });
  t.after(() => {
    manager.disconnect({ persist: false });
    delete globalThis.document;
    delete globalThis.window;
  });

  await started;
  dialog.open = true;
  finishRead();
  await nextTurn();
  assert.equal(runs.length, 0, 'a poll already in flight must respect a newly opened review');
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(reads, 1, 'opening a tab with its dialog up must not start background collection');

  assert.equal(manager.handleAction('sync-agent'), true);
  await nextTurn();
  assert.equal(reads, 2);
  assert.deepEqual(runs.map(run => run.originalId), ['order-lookup']);
  assert.equal(panelRefreshes, 1);
  assert.equal(dialog.open, true);
});
