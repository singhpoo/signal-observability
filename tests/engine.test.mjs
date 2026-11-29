import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_STATE, getFilteredRuns, summarize, interpretQuery } from '../dist/engine.js';

const runs = [
  { id: 'run-001', agent: 'Support agent', title: 'Tool timeout', timestamp: '2026-11-29T12:00:00Z', status: 'error', duration: 20, cost: .12, tokens: 500, source: 'mock', transcript: [{role:'tool',content:'The ticket tool timed out'}] },
  { id: 'run-002', agent: 'Research agent', title: 'Research notes', timestamp: '2026-11-29T11:00:00Z', status: 'success', duration: 10, cost: .4, tokens: 1200, source: 'mock', transcript: [] },
  { id: 'run-003', agent: 'Support agent', title: 'Answer request', timestamp: '2026-11-28T13:00:00Z', status: 'success', duration: 4, cost: .03, tokens: 200, source: 'mock', transcript: [] },
  { id: 'run-004', agent: 'Code agent', title: 'Authentic transcript', timestamp: '2026-11-28T10:00:00Z', status: 'success', duration: null, cost: null, tokens: null, source: 'transcript', transcript: [] },
  { id: 'run-005', agent: 'Orchestrator', title: 'Older run', timestamp: '2026-11-15T12:00:00Z', status: 'warning', duration: 6, cost: .07, tokens: 300, source: 'mock', transcript: [] },
];

test('date ranges use newest data timestamp and preserve selection filtering', () => {
  assert.deepEqual(getFilteredRuns(runs, {...DEFAULT_STATE,range:'24h'}).map(run => run.id), ['run-001','run-002','run-003']);
  assert.equal(getFilteredRuns(runs, {...DEFAULT_STATE,range:'7d'}).length, 4);
  assert.equal(getFilteredRuns(runs, {...DEFAULT_STATE,range:'all'}).length, 5);
  assert.deepEqual(getFilteredRuns(runs, {...DEFAULT_STATE,agent:'Support agent',status:'error'}).map(run => run.id), ['run-001']);
});

test('unknown telemetry is excluded instead of treated as zero latency', () => {
  const stats = summarize(runs.slice(0,4));
  assert.equal(stats.total, 4);
  assert.equal(stats.measured, 3);
  assert.equal(stats.avgDuration, 34/3);
  assert.equal(stats.p95, 20);
  assert.equal(stats.successRate, 75);
  assert.equal(summarize([runs[3]]).avgDuration, null);
  assert.equal(summarize([]).successRate, null);
});

test('follow-up metric queries preserve agent and date context', () => {
  const first = interpretQuery('Show failed support runs in the last 24 hours', DEFAULT_STATE, runs);
  assert.equal(first.patch.status, 'error');
  assert.equal(first.patch.agent, 'Support agent');
  assert.equal(first.patch.range, '24h');
  const next = interpretQuery('Now show latency as a line chart', {...DEFAULT_STATE,...first.patch}, runs);
  assert.equal(next.patch.metric, 'latency');
  assert.equal(next.patch.chart, 'line');
  assert.equal(next.patch.agent, undefined);
  assert.equal(next.patch.range, undefined);
  assert.match(next.response, /Support agent/);
  assert.match(next.response, /20\.0s/);
});

test('agent comparisons reset agent filter, error-rate comparisons reset status', () => {
  const result = interpretQuery('Compare errors by agent', {...DEFAULT_STATE,status:'error',agent:'Support agent'}, runs);
  assert.equal(result.patch.agent, 'all');
  assert.equal(result.patch.status, 'all');
  assert.equal(result.patch.groupBy, 'agent');
  assert.equal(result.patch.chart, 'bar');
  assert.match(result.response, /1 failed runs out of 4 \(25.0%\)/);
});

test('negative error requests do not select failures', () => {
  for (const query of ["Don't show errors", 'Exclude failures', 'Show runs without errors']) {
    const result = interpretQuery(query, DEFAULT_STATE, runs);
    assert.equal(result.patch.status, 'success', query);
  }
});

