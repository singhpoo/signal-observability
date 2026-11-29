import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectDataset, summarizeImport } from '../dist/health.js';

const run = (id, overrides = {}) => ({ id, agent: 'Test agent', source: 'imported', timestamp: '2026-11-29T18:00:00Z', status: 'unknown', duration: null, cost: null, tokens: null, transcript: [], spans: [], ...overrides });

test('coverage distinguishes missing telemetry from measured zero and unknown outcomes', () => {
  const report = inspectDataset([run('missing'), run('zero', { duration: 0, cost: 0, tokens: 0, status: 'success' })]);
  for (const key of ['duration', 'cost', 'tokens', 'outcomes']) assert.deepEqual(report.coverage[key], { captured: 1, total: 2, percent: 50 });
  assert.deepEqual(report.issues.find(issue => issue.id === 'missing-cost').runIds, ['missing']);
  assert.deepEqual(report.issues.find(issue => issue.id === 'missing-outcomes').runIds, ['missing']);
  const empty = inspectDataset([]);
  assert.equal(empty.total, 0);
  assert.equal(empty.coverage.outcomes.percent, null);
  assert.equal(empty.firstTimestamp, null);
  assert.deepEqual(empty.issues, []);
});

test('synthetic imports count as demo without being presented as authentic imports', () => {
  const report = inspectDataset([
    run('chat', { source: 'transcript' }),
    run('demo', { source: 'mock' }),
    run('synthetic-import', { synthetic: true }),
    run('actual-import'),
  ]);
  assert.deepEqual(report.sources, { chat: 1, demo: 2, imported: 1 });
  assert.equal(report.syntheticImports, 1);
  assert.equal(report.sources.chat + report.sources.demo + report.sources.imported, report.total);
  assert.deepEqual(report.issues.find(issue => issue.id === 'synthetic-imports').runIds, ['synthetic-import']);
});

test('counts captured messages without declaring a conversation incomplete from its first role', () => {
  const report = inspectDataset([run('continuation', { transcript: [{ role: 'assistant', content: 'A captured continuation.' }] })]);
  assert.equal(report.messages, 1);
  assert.equal(report.coverage.transcripts.percent, 100);
  assert.ok(!report.issues.some(issue => /conversation.*incomplete|missing.*first|missing-transcripts/.test(`${issue.id} ${issue.detail}`)));
  assert.match(report.summary, /captured messages/);
});

test('reports missing execution inputs and outputs from captured evidence only', () => {
  const report = inspectDataset([run('partial', { spans: [
    { id: 'one', input: '', output: 'Recorded result' },
    { id: 'two', input: {}, output: '', outputCaptured: false },
  ] })]);
  assert.equal(report.spans, 2);
  assert.deepEqual(report.issues.find(issue => issue.id === 'missing-step-inputs').runIds, ['partial']);
  assert.deepEqual(report.issues.find(issue => issue.id === 'missing-step-outputs').runIds, ['partial']);
  assert.match(report.issues.find(issue => issue.id === 'missing-step-inputs').detail, /1 of 2/);
});

test('flags only supplied unresolved parent references and respects explicit trace scope', () => {
  const report = inspectDataset([
    run('root', { originalId: 'original-root', traceId: 'trace-a', spans: [{ id: 'span-root', input: 'x', output: 'y' }] }),
    run('child', { parentId: 'original-root', traceId: 'trace-a', spans: [{ id: 'span-child', parentId: 'span-root', input: 'x', output: 'y' }] }),
    run('orphan', { parentRunId: 'not-in-export', traceId: 'trace-a' }),
    run('span-orphan', { traceId: 'trace-b', spans: [{ id: 'other-child', parentSpanId: 'span-root', input: 'x', output: 'y' }] }),
    run('unlinked', { spans: [{ input: 'x', output: 'y' }] }),
    run('otel-root', { parentId: '0000000000000000' }),
  ]);
  assert.deepEqual(report.issues.find(issue => issue.id === 'orphan-run-parents').runIds, ['orphan']);
  assert.deepEqual(report.issues.find(issue => issue.id === 'orphan-span-parents').runIds, ['span-orphan']);
});

test('receipt exposes local format, source, date coverage and evidence warnings', () => {
  const receipt = summarizeImport([
    run('later', { timestamp: '2026-11-29T19:00:00Z', transcript: [{ role: 'user', content: 'Question' }] }),
    run('earlier', { timestamp: '2026-11-28T18:00:00Z' }),
  ], 'agent-export.JSONL');
  assert.equal(receipt.localOnly, true);
  assert.equal(receipt.format, 'JSONL');
  assert.equal(receipt.source, 'imported');
  assert.equal(receipt.runs, 2);
  assert.equal(receipt.messages, 1);
  assert.deepEqual(receipt.dateCoverage, { firstTimestamp: '2026-11-28T18:00:00.000Z', lastTimestamp: '2026-11-29T19:00:00.000Z' });
  assert.ok(receipt.warnings.some(issue => issue.id === 'missing-cost'));
});
