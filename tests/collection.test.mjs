import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_COLLECTION_RULES,applyCollectionRules,interpretCollectionQuery} from '../dist/collection.js';
import {parseLogFile} from '../dist/import.js';

const policy=patch=>({...DEFAULT_COLLECTION_RULES[0],...patch});
const run=patch=>({id:'run-1',originalId:'source-run-1',agent:'Support agent',status:'success',timestamp:'2026-11-29T18:00:00.000Z',duration:1,tokens:100,cost:.01,transcript:[{role:'user',content:'A safe question'},{role:'tool',content:'A safe answer'}],spans:[{id:'tool-1',type:'tool',input:'safe input',output:'safe output'},{id:'llm-1',type:'llm',input:'safe prompt',output:'safe response'}],error:null,...patch});

test('default policy retains all records and redacts secret patterns without removing ordinary email',()=>{
  const input=run({transcript:[{role:'user',content:'Email person@example.test; api_key="fake-api-value"; password=example-password; Authorization: Bearer fake.token.value; sk-test_example123456'}],spans:[{type:'tool',input:'OPENAI_API_KEY=fake-test-key',output:'{"password":"example-password"}'}],error:'Bearer fake-error-token'});
  const {runs:[clean],report}=applyCollectionRules([input]);
  assert.match(clean.transcript[0].content,/person@example\.test/);
  assert.doesNotMatch(clean.transcript[0].content,/fake-api-value|example-password|fake\.token\.value|sk-test_example123456/);
  assert.doesNotMatch(JSON.stringify(clean),/fake-test-key|fake-error-token/);
  assert.equal(report.received,1);assert.equal(report.accepted,1);assert.equal(report.sampledOut,0);assert.equal(report.redactedFields,4);
  assert.equal(input.transcript[0].content.includes('fake-api-value'),true);
});

test('secret redaction is idempotent and reports changed fields once per field',()=>{
  const first=applyCollectionRules([run({transcript:[{role:'user',content:'apiKey: first-value password: second-value'}]})]);
  assert.equal(first.report.redactedFields,1);
  const again=applyCollectionRules(first.runs);
  assert.equal(again.report.redactedFields,0);
  assert.deepEqual(again.runs,first.runs);
  const escaped=applyCollectionRules([run({error:'{"password":"example\\"quoted-secret"}'})]);
  assert.equal(escaped.runs[0].error,'{"password":"[REDACTED]"}');
});

test('imported prompt-derived titles and free-text labels cannot bypass secret redaction',()=>{
  const imported=parseLogFile(JSON.stringify({messages:[{role:'user',content:'api_key=sk-live-secret123 password=private-value'}],agent:'Test agent',model:'Model api_key=model-private',spans:[{name:'lookup password=step-private',type:'tool',input:'safe',output:'safe'}]}));
  const {runs:[clean],report}=applyCollectionRules(imported);
  assert.equal(imported[0].titleFromMessages,true);
  assert.doesNotMatch(JSON.stringify(clean),/sk-live-secret123|private-value|model-private|step-private/);
  assert.match(clean.title,/REDACTED/);
  assert.equal(report.redactedFields,4);
  const explicit=parseLogFile('{"title":"password=label-private","messages":[{"role":"user","content":"Safe text"}]}');
  assert.doesNotMatch(applyCollectionRules(explicit).runs[0].title,/label-private/);
});

test('message omission removes generated title content while retaining explicit labels',()=>{
  const inputs=parseLogFile(JSON.stringify([{messages:[{role:'user',content:'A private prompt that must not remain in its title'}]},{title:'User-provided label',messages:[{role:'user',content:'Another private prompt'}]}]));
  const {runs,report}=applyCollectionRules(inputs,[policy({collectMessages:false})]);
  assert.equal(runs[0].title,'Imported run');
  assert.equal(runs[1].title,'User-provided label');
  assert.doesNotMatch(JSON.stringify(runs),/A private prompt|Another private prompt/);
  assert.match(report.notes.join(' '),/1 message-derived titles/);
});

test('successful sampling is deterministic and never drops error, warning, unknown, or absent outcomes',()=>{
  const inputs=Array.from({length:100},(_,i)=>run({id:`run-${i}`,originalId:`source-${i}`}));
  const rules=[policy({sampleSuccessPercent:25})];
  const first=applyCollectionRules(inputs,rules),second=applyCollectionRules(inputs.map(item=>({...item,id:'changed-local-id'})),rules);
  assert.deepEqual(first.runs.map(item=>item.originalId),second.runs.map(item=>item.originalId));
  assert.ok(first.report.accepted>0&&first.report.accepted<100);
  assert.equal(first.report.accepted+first.report.sampledOut,100);
  const important=['error','warning','unknown',undefined].map((status,i)=>run({id:`important-${i}`,status}));
  assert.equal(applyCollectionRules(important,[policy({sampleSuccessPercent:0})]).runs.length,4);
  assert.equal(applyCollectionRules([run()],[policy({sampleSuccessPercent:0})]).runs.length,0);
});