test('opens slowest measured run and most expensive measured run', () => {
  assert.equal(interpretQuery('Open the slowest run', DEFAULT_STATE, runs).patch.selectedRunId, 'run-001');
  assert.equal(interpretQuery('Open the most expensive run', DEFAULT_STATE, runs).patch.selectedRunId, 'run-002');
  assert.equal(interpretQuery('Open run-004', DEFAULT_STATE, runs).patch.selectedRunId, 'run-004');
  assert.match(interpretQuery('Open run-004', DEFAULT_STATE, runs).response, /not measured/);
});

test('reset clears prior view, all runs clears filters and preserves time range', () => {
  const prior = {...DEFAULT_STATE,agent:'Support agent',status:'error',search:'timeout',selectedRunId:'run-001',range:'24h'};
  assert.deepEqual(interpretQuery('Reset view', prior, runs).patch, DEFAULT_STATE);
  const all = interpretQuery('Show all runs', prior, runs);
  assert.equal(all.patch.search, '');
  assert.equal(all.patch.agent, 'all');
  assert.equal(all.patch.status, 'all');
  assert.equal(all.patch.range, undefined);
});

test('search finds transcript text and unsupported prompts have no state changes', () => {
  const result = interpretQuery('Search "ticket tool"', DEFAULT_STATE, runs);
  assert.equal(result.patch.search, 'ticket tool');
  assert.equal(getFilteredRuns(runs,{...DEFAULT_STATE,...result.patch}).length, 1);
  assert.deepEqual(interpretQuery('Tell me a joke', DEFAULT_STATE, runs).patch, {});
  assert.match(interpretQuery('Tell me a joke', DEFAULT_STATE, runs).response, /This demo understands/);
});

test('empty data does not fabricate metrics or selected runs', () => {
  assert.match(interpretQuery('Show cost by agent', DEFAULT_STATE, []).response, /No runs match/);
  assert.equal(interpretQuery('Open the slowest run', DEFAULT_STATE, []).patch.selectedRunId, null);
  assert.equal(getFilteredRuns([], DEFAULT_STATE).length, 0);
});

test('common chart language and agent questions select appropriate fixed views', () => {
  assert.equal(interpretQuery('Show me charts', DEFAULT_STATE, runs).patch.page, 'analytics');
  const result = interpretQuery('Which agent is slowest?', DEFAULT_STATE, runs);
  assert.equal(result.patch.metric, 'latency');
  assert.equal(result.patch.groupBy, 'agent');
});

test('explaining a selected failure uses recorded error evidence', () => {
  const observed = [{...runs[0],error:'Ticket API timed out',spans:[{name:'Lookup ticket',status:'error',duration:19,output:'Timed out'}]}, ...runs.slice(1)];
  const result = interpretQuery('Why did this fail?', {...DEFAULT_STATE,selectedRunId:'run-001'}, observed);
  assert.equal(result.patch.selectedRunId, 'run-001');
  assert.match(result.response, /Ticket API timed out/);
  assert.match(result.response, /Lookup ticket/);
  assert.match(result.response, /sample telemetry/);
});

test('new view requests clear inspected runs while explanations retain selection', () => {
  const prior = {...DEFAULT_STATE,selectedRunId:'run-001'};
  for (const query of ['Show failed runs', 'Show cost', 'Show conversations', 'Last 24 hours', 'Only research agent']) {
    assert.equal(interpretQuery(query, prior, runs).patch.selectedRunId, null, query);
  }
  assert.equal(interpretQuery('Explain this run', prior, runs).patch.selectedRunId, 'run-001');
  assert.equal(interpretQuery('Open run-002', prior, runs).patch.selectedRunId, 'run-002');
  assert.deepEqual(interpretQuery('Tell me a joke', prior, runs).patch, {});
});

test('failure suggestions prioritize the failed run over previous latency metric', () => {
  const result = interpretQuery('Show failed runs', {...DEFAULT_STATE,metric:'latency'}, runs);
  assert.equal(result.suggestions[0], 'Open the latest failed run');
});

test('custom imported agent names match literally even with regex punctuation', () => {
  const imported = {...runs[3],id:'run-imported',agent:'Billing [v2]+ agent'};
  const data = [...runs,imported];
  assert.equal(interpretQuery('Show Billing [v2]+ agent runs',DEFAULT_STATE,data).patch.agent, imported.agent);
  assert.equal(interpretQuery('Show Billing v222 agent runs',DEFAULT_STATE,data).patch.agent, undefined);
});

