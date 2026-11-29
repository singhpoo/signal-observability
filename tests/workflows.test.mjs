import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_STATE,interpretQuery,getFilteredRuns} from '../dist/engine.js';
import {interpretOperation,evaluateAlerts} from '../dist/operations.js';
import {DEFAULT_COLLECTION_RULES,interpretCollectionQuery,applyCollectionRules} from '../dist/collection.js';
import {parseLogFileWithReport} from '../dist/import.js';
import {inspectDataset} from '../dist/health.js';
const runs=[
  {id:'r1',agent:'Support agent',timestamp:'2026-11-29T18:00:00Z',status:'error',duration:16,cost:0,tokens:500,source:'imported',transcript:[{role:'user',content:'Help with a missing tool result'}],spans:[]},
  {id:'r2',agent:'Support agent',timestamp:'2026-11-29T17:00:00Z',status:'unknown',duration:null,cost:null,tokens:null,source:'imported',transcript:[{role:'user',content:'What happened?'}],spans:[]},
  {id:'r3',agent:'Support agent',timestamp:'2026-11-29T16:00:00Z',status:'success',duration:2,cost:.001,tokens:200,source:'mock',transcript:[],spans:[]},
];
test('one conversation can filter evidence and save a reusable scoped workbook',()=>{
  const query=interpretQuery('Show Support runs slower than 10s',{...DEFAULT_STATE,source:'recorded'},runs);
  const state={...DEFAULT_STATE,source:'recorded',...query.patch};
  assert.deepEqual(getFilteredRuns(runs,state).map(r=>r.id),['r1']);
  const saved=interpretOperation('Save this view as a workbook called Tool delays',{state,runs,alerts:[],workbooks:[]});
  const book=saved.draft.workbook;
  assert.equal(book.sections[0].state.source,'recorded');
  assert.equal(book.sections[0].state.minDuration,10);
  const opened=interpretOperation('Open workbook Tool delays',{state:DEFAULT_STATE,runs,workbooks:[book]});
  assert.equal(opened.workbookId,book.id);
});
test('a reviewed alert uses recorded outcomes and never treats missing evidence as success',()=>{
  const context={state:DEFAULT_STATE,runs,alerts:[],workbooks:[]};
  const proposed=interpretOperation('Alert me when Support failure rate is over 10%',context);
  assert.equal(context.alerts.length,0);
  const evaluation=evaluateAlerts(runs,[proposed.draft.rule])[0];
  assert.equal(evaluation.source,'recorded');assert.equal(evaluation.status,'firing');
  assert.equal(evaluation.value,100);assert.equal(evaluation.totalRuns,2);assert.equal(evaluation.matchedRuns,1);
});
test('a collection proposal becomes an auditable, redacted import receipt',()=>{
  const input=JSON.stringify({agent:'Support agent',messages:[{role:'user',content:'api_key=sk-live-secret123 password=private-value'}]});
  const parsed=parseLogFileWithReport(input,'customer.json');
  const proposal=interpretCollectionQuery('Redact secrets from imported logs',{state:DEFAULT_STATE,rules:DEFAULT_COLLECTION_RULES,runs:parsed.runs});
  assert.equal(proposal.draft.kind,'collection');
  const collected=applyCollectionRules(parsed.runs,[proposal.draft.rule]);
  assert.equal(collected.report.accepted,1);assert.ok(collected.report.redactedFields>0);
  assert.ok(!JSON.stringify(collected.runs).includes('private-value'));
  assert.ok(!JSON.stringify(collected.runs).includes('sk-live-secret123'));
  const health=inspectDataset(collected.runs);
  assert.equal(health.coverage.cost.captured,0);assert.equal(health.coverage.outcomes.captured,0);
  assert.equal(health.messages,parsed.report.capturedMessages);
});
