import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_STATE } from '../dist/engine.js';
import { DEFAULT_ALERTS, SEED_WORKBOOKS, evaluateAlerts, interpretOperation } from '../dist/operations.js';

const runs = [
  {id:'failed',agent:'Support agent',timestamp:'2026-11-29T12:00:00Z',status:'error',duration:12,cost:1,tokens:100,source:'imported',transcript:[]},
  {id:'success',agent:'Support agent',timestamp:'2026-11-29T11:00:00Z',status:'success',duration:8,cost:2,tokens:200,source:'imported',transcript:[]},
  {id:'unknown',agent:'Support agent',timestamp:'2026-11-29T10:00:00Z',status:'unknown',duration:null,cost:null,tokens:null,source:'transcript',transcript:[{role:'user',content:'Hello'}]},
  {id:'demo',agent:'Support agent',timestamp:'2026-11-29T09:00:00Z',status:'success',duration:100,cost:20,tokens:500,source:'mock',transcript:[]},
  {id:'demo-import',agent:'Support agent',timestamp:'2026-11-29T08:00:00Z',status:'success',duration:100,cost:20,tokens:500,source:'imported',synthetic:true,transcript:[]},
  {id:'old',agent:'Support agent',timestamp:'2026-11-20T12:00:00Z',status:'error',duration:50,cost:40,tokens:1000,source:'imported',transcript:[]},
  {id:'other',agent:'Research agent',timestamp:'2026-11-29T08:00:00Z',status:'error',duration:40,cost:20,tokens:500,source:'imported',transcript:[]},
];
const rule = {id:'test',name:'Test rule',agent:'Support agent',metric:'errorRate',operator:'gt',threshold:10,window:'24h',enabled:true,source:'recorded'};

test('error-rate alerts use known outcomes, agent/date filters and recorded source', () => {
  const value = evaluateAlerts(runs,[rule])[0];
  assert.equal(value.status,'firing');
  assert.equal(value.value,50);
  assert.equal(value.matchedRuns,2);
  assert.equal(value.totalRuns,3);
  assert.deepEqual(value.runIds,['failed','success']);
  assert.equal(value.sourceInfo.demoRuns,0);
});

test('unknown outcomes and missing metrics produce no-data, never healthy', () => {
  for (const metric of ['errorRate','latency','cost','tokens']) {
    const value=evaluateAlerts([runs[2]],[{...rule,metric}])[0];
    assert.equal(value.status,'no-data',metric);
    assert.equal(value.value,null);
  }
});

test('mean latency, total cost and tokens use captured values and strict threshold', () => {
  const values=evaluateAlerts(runs,[{...rule,metric:'latency',threshold:10},{...rule,metric:'cost',threshold:2},{...rule,metric:'tokens',threshold:299}]);
  assert.equal(values[0].value,10);
  assert.equal(values[0].status,'healthy');
  assert.equal(values[1].value,3);
  assert.equal(values[1].status,'firing');
  assert.equal(values[2].value,300);
});

test('explicit zero is measured, mixed sources are disclosed and disabled rules do not fire', () => {
  assert.equal(evaluateAlerts([{...runs[0],cost:0}],[{...rule,metric:'cost'}])[0].status,'healthy');
  const all=evaluateAlerts(runs,[{...rule,source:'all'}])[0];
  assert.equal(all.sourceInfo.mixed,true);
  assert.equal(all.sourceInfo.demoRuns,2);
  assert.match(all.message,/mixed sources/);
  assert.equal(evaluateAlerts(runs,[{...rule,enabled:false}])[0].status,'disabled');
});

test('invalid thresholds cannot be evaluated as a healthy condition', () => {
  for (const threshold of [0,-1,NaN,Infinity,101]) assert.equal(evaluateAlerts(runs,[{...rule,threshold}])[0].status,'no-data');
});

test('alert creation parses customer wording into a preview without mutations', () => {
  const alerts=[rule];
  const before=JSON.stringify(alerts);
  const result=interpretOperation('Alert me when support failure rate >10%',{runs,alerts,state:{...DEFAULT_STATE,source:'recorded'}});
  assert.equal(result.page,'alerts');
  assert.equal(result.draft.kind,'alert');
  assert.equal(result.draft.rule.metric,'errorRate');
  assert.equal(result.draft.rule.agent,'Support agent');
  assert.equal(result.draft.rule.threshold,10);
  assert.equal(result.draft.rule.source,'recorded');
  assert.match(result.response,/no alert has been created/);
  assert.equal(JSON.stringify(alerts),before);
});

