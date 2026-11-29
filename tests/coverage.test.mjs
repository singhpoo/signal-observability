import test from 'node:test';
import assert from 'node:assert/strict';
import { assessCoverage } from '../dist/coverage.js';

const run = (overrides = {}) => ({ agent: 'Agent A', source: 'imported', timestamp: '2026-11-29T18:00:00Z', status: 'success', duration: 0, tokens: 0, cost: 0, transcript: [{ role: 'user', content: 'A captured message' }], spans: [{ type: 'tool', input: '{}', output: 'ok' }], ...overrides });
const alert = (overrides = {}) => ({ id: 'alert-a', name: 'Errors', agent: 'all', enabled: true, source: 'all', ...overrides });
const rule = (overrides = {}) => ({ id: 'collection-all', agent: 'all', enabled: true, collectMessages: true, collectTools: true, sampleSuccessPercent: 100, ...overrides });
const options = (overrides = {}) => ({ agents: ['Agent A'], alerts: [alert()], collectionRules: [rule()], ...overrides });

test('known zero measurements count as covered while unknown core evidence is partial', () => {
  const [covered] = assessCoverage([run()], options()).agents;
  assert.equal(covered.status, 'covered');
  assert.deepEqual(covered.coverage.timing, { captured: 1, total: 1, percent: 100 });
  const [partial] = assessCoverage([run({ status: 'unknown', duration: null, tokens: null, cost: null, transcript: [] })], options()).agents;
  assert.equal(partial.status, 'partial');
  assert.equal(partial.coverage.outcomes.captured, 0);
  assert.ok(partial.gaps.some(gap => gap.key === 'messages'));
  assert.ok(partial.gaps.some(gap => gap.key === 'cost'));
});

test('optional token and cost gaps alone do not downgrade core coverage', () => {
  const [agent] = assessCoverage([run({ tokens: null, cost: null, spans: [] })], options()).agents;
  assert.equal(agent.status, 'covered');
  assert.equal(agent.coverage.toolOutputs.percent, null);
  assert.equal(agent.coverage.toolOutputs.total, 0);
  assert.deepEqual(agent.gaps.map(gap => gap.key), ['tokens', 'cost']);
});

test('configured agents with no data stay visible alongside imported agent identities', () => {
  const result = assessCoverage([run({ agent: 'Imported agent' })], options({ agents: [{ name: 'Agent A' }, 'Agent B'] }));
  assert.deepEqual(result.agents.map(agent => agent.name), ['Agent A', 'Agent B', 'Imported agent']);
  assert.equal(result.summary.totalAgents, 3);
  assert.equal(result.summary.noData, 2);
  assert.equal(result.agents[0].lastSeen, null);
  assert.equal(result.agents[0].coverage.messages.percent, null);
  assert.equal(assessCoverage([]).summary.totalAgents, 4);
});

test('enabled alert coverage respects agent and data-source scopes', () => {
  const result = assessCoverage([run()], options({ alerts: [alert({ agent: 'Another agent' }), alert({ id: 'disabled', enabled: false }), alert({ id: 'demo', source: 'mock' })] }));
  assert.equal(result.agents[0].alertRules, 0);
  assert.equal(result.agents[0].status, 'partial');
  assert.equal(result.summary.withAlerts, 0);
  const mixed = assessCoverage([run(), run({ source: 'mock' })], options({ alerts: [alert({ source: 'mock' })] })).agents[0];
  assert.equal(mixed.alertRules, 1);
  assert.ok(mixed.gaps.some(gap => gap.key === 'alert-scope'));
  assert.deepEqual(mixed.sources, { chat: 0, demo: 1, imported: 1 });
});

test('the last enabled exact-agent collection policy overrides a global policy', () => {
  const [agent] = assessCoverage([run()], options({ collectionRules: [rule(), rule({ id: 'agent-policy', agent: 'Agent A', collectTools: false }), rule({ id: 'disabled-policy', agent: 'Agent A', enabled: false })] })).agents;
  assert.equal(agent.collectionRule, true);
  assert.equal(agent.collectionRuleId, 'agent-policy');
  assert.equal(agent.status, 'partial');
  assert.ok(agent.gaps.some(gap => gap.key === 'tool-policy'));
  const noRule = assessCoverage([run()], options({ collectionRules: [rule({ agent: 'Another agent' })] })).agents[0];
  assert.equal(noRule.collectionRule, false);
});

test('missing tool outputs rely on captured calls and explicit capture markers', () => {
  for (const span of [{ type: 'tool', output: '' }, { type: 'tool', output: 'placeholder', outputCaptured: false }]) {
    const [agent] = assessCoverage([run({ spans: [span] })], options()).agents;
    assert.equal(agent.coverage.toolOutputs.captured, 0);
    assert.ok(agent.gaps.some(gap => gap.key === 'toolOutputs'));
  }
  const report = assessCoverage([run({ source: 'imported', synthetic: true })], options());
  assert.equal(report.agents[0].sources.demo, 1);
  assert.equal(report.agents[0].lastSeen, '2026-11-29T18:00:00.000Z');
  assert.ok(report.notes.some(note => /sample evidence/.test(note)));
  assert.ok(report.notes.some(note => /does not verify collector connectivity or alert delivery/.test(note)));
});