test('agent overrides take precedence and disabled rules do not apply',()=>{
  const rules=[policy({sampleSuccessPercent:0}),policy({id:'support-override',agent:'Support agent',sampleSuccessPercent:100}),policy({id:'disabled',agent:'Support agent',enabled:false,sampleSuccessPercent:0})];
  const {runs,report}=applyCollectionRules([run(),run({agent:'Research agent'})],rules);
  assert.equal(runs.length,1);assert.equal(runs[0].agent,'Support agent');assert.equal(report.sampledOut,1);
  const unchanged=applyCollectionRules([run({error:'password=example-password'})],[policy({enabled:false})]);
  assert.equal(unchanged.runs[0].error,'password=example-password');
  assert.match(unchanged.report.notes[0],/no matching enabled rule/);
});

test('message omission also strips span content, while tool omission preserves non-tool metadata',()=>{
  const input=run(),before=structuredClone(input);
  const noMessages=applyCollectionRules([input],[policy({collectMessages:false})]);
  assert.deepEqual(noMessages.runs[0].transcript,[]);
  assert.equal(noMessages.runs[0].spans.length,2);
  assert.equal(noMessages.runs[0].spans[0].input,'');assert.equal(noMessages.runs[0].spans[1].output,'');
  assert.equal(noMessages.runs[0].duration,1);assert.equal(noMessages.report.omittedMessages,2);assert.equal(noMessages.report.omittedSpans,0);
  const noTools=applyCollectionRules([input],[policy({collectTools:false})]);
  assert.equal(noTools.runs[0].transcript.length,1);assert.equal(noTools.runs[0].spans.length,1);assert.equal(noTools.runs[0].spans[0].type,'llm');
  assert.equal(noTools.report.omittedMessages,1);assert.equal(noTools.report.omittedSpans,1);
  assert.deepEqual(input,before);
});

test('missing log fields are tolerated without inventing telemetry or mutating nested data',()=>{
  const input={id:'minimal',status:'unknown'};
  const result=applyCollectionRules([input]);
  assert.deepEqual(result.runs,[input]);assert.notEqual(result.runs[0],input);
  assert.equal(result.runs[0].duration,undefined);assert.equal(result.report.redactedFields,0);
  assert.equal(applyCollectionRules([],DEFAULT_COLLECTION_RULES).report.accepted,0);
});

test('invalid policies fail clearly before processing',()=>{
  for (const patch of [{sampleSuccessPercent:-1},{sampleSuccessPercent:101},{sampleSuccessPercent:2.5},{collectMessages:'false'},{redactSecrets:null},{id:''},{agent:''}])assert.throws(()=>applyCollectionRules([run()],[policy(patch)]),/rule|sampling/i);
  assert.throws(()=>applyCollectionRules([run()],[{}]),/rule/i);
  assert.throws(()=>applyCollectionRules([run()],[policy({}),policy({})]),/unique/);
  assert.throws(()=>applyCollectionRules([run()],{}),/array/);
});

test('collection query drafts supported changes without applying or mutating policies',()=>{
  const rules=structuredClone(DEFAULT_COLLECTION_RULES),before=structuredClone(rules),runs=[run(),run({agent:'Research agent'})];
  const context={state:{agent:'all'},rules,runs};
  const sample=interpretCollectionQuery('Sample 25% of successful runs for support',context);
  assert.equal(sample.page,'collection');assert.equal(sample.understood,true);assert.equal(sample.draft.kind,'collection');
  assert.equal(sample.draft.rule.agent,'Support agent');assert.equal(sample.draft.rule.sampleSuccessPercent,25);
  assert.match(sample.response,/Review before applying/);
  assert.equal(interpretCollectionQuery('Stop collecting prompt/message content',context).draft.rule.collectMessages,false);
  assert.equal(interpretCollectionQuery('Capture tool calls',context).draft.rule.collectTools,true);
  assert.equal(interpretCollectionQuery('Redact secrets from imported logs',context).draft.rule.redactSecrets,true);
  assert.deepEqual(rules,before);
  const mixed=interpretCollectionQuery('Stop collecting messages and redact secrets',context);
  assert.equal(mixed.draft.rule.collectMessages,false);assert.equal(mixed.draft.rule.redactSecrets,true);
  const both=interpretCollectionQuery('Stop collecting messages and tool calls',context);
  assert.equal(both.draft.rule.collectMessages,false);assert.equal(both.draft.rule.collectTools,false);
});

test('collection navigation, context, invalid percentages and unrelated queries are bounded',()=>{
  const context={state:{agent:'Support agent'},rules:structuredClone(DEFAULT_COLLECTION_RULES),runs:[run()]};
  const navigation=interpretCollectionQuery('Show collection rules',context);
  assert.equal(navigation.page,'collection');assert.equal(navigation.draft,undefined);
  assert.equal(interpretCollectionQuery('Stop collecting messages',context).draft.rule.agent,'Support agent');
  assert.equal(interpretCollectionQuery('Sample 110% of successful runs',context).understood,false);
  assert.equal(interpretCollectionQuery('Sample 25% of failed runs',context).draft,undefined);
  assert.equal(interpretCollectionQuery('Sample 25% of successful runs for an unknown agent',context).understood,false);
  assert.equal(interpretCollectionQuery('Show latency by agent',context),null);
});
