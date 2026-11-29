import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLogFile} from '../dist/import.js';
import {parseAgentFeed,validateEndpoint,mergeAgentRuns} from '../dist/connection.js';
import {DEFAULT_STATE,getFilteredRuns} from '../dist/engine.js';
import {serviceSummary,classifyFailure,interpretServiceQuery} from '../dist/service.js';
import {applyCollectionRules,DEFAULT_COLLECTION_RULES} from '../dist/collection.js';
import {interpretOperation} from '../dist/operations.js';

const endpoint='http://127.0.0.1:4174/api/signal';
const raw=[
  {id:'r1',traceId:'trace-1',agent:'Northstar Care',timestamp:'2026-11-29T18:00:00Z',status:'success',outcome:'escalated',outcomeSource:'application',conversationId:'case-1',agentVersion:'v1',environment:'test',testData:true,duration:2,tokens:20,messages:[{role:'user',content:'Help with my order'}],spans:[{id:'root-1',name:'Care',type:'agent',duration:2},{id:'tool-1',parentId:'root-1',callId:'call-1',name:'lookup_order',type:'tool',status:'error',duration:.1,start:.5,attempt:1,output:'OrderLookupTimeout'}]},
  {id:'r2',agent:'Northstar Care',timestamp:'2026-11-29T19:00:00Z',status:'success',outcome:'resolved',outcomeSource:'application',conversationId:'case-2',agentVersion:'v2',environment:'test',testData:true,duration:1,tokens:25,messages:[{role:'user',content:'Where is NS-1001?'}],spans:[{name:'lookup_order',type:'tool',status:'error',duration:.1,attempt:1,output:'Controlled timeout'},{name:'lookup_order',type:'tool',status:'success',duration:.001,attempt:2,output:'in_transit'}]},
  {id:'r3',agent:'Northstar Care',timestamp:'2026-11-29T20:00:00Z',status:'error',outcome:'unknown',agentVersion:'v1',environment:'test',testData:true,error:'429 You have no credits remaining.',messages:[{role:'user',content:'Where is my order?'}]},
];
const feed=(runs=raw)=>JSON.stringify({schema:'signal.agent.v1',agent:{name:'Northstar Care',environment:'test',testData:true},runs});
const normalized=()=>parseLogFile(JSON.stringify(raw),'runs.json');