test('slowing-down phrases and over-time follow-ups update relevant chart state', () => {
  assert.equal(interpretQuery('Where are things slowing down?',DEFAULT_STATE,runs).patch.metric,'latency');
  const result = interpretQuery('Show cost over time',{...DEFAULT_STATE,groupBy:'agent',chart:'bar'},runs);
  assert.equal(result.patch.groupBy,'time');
  assert.equal(result.patch.metric,'cost');
});

test('unknown costs and tokens are described as unmeasured rather than zero', () => {
  const data = [runs[3]];
  for (const query of ['Show cost','Compare cost by agent','Show tokens']) {
    const response = interpretQuery(query,DEFAULT_STATE,data).response;
    assert.match(response,/not measured/);
    assert.doesNotMatch(response,/\$0\.00|0 recorded tokens|has the highest/);
  }
  assert.match(interpretQuery('Show overview',DEFAULT_STATE,data).response,/recorded cost is not measured/);
  const zeroCost = [{...runs[3],cost:0,tokens:0}];
  assert.match(interpretQuery('Show cost',DEFAULT_STATE,zeroCost).response,/\$0\.00/);
});

test('conversation counts exclude telemetry-only records and distinguish data sources', () => {
  const data = [
    {...runs[0],transcript:[{role:'user',content:'Demo question'}]},
    {...runs[3],transcript:[{role:'user',content:'Original chat'}]},
    {...runs[2],id:'run-uploaded-chat',source:'imported',transcript:[{role:'user',content:'Uploaded exchange'}]},
    {...runs[1],id:'run-uploaded-log',source:'imported',transcript:[]},
  ];
  const result = interpretQuery('Show conversations',DEFAULT_STATE,data);
  assert.match(result.response,/Showing 3 conversations/);
  assert.match(result.response,/1 demo conversation, 1 chat transcript, and 1 imported conversation/);
  assert.match(result.response,/Telemetry-only logs are excluded/);
  assert.doesNotMatch(result.response,/real transcript/);
  const selected = interpretQuery('Open run-uploaded-log',DEFAULT_STATE,data);
  assert.match(selected.response,/This is an imported log/);
});

test('showing a date window changes the range without opening a run', () => {
  for (const query of ['Show me the last 7 days', 'Show the last 24 hours', 'Show last 30 days of runs']) {
    const result = interpretQuery(query,DEFAULT_STATE,runs);
    assert.equal(result.patch.selectedRunId,null,query);
    assert.doesNotMatch(result.response,/Opened/,query);
  }
  assert.equal(interpretQuery('Show the latest run',DEFAULT_STATE,runs).patch.selectedRunId,'run-001');
});

test('opening a conversation excludes newer telemetry-only logs', () => {
  const data = [
    {...runs[0],id:'run-latest-log',transcript:[]},
    {...runs[2],id:'run-conversation',transcript:[{role:'user',content:'Help me'}]},
  ];
  const result = interpretQuery('Open the latest conversation',DEFAULT_STATE,data);
  assert.equal(result.patch.selectedRunId,'run-conversation');
  assert.equal(result.patch.page,'conversations');
  assert.equal(interpretQuery('Open the latest',{...DEFAULT_STATE,page:'conversations'},data).patch.selectedRunId,'run-conversation');
  const noConversation = interpretQuery('Open the latest conversation',DEFAULT_STATE,[data[0]]);
  assert.equal(noConversation.patch.selectedRunId,null);
  assert.match(noConversation.response,/no matching conversations/);
});

test('conversation status filters keep the explicit conversation page', () => {
  for (const [query,status] of [['Show failed support conversations','error'],['Show successful chats','success'],["Show conversations without errors",'success']]) {
    const result = interpretQuery(query,DEFAULT_STATE,runs);
    assert.equal(result.patch.page,'conversations',query);
    assert.equal(result.patch.status,status,query);
  }
  assert.equal(interpretQuery('Chart failed conversations',DEFAULT_STATE,runs).patch.page,'analytics');
});