test('latency units normalize and negative or invalid percentage thresholds have no draft', () => {
  const context={runs,state:DEFAULT_STATE};
  assert.equal(interpretOperation('Create alert for latency over 500ms',context).draft.rule.threshold,.5);
  assert.equal(interpretOperation('Create alert for latency over 10s',context).draft.rule.threshold,10);
  assert.equal(interpretOperation('Alert me when failure rate >101%',context).draft,undefined);
  assert.equal(interpretOperation('Alert me when cost > -3',context).draft,undefined);
  assert.equal(interpretOperation('Alert me when cost > 10s',context).draft,undefined);
  assert.equal(interpretOperation('Alert me when cost rises',context).draft,undefined);
});

test('new alerts default to recorded sources and explicitly disclose broader scopes', () => {
  const imported=interpretOperation('Create alert for cost over $5',{runs,state:{...DEFAULT_STATE,source:'imported'}});
  assert.equal(imported.draft.rule.source,'recorded');
  assert.match(imported.response,/combined recorded-data scope/);
  const defaultRule=interpretOperation('Create alert for cost over $5',{runs,state:DEFAULT_STATE});
  assert.equal(defaultRule.draft.rule.source,'recorded');
  const all=interpretOperation('Create alert for cost over $5 using all sources',{runs,state:DEFAULT_STATE});
  assert.equal(all.draft.rule.source,'all');
  assert.match(all.response,/all loaded sources, including demo records/);
  assert.equal(interpretOperation('Create a demo alert for cost over $5',{runs,state:DEFAULT_STATE}).draft.rule.source,'mock');
});

test('show alerts returns no draft and defaults are explicitly demo scoped', () => {
  assert.equal(interpretOperation('Show alerts',{runs}).draft,undefined);
  assert.ok(DEFAULT_ALERTS.every(item=>item.source==='mock'));
  assert.ok(SEED_WORKBOOKS.every(item=>item.state.source==='mock'&&item.description.startsWith('Demo template')));
});

test('workbook draft captures a detached view configuration, not log data', () => {
  const state={...DEFAULT_STATE,page:'analytics',agent:'Support agent',source:'recorded',range:'24h',status:'error',metric:'cost',search:'timeout',selectedRunId:'failed',showHealth:true,minDuration:10,minCost:.01,minTokens:3000};
  const result=interpretOperation('Save this view as a workbook called "Daily support"',{state,runs,workbooks:[]});
  const saved=result.draft.workbook;
  assert.equal(saved.name,'Daily support');
  assert.equal(saved.state.agent,'Support agent');
  assert.equal(saved.state.range,'24h');
  assert.equal(saved.state.source,'recorded');
  assert.equal(saved.state.search,'timeout');
  assert.equal(saved.state.selectedRunId,null);
  assert.equal(saved.state.showHealth,true);
  assert.equal(saved.state.minDuration,10);
  assert.equal(saved.state.minCost,.01);
  assert.equal(saved.state.minTokens,3000);
  assert.equal(saved.runs,undefined);
  state.agent='Research agent';
  assert.equal(saved.state.agent,'Support agent');
});

test('workbook names are bounded and open resolves only an existing workbook', () => {
  const result=interpretOperation('Save this view as a workbook called '+ '<My view> '.repeat(30),{state:DEFAULT_STATE});
  assert.ok(result.draft.workbook.name.length<=80);
  assert.doesNotMatch(result.draft.workbook.name,/[<>\n]/);
  assert.equal(interpretOperation('Open workbook Latency by agent',{}).workbookId,'demo-latency-by-agent');
  const missing=interpretOperation('Show workbook Missing',{});
  assert.equal(missing.workbookId,undefined);
  assert.match(missing.response,/No saved workbook/);
});

test('coverage and collection navigation remain honest about local scope', () => {
  assert.equal(interpretOperation('Show monitoring coverage',{runs}).page,'coverage');
  const collection=interpretOperation('Show collection rules',{collectionRules:[{id:'one'}]});
  assert.equal(collection.page,'collection');
  assert.match(collection.response,/1 local collection rules/);
  assert.equal(interpretOperation('Show latency by agent',{runs}),null);
});

