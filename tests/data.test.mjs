import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_RUNS } from '../dist/data.js';
import { DEFAULT_STATE, getFilteredRuns, summarize } from '../dist/engine.js';
import { aggregateMetric } from '../dist/charts.js';

const transcripts = SEED_RUNS.filter(run => run.source === 'transcript');
const mocks = SEED_RUNS.filter(run => run.source === 'mock');

test('authentic chat preserves messages without inventing an outcome or telemetry', () => {
  assert.equal(transcripts.length, 1);
  for (const run of transcripts) {
    assert.equal(run.status, 'unknown');
    assert.equal(run.duration, null);
    assert.equal(run.tokens, null);
    assert.equal(run.cost, null);
    assert.deepEqual(run.spans, []);
    assert.ok(run.transcript.some(message => message.role === 'user' && message.content.length > 0));
  }
});

test('synthetic timeout spans meet their recorded deadlines and fit inside the run', () => {
  assert.equal(mocks.length, 196);
  let checkedTimeouts = 0;
  for (const run of mocks) {
    assert.ok(Number.isFinite(run.duration) && run.duration >= 0);
    for (const span of run.spans) {
      assert.ok(span.duration >= 0, run.id);
      assert.ok(span.start >= 0, run.id);
      assert.ok(span.start + span.duration <= run.duration + .02, run.id);
    }
    const deadline = run.error?.match(/(\d+(?:\.\d+)?)s deadline/);
    if (!deadline) continue;
    const failedSpan = run.spans.find(span => span.status === 'error');
    assert.ok(failedSpan, run.id);
    assert.ok(failedSpan.duration >= Number(deadline[1]), `${run.id}: timeout before deadline`);
    checkedTimeouts++;
  }
  assert.ok(checkedTimeouts > 0);
});

test('unknown transcript outcomes do not alter measured outcomes or chart success rates', () => {
  const transcriptStats = summarize(transcripts);
  const mockStats = summarize(mocks);
  const combinedStats = summarize(SEED_RUNS);
  assert.equal(transcriptStats.success, 0);
  assert.equal(transcriptStats.errors, 0);
  assert.equal(transcriptStats.warnings, 0);
  assert.equal(transcriptStats.unknown, transcripts.length);
  assert.equal(transcriptStats.outcomesMeasured, 0);
  assert.equal(transcriptStats.successRate, null);
  assert.equal(transcriptStats.avgDuration, null);
  assert.equal(transcriptStats.costMeasured, 0);
  assert.equal(transcriptStats.tokensMeasured, 0);
  assert.equal(combinedStats.successRate, mockStats.successRate);
  assert.equal(combinedStats.outcomesMeasured, mockStats.outcomesMeasured);
  assert.equal(combinedStats.avgDuration, mockStats.avgDuration);
  assert.equal(combinedStats.cost, mockStats.cost);
  assert.equal(combinedStats.tokens, mockStats.tokens);
  assert.equal(aggregateMetric(transcripts, 'successRate'), null);
  assert.equal(aggregateMetric(SEED_RUNS, 'successRate'), aggregateMetric(mocks, 'successRate'));
  assert.equal(aggregateMetric(transcripts, 'latency'), null);
  assert.equal(aggregateMetric(transcripts, 'cost'), null);
  assert.equal(aggregateMetric(transcripts, 'tokens'), null);
});

test('recorded-source selection excludes mocks and leaves unknown outcomes unmeasured', () => {
  const recorded = getFilteredRuns(SEED_RUNS, { ...DEFAULT_STATE, range: 'all', source: 'recorded' });
  assert.equal(recorded.length, transcripts.length);
  assert.ok(recorded.every(run => run.source === 'transcript'));
  const stats = summarize(recorded);
  assert.equal(stats.outcomesMeasured, 0);
  assert.equal(stats.successRate, null);
  assert.equal(aggregateMetric(recorded, 'successRate'), null);
});