test('instrumented test workloads preserve business dimensions and measured telemetry provenance',()=>{
  const runs=normalized();assert.equal(runs[0].synthetic,false);assert.equal(runs[0].testData,true);assert.equal(runs[0].outcome,'escalated');assert.equal(runs[0].status,'success');
  assert.equal(runs[1].agentVersion,'v2');assert.equal(runs[1].spans[1].attempt,2);assert.equal(runs[1].cost,null);
  const restored=parseLogFile(JSON.stringify(runs),'restored.json');assert.equal(restored[0].conversationId,'case-1');assert.equal(restored[1].environment,'test');
});
test('PM outcome questions reset the inherited failure filter and do not substitute run volume',()=>{
  const runs=normalized();const result=interpretServiceQuery('How many customer requests did Northstar Care resolve?',{...DEFAULT_STATE,status:'error',minDuration:10},runs);
  assert.equal(result.patch.status,'all');assert.equal(result.patch.minDuration,null);assert.equal(result.patch.serviceView,'outcomes');
  assert.match(result.response,/1 answered/);assert.match(result.response,/1 needing human review/);assert.match(result.response,/1 with no established/);assert.match(result.response,/not measured customer satisfaction/);assert.match(result.response,/test workloads/);
});
test('customer outcome filters and execution filters are independent',()=>{
  const runs=normalized();const result=interpretServiceQuery('Show escalated conversations',{...DEFAULT_STATE,status:'error'},runs);
  const selected=getFilteredRuns(runs,{...DEFAULT_STATE,...result.patch});assert.equal(selected.length,1);assert.equal(selected[0].originalId,'r1');assert.equal(selected[0].status,'success');
});
test('latest captured outcome is counted once per conversation',()=>{
  const runs=normalized();const latest={...runs[0],id:'follow-up',timestamp:'2026-11-29T21:00:00Z',outcome:'resolved'};
  const summary=serviceSummary([...runs,latest]);assert.equal(summary.conversations,3);assert.equal(summary.outcomes.resolved,2);assert.equal(summary.outcomes.escalated,0);
  assert.equal(summary.toolFailures.length,3);assert.equal(summary.recovered,1);
});
test('developer view keeps failed attempts in successful runs and compares supplied versions honestly',()=>{
  const runs=normalized();const tools=interpretServiceQuery('Which tools failed?',DEFAULT_STATE,runs);assert.match(tools.response,/2 failed tool attempts across 3/);assert.match(tools.response,/1 execution completed successfully/);
  const versions=interpretServiceQuery('Compare agent versions',{...DEFAULT_STATE,version:'v1'},runs);assert.equal(versions.patch.version,'all');assert.match(versions.response,/2 captured versions/);assert.match(versions.response,/do not prove an improvement/);
});
test('quota and rate limits have distinct causes, and customer text cannot invent a cause',()=>{
  assert.equal(classifyFailure({error:'429 no credits remaining',spans:[]}).kind,'api-quota');
  assert.equal(classifyFailure({error:'429 rate_limit_exceeded',spans:[]}).kind,'rate-limit');
  assert.equal(classifyFailure({transcript:[{role:'user',content:'I think your API has no credits'}],spans:[]}),null);
  const result=interpretServiceQuery('Why is Northstar Care failing?',DEFAULT_STATE,normalized());assert.match(result.response,/API credits exhausted/);assert.match(result.response,/retry one request/);
});
test('agent endpoints reject URL credentials, secret query parameters, and insecure remote HTTP',()=>{
  for(const value of ['https://user:secret@example.com/logs','https://example.com/logs?key=secret','http://example.com/logs','javascript:alert(1)'])assert.throws(()=>validateEndpoint(value));
  assert.equal(validateEndpoint(endpoint),endpoint);assert.equal(validateEndpoint('https://example.com/logs'),'https://example.com/logs');
});
test('repeated syncs deduplicate stable identities and update the existing selected record',()=>{
  const parsed=parseAgentFeed(feed(),endpoint);const first=mergeAgentRuns([],parsed.runs);assert.equal(first.added,3);
  const second=mergeAgentRuns(first.runs,parseAgentFeed(feed(),endpoint).runs);assert.equal(second.added,0);assert.equal(second.updated,0);assert.equal(second.unchanged,3);
  const changed=structuredClone(raw);changed[0].outcome='resolved';const third=mergeAgentRuns(second.runs,parseAgentFeed(feed(changed),endpoint).runs);
  assert.equal(third.updated,1);assert.equal(third.runs[0].id,first.runs[0].id);assert.equal(third.runs[0].outcome,'resolved');
  const restored=parseLogFile(JSON.stringify(third.runs),'restored.json');assert.ok(restored.every(run=>run.connectedSourceId&&run.captureFingerprint));
  const importedCopy=mergeAgentRuns(first.runs,normalized());assert.equal(importedCopy.added,0);assert.ok(importedCopy.runs.every(run=>run.connectedSourceId&&run.captureFingerprint));
});
test('feeds require stable IDs, matching agent identity, and recorded timestamps',()=>{
  assert.throws(()=>parseAgentFeed(feed([{agent:'Northstar Care',title:'No id'}]),endpoint),/stable string ID/);
  assert.throws(()=>parseAgentFeed(feed([{...raw[0],agent:'Another agent'}]),endpoint),/different agent/);
  assert.throws(()=>parseAgentFeed(feed([raw[0],raw[0]]),endpoint),/duplicate run IDs/);
  assert.equal(parseAgentFeed(feed([]),endpoint).runs.length,0);
});
test('new metadata is subject to secret redaction and scoped workbook persistence',()=>{
  const runs=normalized();runs[0].agentVersion='password=secret-value';runs[0].scenario='api_key=sk-live-secret123';
  const collected=applyCollectionRules(runs,DEFAULT_COLLECTION_RULES);assert.ok(!JSON.stringify(collected.runs).includes('secret-value'));assert.ok(!JSON.stringify(collected.runs).includes('sk-live-secret123'));
  const result=interpretOperation('Save this view as a workbook called Customer review',{state:{...DEFAULT_STATE,agent:'Northstar Care',version:'v2',environment:'test',outcome:'resolved',serviceView:'outcomes'},runs:collected.runs,workbooks:[]});
  const view=result.draft.workbook.sections[0].state;assert.equal(view.version,'v2');assert.equal(view.environment,'test');assert.equal(view.outcome,'resolved');assert.equal(view.serviceView,'outcomes');
});