test('workbook names containing alerts stay in the workbook flow', () => {
  const saved=interpretOperation('Save this view as a workbook called Support alerts',{state:DEFAULT_STATE,workbooks:[]});
  assert.equal(saved.page,'workbooks');
  assert.equal(saved.draft.kind,'workbook');
  const open=interpretOperation('Open workbook Support alerts',{workbooks:[saved.draft.workbook]});
  assert.equal(open.workbookId,saved.draft.workbook.id);
});

test('explicit demo alert scope overrides an imported view without a contradictory widening message', () => {
  const result=interpretOperation('Create a demo alert for latency over 10s',{state:{...DEFAULT_STATE,source:'imported'},runs});
  assert.equal(result.draft.rule.source,'mock');
  assert.match(result.response,/demo records only/);
  assert.doesNotMatch(result.response,/combined recorded-data scope/);
});

test('seed and newly created workbooks include a compatible initial snapshot section', () => {
  for (const workbook of SEED_WORKBOOKS) {
    assert.equal(workbook.sections.length,1);
    assert.deepEqual(workbook.sections[0].state,workbook.state);
    assert.equal(workbook.sections[0].query,workbook.query);
    assert.equal(workbook.sections[0].state.source,'mock');
  }
  const result=interpretOperation('Save this view as a workbook called Agent review',{state:{...DEFAULT_STATE,source:'recorded',metric:'cost',page:'analytics'},workbooks:[]});
  const workbook=result.draft.workbook;
  assert.equal(workbook.sections.length,1);
  assert.deepEqual(workbook.sections[0].state,workbook.state);
  assert.equal(workbook.sections[0].query,'Show cost over time');
  assert.ok(workbook.state&&workbook.query);
});

test('adding a view previews a detached update to an existing workbook and keeps section scopes', () => {
  const original=SEED_WORKBOOKS[0];
  const before=JSON.stringify(original);
  const state={...DEFAULT_STATE,page:'analytics',metric:'cost',source:'recorded',range:'24h',minCost:.01};
  const result=interpretOperation('Add this view to workbook "Failure investigation"',{state,workbooks:[original]});
  assert.equal(result.draft.kind,'workbook');
  const updated=result.draft.workbook;
  assert.equal(updated.id,original.id);
  assert.equal(updated.sections.length,2);
  assert.equal(updated.sections[0].state.source,'mock');
  assert.equal(updated.sections[1].state.source,'recorded');
  assert.equal(updated.sections[1].state.minCost,.01);
  assert.equal(updated.state.source,'mock');
  assert.notEqual(updated.sections[0].state,original.sections[0].state);
  state.minCost=10;
  assert.equal(updated.sections[1].state.minCost,.01);
  assert.equal(JSON.stringify(original),before);
  assert.match(result.response,/nothing has been changed yet/);
});

test('append handles legacy saved views without losing the initial snapshot', () => {
  const legacy={id:'old-book',name:'Old investigation',query:'Show failed runs',state:{...DEFAULT_STATE,page:'runs',source:'imported',status:'error'}};
  const result=interpretOperation('Add this view to workbook Old investigation',{state:{...DEFAULT_STATE,page:'analytics',metric:'latency'},workbooks:[legacy]});
  assert.equal(result.draft.workbook.sections.length,2);
  assert.equal(result.draft.workbook.sections[0].state.status,'error');
  assert.equal(result.draft.workbook.sections[0].state.source,'imported');
  assert.equal(legacy.sections,undefined);
});

test('adding a view rejects absent targets and the 12-section cap without a draft', () => {
  assert.equal(interpretOperation('Add this view to workbook Missing',{workbooks:[]}).draft,undefined);
  assert.match(interpretOperation('Add this view to workbook',{workbooks:[]}).response,/Name the existing workbook/);
  const full={...SEED_WORKBOOKS[0],sections:Array.from({length:12},(_,index)=>({...SEED_WORKBOOKS[0].sections[0],id:`section-${index}`}))};
  const result=interpretOperation('Add this view to workbook Failure investigation',{workbooks:[full],state:DEFAULT_STATE});
  assert.equal(result.draft,undefined);
  assert.match(result.response,/already has 12 sections/);
  assert.equal(full.sections.length,12);
});