test('source filters preserve imported demo provenance and recorded exclusions', () => {
  const data = [
    runs[0],
    {...runs[1],source:'transcript'},
    {...runs[2],source:'imported'},
    {...runs[3],source:'imported',synthetic:true,originSource:'mock'},
  ];
  const ids = source => getFilteredRuns(data,{...DEFAULT_STATE,source}).map(run=>run.id);
  assert.deepEqual(ids('all'),data.map(run=>run.id));
  assert.deepEqual(ids('mock'),['run-001','run-004']);
  assert.deepEqual(ids('recorded'),['run-002','run-003']);
  assert.deepEqual(ids('transcript'),['run-002']);
  assert.deepEqual(ids('imported'),['run-003','run-004']);
});

test('chat source requests update only intended context and reset clears source', () => {
  const cases = [
    ['Only real logs','recorded'],['Hide demo data','recorded'],['Exclude mock runs','recorded'],['Show data without sample data','recorded'],
    ['Show my chats','transcript'],['Show our chats','transcript'],['Show this chat','transcript'],
    ['Only imported logs','imported'],['Show my imports','imported'],
    ['Show demo runs','mock'],['Show mock data','mock'],['Show sample data','mock'],
    ['All sources','all'],['Include demo','all'],
  ];
  for (const [query,source] of cases) assert.equal(interpretQuery(query,DEFAULT_STATE,runs).patch.source,source,query);
  const prior = {...DEFAULT_STATE,source:'imported',range:'24h'};
  const followup = interpretQuery('Show cost',prior,runs);
  assert.equal(followup.patch.source,undefined);
  assert.match(followup.response,/imported logs/);
  assert.equal(interpretQuery('Show all data',prior,runs).patch.source,'all');
  assert.equal(interpretQuery('Reset view',prior,runs).patch.source,'all');
});

test('unknown outcomes are excluded from success and failure rate denominators', () => {
  const unknown = {...runs[3],status:'unknown'};
  const only = summarize([unknown]);
  assert.equal(only.unknown,1);
  assert.equal(only.outcomesMeasured,0);
  assert.equal(only.successRate,null);
  const mixed = summarize([runs[0],runs[1],unknown]);
  assert.equal(mixed.total,3);
  assert.equal(mixed.outcomesMeasured,2);
  assert.equal(mixed.successRate,50);
  assert.equal(mixed.unknown,1);
  assert.match(interpretQuery('Show overview',DEFAULT_STATE,[unknown]).response,/1 execution outcome is unrecorded/);
  const errorResponse = interpretQuery('Compare errors by agent',DEFAULT_STATE,[runs[0],runs[1],unknown]).response;
  assert.match(errorResponse,/1 failed runs out of 2 recorded outcomes \(50.0%\)/);
  const unmeasuredResponse = interpretQuery('Show errors chart',DEFAULT_STATE,[unknown]).response;
  assert.match(unmeasuredResponse,/execution outcomes not recorded/);
  assert.doesNotMatch(unmeasuredResponse,/NaN|0\.0%|has the highest/);
});

test('unknown status can be selected and explained without inventing success', () => {
  const data = [{...runs[3],status:'unknown'}];
  const result = interpretQuery('Show unknown status',DEFAULT_STATE,data);
  assert.equal(result.patch.status,'unknown');
  assert.equal(getFilteredRuns(data,{...DEFAULT_STATE,...result.patch}).length,1);
  const explanation = interpretQuery('Explain this run',{...DEFAULT_STATE,selectedRunId:'run-004'},data).response;
  assert.match(explanation,/No execution outcome was recorded/);
  assert.doesNotMatch(explanation,/has no recorded failure/);
});

test('reimported synthetic conversations stay demo in counts and descriptions', () => {
  const data = [{...runs[0],id:'run-imported-demo',source:'imported',synthetic:true,originSource:'mock'}];
  const response = interpretQuery('Show conversations',DEFAULT_STATE,data).response;
  assert.match(response,/1 demo conversation, 0 chat transcripts, and 0 imported conversations/);
  assert.match(interpretQuery('Open run-imported-demo',DEFAULT_STATE,data).response,/imported demo log/);
});
