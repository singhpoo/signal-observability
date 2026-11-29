import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseLogFile} from '../dist/import.js';
import {inspectDataset} from '../dist/health.js';
import {serviceSummary} from '../dist/service.js';
import {DEFAULT_STATE,getFilteredRuns,interpretQuery} from '../dist/engine.js';
import {formatDuration} from '../dist/format.js';
import {fetchAgentFeed,BROWSER_AGENT_ENDPOINT,validateEndpoint} from '../dist/connection.js';

const captured=JSON.parse(await readFile(new URL('../dist/examples/northstar-local.json',import.meta.url),'utf8'));
const runs=parseLogFile(JSON.stringify(captured),'northstar.json');
test('the actual keyless capture has twelve executions and separate customer outcomes',()=>{
  const summary=serviceSummary(runs);assert.equal(summary.runs,12);assert.equal(summary.conversations,12);
  assert.deepEqual(summary.outcomes,{resolved:3,escalated:5,needs_information:2,pending_approval:2,unknown:0});
  assert.equal(summary.toolFailures.length,2);assert.equal(summary.tools.length,24);assert.equal(summary.recovered,1);
  assert.equal(summary.execution.success,12);assert.equal(summary.execution.usageNotApplicable,12);
  assert.ok(runs.every(run=>run.runtime==='local-rules'&&!run.synthetic&&run.usageApplicable===false));
  assert.equal(runs.flatMap(run=>run.spans).filter(step=>step.type==='llm').length,0);
});
test('a handoff after a failed lookup is not reported as a recovered tool retry',()=>{
  const v1=runs.find(run=>run.agentVersion==='v1'&&run.scenario==='lookup-outage'),v2=runs.find(run=>run.agentVersion==='v2'&&run.scenario==='lookup-outage');
  assert.equal(v1.outcome,'escalated');assert.equal(serviceSummary([v1]).recovered,0);
  assert.equal(v2.outcome,'resolved');assert.equal(serviceSummary([v2]).recovered,1);
});
test('local execution usage is not missing telemetry and stays distinct from unknown API usage',()=>{
  const health=inspectDataset(runs);assert.equal(health.coverage.tokens.total,0);assert.equal(health.coverage.tokens.notApplicable,12);
  assert.ok(!health.issues.some(issue=>['missing-tokens','missing-cost'].includes(issue.id)));
  const answer=interpretQuery('Why is cost missing?',{...DEFAULT_STATE,runtime:'local-rules'},runs);assert.match(answer.response,/do not apply/);assert.match(answer.response,/No language model was called/);
  assert.equal(getFilteredRuns([...runs,{...runs[0],id:'api',runtime:'openai-sdk',usageApplicable:true}],{...DEFAULT_STATE,runtime:'local-rules'}).length,12);
});
test('fast local timings are shown in milliseconds and unknown values stay unknown',()=>{
  assert.equal(formatDuration(.00002),'<1ms');assert.equal(formatDuration(.102),'102.0ms');assert.equal(formatDuration(1.5),'1.5s');assert.equal(formatDuration(0),'0ms');assert.equal(formatDuration(null),'—');
});
test('a connected source excludes other captures for the same agent',()=>{
  const selected=getFilteredRuns([{...runs[0],connectedSourceId:'agent-node'},{...runs[1],connectedSourceId:'agent-browser'}],{...DEFAULT_STATE,connectionId:'agent-browser'});
  assert.equal(selected.length,1);assert.equal(selected[0].connectedSourceId,'agent-browser');
});
test('the explicit browser source reads captures without any network or API key',async()=>{
  const savedStorage=globalThis.localStorage,savedFetch=globalThis.fetch;
  globalThis.localStorage={getItem:key=>key==='northstar-care-runs-v1'?JSON.stringify(captured):null};globalThis.fetch=()=>{throw new Error('Network forbidden');};
  try{const feed=await fetchAgentFeed(BROWSER_AGENT_ENDPOINT);assert.equal(feed.agent.runtime,'local-rules');assert.equal(feed.runs.length,12);assert.equal(validateEndpoint(BROWSER_AGENT_ENDPOINT),BROWSER_AGENT_ENDPOINT);assert.throws(()=>validateEndpoint('browser:unrecognized'));}
  finally{if(savedStorage===undefined)delete globalThis.localStorage;else globalThis.localStorage=savedStorage;globalThis.fetch=savedFetch;}
});
