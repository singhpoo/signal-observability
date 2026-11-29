import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLogFile,parseLogFileWithReport} from '../dist/import.js';

test('imports a conversation without inventing telemetry',()=>{
  const [run]=parseLogFile(JSON.stringify({messages:[{role:'user',content:'Where did the run fail?'},{role:'assistant',content:'The search timed out.'}]}),'chat.json');
  assert.equal(run.source,'imported');
  assert.equal(run.transcript.length,2);
  assert.equal(run.duration,null);
  assert.equal(run.tokens,null);
  assert.equal(run.cost,null);
  assert.equal(run.status,'unknown');
  assert.match(run.id,/^import-/);
  assert.equal(run.title,'Where did the run fail?');
  assert.equal(run.titleFromMessages,true);
});

test('message-derived title origin survives normalized export and restore',()=>{
  const [generated]=parseLogFile('{"messages":[{"role":"user","content":"A message-derived label"}]}');
  const [restored]=parseLogFile(JSON.stringify(generated),'restored.json');
  assert.equal(restored.titleFromMessages,true);
  assert.equal(restored.title,generated.title);
  const [explicit]=parseLogFile('{"title":"Explicit label","messages":[{"role":"user","content":"Some message"}]}');
  assert.equal(explicit.titleFromMessages,false);
});

test('normalizes telemetry aliases, timestamps, and error status',()=>{
  const [run]=parseLogFile(JSON.stringify({runs:[{agent:'Search',name:'Lookup',durationMs:1250,total_tokens:'500',total_cost:0.012,created_at:1795978689,status:'completed',error:{message:'Tool timeout'}}]}));
  assert.equal(run.duration,1.25);
  assert.equal(run.tokens,500);
  assert.equal(run.cost,0.012);
  assert.equal(run.timestamp,'2026-11-29T18:58:09.000Z');
  assert.equal(run.status,'error');
  assert.equal(run.error,'Tool timeout');
  assert.equal(run.title,'Lookup');
});

test('JSONL accepts runs and groups message-only lines as a conversation',()=>{
  const runs=parseLogFile('{"title":"one","latency":2000}\n{"title":"two","status":"failed"}\n','runs.jsonl');
  assert.equal(runs.length,2);
  assert.equal(runs[0].duration,2);
  assert.equal(runs[1].status,'error');
  const [chat]=parseLogFile('{"role":"user","content":"Hi"}\n{"role":"assistant","content":"Hello"}','chat.jsonl');
  assert.equal(chat.transcript.length,2);
});

test('plain text preserves multiline role-labeled messages',()=>{
  const [run]=parseLogFile('User: Inspect the failed run\nwith all steps.\nAssistant: Checking.\nTool: timeout','notes.txt');
  assert.deepEqual(run.transcript,[{role:'user',content:'Inspect the failed run\nwith all steps.'},{role:'assistant',content:'Checking.'},{role:'tool',content:'timeout'}]);
  assert.equal(parseLogFile('A simple note','note.txt')[0].transcript[0].content,'A simple note');
});

test('rejects invalid, empty, and structurally unrecognized input',()=>{
  for(const input of ['', '[]','null','{"unknown":true}','[3]'])assert.throws(()=>parseLogFile(input));
  assert.throws(()=>parseLogFile('{bad}'),/Invalid JSON/);
  assert.throws(()=>parseLogFile('{"title":"ok"}\n{bad}','a.jsonl'),/line 2/);
  assert.throws(()=>parseLogFile('{"messages":"oops"}'),/must be an array/);
  assert.throws(()=>parseLogFile('{"title":"x","timestamp":"yesterdayish"}'),/invalid timestamp/);
});

test('enforces byte, run, message, and text limits',()=>{
  assert.throws(()=>parseLogFile('x'.repeat(5*1024*1024+1),'a.txt'),/too large/);
  assert.throws(()=>parseLogFile(JSON.stringify(Array.from({length:2001},()=>({title:'run'})))),/2,000 runs/);
  assert.throws(()=>parseLogFile(JSON.stringify({messages:Array.from({length:501},()=>({role:'user',content:'x'}))})),/500 messages/);
  assert.throws(()=>parseLogFile(JSON.stringify({messages:[{role:'user',content:'x'.repeat(50001)}]})),/50,000 character/);
});

test('only copies explicit properties and keeps import IDs unique',()=>{
  const input='{"title":"safe","__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}';
  const [first]=parseLogFile(input);
  const [second]=parseLogFile(input);
  assert.notEqual(first.id,second.id);
  assert.equal(Object.hasOwn(first,'__proto__'),false);
  assert.equal(Object.hasOwn(first,'constructor'),false);
  assert.equal({}.polluted,undefined);
});

test('supports text content blocks and filters invalid numeric telemetry',()=>{
  const [run]=parseLogFile(JSON.stringify({messages:[{role:'system',content:'Be concise'},{role:'user',content:[{type:'text',text:'Hello'},{type:'text',text:'there'}]}],duration:-4,tokens:'not recorded',cost:null}));
  assert.equal(run.transcript[0].content,'[system] Be concise');
  assert.equal(run.transcript[1].content,'Hello\nthere');
  assert.equal(run.duration,null);
  assert.equal(run.tokens,null);
});

test('missing, unrecognized, canceled, and in-progress outcomes stay unknown',()=>{
  for (const outcome of [undefined,'not-a-status','running','pending','canceled','cancelled','unknown']) {
    const [run]=parseLogFile(JSON.stringify({title:'Captured conversation',status:outcome}));
    assert.equal(run.status,'unknown');
  }
  assert.equal(parseLogFile('{"title":"Warning","status":"warn"}')[0].status,'warning');
  assert.equal(parseLogFile('{"title":"Completed","status":"completed"}')[0].status,'success');
});

test('synthetic provenance survives export, import, and restoration',()=>{
  const [first]=parseLogFile(JSON.stringify({runs:[{id:'run-demo',title:'Synthetic failure',source:'mock',status:'error',duration:5,cost:.01,messages:[{role:'user',content:'A demo request'}]}]}));
  assert.equal(first.source,'imported');
  assert.equal(first.synthetic,true);
  assert.equal(first.originSource,'mock');
  const [restored]=parseLogFile(JSON.stringify([first]),'restored.json');
  assert.equal(restored.synthetic,true);
  assert.equal(restored.originSource,'mock');
  assert.equal(restored.cost,.01);
  assert.equal(restored.transcript[0].content,'A demo request');
  assert.equal(parseLogFile('{"title":"Local log","source":"transcript"}')[0].source,'imported');
  assert.equal(parseLogFile('{"title":"Local log","source":"transcript"}')[0].synthetic,false);
});

function chatGPTFixture() {
  return {
    title:'Branch selection fixture',create_time:1795978689,current_node:'selected',mapping:{
      root:{id:'root',parent:null,children:['u'],message:null},
      u:{id:'u',parent:'root',children:['old','selected'],message:{author:{role:'user'},create_time:1795978689,content:{content_type:'text',parts:['Explain the run.']}}},
      old:{id:'old',parent:'u',children:[],message:{author:{role:'assistant'},create_time:1795978690,content:{content_type:'text',parts:['An abandoned branch.']}}},
      selected:{id:'selected',parent:'u',children:[],message:{author:{role:'assistant'},create_time:1795978691,content:{content_type:'text',parts:['The lookup timed out.','Retry the lookup.']}}},
    },
  };
}

test('ChatGPT mapping selects current-node ancestry and preserves text and creation time',()=>{
  const [run]=parseLogFile(JSON.stringify(chatGPTFixture()),'conversations.json');
  assert.equal(run.agent,'ChatGPT');
  assert.equal(run.timestamp,'2026-11-29T18:58:09.000Z');
  assert.equal(run.status,'unknown');
  assert.deepEqual(run.transcript,[{role:'user',content:'Explain the run.'},{role:'assistant',content:'The lookup timed out.\nRetry the lookup.'}]);
  assert.equal(run.duration,null);
  assert.equal(run.cost,null);
  assert.equal(parseLogFile(JSON.stringify([chatGPTFixture(),chatGPTFixture()])).length,2);
});

test('ChatGPT mapping never silently imports empty, broken, or cyclic branches',()=>{
  assert.throws(()=>parseLogFile('{"title":"Empty chat","mapping":{}}'),/no message nodes/);
  const missing=chatGPTFixture();missing.current_node='absent';
  assert.throws(()=>parseLogFile(JSON.stringify(missing)),/missing message node/);
  const cyclic=chatGPTFixture();cyclic.mapping.u.parent='selected';
  assert.throws(()=>parseLogFile(JSON.stringify(cyclic)),/cycle/);
  const empty={title:'No text',mapping:{root:{parent:null,message:null}},current_node:'root'};
  assert.throws(()=>parseLogFile(JSON.stringify(empty)),/no readable messages/);
});

test('ChatGPT missing current_node chooses latest leaf, with explicit non-text placeholders',()=>{
  const fixture=chatGPTFixture();delete fixture.current_node;
  fixture.mapping.selected.message.content.parts.push({content_type:'image_asset_pointer',asset_pointer:'not-content'});
  const [run]=parseLogFile(JSON.stringify(fixture));
  assert.match(run.transcript[1].content,/Non-text content omitted/);
  assert.doesNotMatch(run.transcript[1].content,/not-content/);
});

const jsonl=values=>values.map(value=>JSON.stringify(value)).join('\n');
const event=(type,payload,timestamp='2026-11-29T18:58:09.000Z')=>({type,payload,timestamp});

test('Codex rollout imports messages and tool pairs while skipping internal and duplicate events',()=>{
  const input=jsonl([
    event('session_meta',{id:'demo-session'}),
    event('event_msg',{type:'task_started',turn_id:'t1'}),
    event('turn_context',{turn_id:'t1',model:'recorded-model'}),
    event('response_item',{type:'message',role:'developer',content:[{type:'input_text',text:'Internal instructions must not be imported.'}]}),
    event('event_msg',{type:'user_message',message:'Check the build'}),
    event('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'Check the build'}]}),
    event('response_item',{type:'reasoning',summary:[{text:'Private reasoning must not be imported.'}]}),
    event('response_item',{type:'function_call',name:'run_checks',call_id:'c1',arguments:'{"suite":"unit"}'}),
    event('response_item',{type:'function_call_output',call_id:'c1',output:'Checks passed.'}),
    event('response_item',{type:'message',role:'assistant',content:[{type:'output_text',text:'Build passed.'}]}),
    event('event_msg',{type:'agent_message',message:'Build passed.'}),
    event('event_msg',{type:'task_complete',turn_id:'t1',duration_ms:2250,last_agent_message:'Build passed.'}),
  ]);
  const [run]=parseLogFile(input,'rollout.jsonl');
  assert.equal(run.agent,'Codex');
  assert.equal(run.model,'recorded-model');
  assert.equal(run.duration,2.25);
  assert.equal(run.status,'unknown');
  assert.equal(run.cost,null);
  assert.equal(run.tokens,null);
  assert.deepEqual(run.transcript.map(m=>m.role),['user','tool','assistant']);
  assert.equal(run.spans.length,1);
  assert.equal(run.spans[0].name,'run_checks');
  assert.equal(run.spans[0].duration,null);
  assert.equal(run.spans[0].output,'Checks passed.');
  assert.doesNotMatch(JSON.stringify(run),/Private reasoning|Internal instructions/);
});

test('Codex rollout keeps turns separate and only accepts explicit per-turn telemetry',()=>{
  const input=jsonl([
    event('session_meta',{id:'demo-session'}),
    event('event_msg',{type:'task_started',turn_id:'t1'},'2026-11-29T18:58:10.000Z'),
    event('event_msg',{type:'user_message',message:'First request'}),
    event('token_usage_record',{turn_id:'t1',turn_token_usage:{total_tokens:100}}),
    event('token_usage_record',{turn_id:'t1',turn_token_usage:{total_tokens:160}}),
    event('event_msg',{type:'token_count',info:{total_token_usage:{total_tokens:9999}}}),
    event('event_msg',{type:'task_complete',turn_id:'t1',duration_ms:1000}),
    event('event_msg',{type:'task_started',turn_id:'t2'},'2026-11-29T19:10:00.000Z'),
    event('event_msg',{type:'user_message',message:'Second request'}),
    event('event_msg',{type:'task_complete',turn_id:'t2',started_at:'2026-11-29T19:10:00.000Z',completed_at:'2026-11-29T19:15:00.000Z'}),
  ]);
  const runs=parseLogFile(input,'rollout.jsonl');
  assert.equal(runs.length,2);
  assert.equal(runs[0].tokens,160);
  assert.equal(runs[1].tokens,null);
  assert.equal(runs[0].duration,1);
  assert.equal(runs[1].duration,null);
  assert.equal(runs[0].timestamp,'2026-11-29T18:58:10.000Z');
  assert.equal(runs[1].timestamp,'2026-11-29T19:10:00.000Z');
});

test('Codex tool errors remain span errors without claiming the entire task failed',()=>{
  const [run]=parseLogFile(jsonl([
    event('session_meta',{id:'demo-session'}),
    event('response_item',{type:'custom_tool_call',name:'lookup',call_id:'c1',input:'demo lookup'}),
    event('response_item',{type:'custom_tool_call_output',call_id:'c1',output:'{"isError":true,"message":"Timeout"}'}),
    event('response_item',{type:'message',role:'assistant',content:[{type:'output_text',text:'I will retry the lookup.'}]}),
  ]),'rollout.jsonl');
  assert.equal(run.spans[0].status,'error');
  assert.equal(run.status,'unknown');
});

test('Codex adopts a pending user request when its turn context arrives later',()=>{
  const runs=parseLogFile(jsonl([
    event('session_meta',{id:'demo-session'}),
    event('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'Keep this request paired with its answer.'}]}),
    event('turn_context',{turn_id:'late-turn',model:'recorded-model'}),
    event('response_item',{type:'message',role:'assistant',content:[{type:'output_text',text:'Here is the answer.'}]}),
    event('event_msg',{type:'task_complete',turn_id:'late-turn',duration_ms:1200}),
  ]),'rollout.jsonl');
  assert.equal(runs.length,1);
  assert.equal(runs[0].model,'recorded-model');
  assert.equal(runs[0].duration,1.2);
  assert.deepEqual(runs[0].transcript.map(item=>item.role),['user','assistant']);
});

test('Codex retains distinct event-only final answers and removes content duplicates',()=>{
  const [run]=parseLogFile(jsonl([
    event('session_meta',{id:'demo-session'}),
    event('event_msg',{type:'task_started',turn_id:'t1'}),
    event('event_msg',{type:'user_message',message:'Check the build.'}),
    event('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'Check the build.'}]}),
    event('response_item',{type:'message',role:'assistant',content:[{type:'output_text',text:'Checking now.'}]}),
    event('event_msg',{type:'agent_message',message:'Checking  now.'}),
    event('event_msg',{type:'agent_message',message:'The build passed.'}),
    event('event_msg',{type:'task_complete',turn_id:'t1',last_agent_message:'The build passed.'}),
  ]),'rollout.jsonl');
  assert.deepEqual(run.transcript,[{role:'user',content:'Check the build.'},{role:'assistant',content:'Checking now.'},{role:'assistant',content:'The build passed.'}]);
});

test('Codex does not adopt an already completed anonymous request into a later turn',()=>{
  const runs=parseLogFile(jsonl([
    event('session_meta',{id:'demo-session'}),
    event('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'First request'}]}),
    event('event_msg',{type:'task_complete',duration_ms:500}),
    event('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'Second request'}]}),
    event('turn_context',{turn_id:'second-turn'}),
    event('response_item',{type:'message',role:'assistant',content:[{type:'output_text',text:'Second answer'}]}),
  ]),'rollout.jsonl');
  assert.equal(runs.length,2);
  assert.equal(runs[0].transcript.length,1);
  assert.equal(runs[0].duration,.5);
  assert.equal(runs[1].transcript.length,2);
  assert.equal(runs[1].duration,null);
});

test('preserves original run, trace, parent, and call identities through roundtrip',()=>{
  const source={id:'upstream-run',trace_id:'upstream-trace',parent_span_id:'upstream-parent',title:'Correlation fixture',spans:[{span_id:'step-1',parent_span_id:'upstream-run',call_id:'tool-call-1',name:'lookup',input:'request',output:'response',status:'completed'}]};
  const [run]=parseLogFile(JSON.stringify(source));
  assert.notEqual(run.id,source.id);
  assert.equal(run.originalId,'upstream-run');
  assert.equal(run.traceId,'upstream-trace');
  assert.equal(run.parentId,'upstream-parent');
  assert.equal(run.spans[0].id,'step-1');
  assert.equal(run.spans[0].parentId,'upstream-run');
  assert.equal(run.spans[0].callId,'tool-call-1');
  const [restored]=parseLogFile(JSON.stringify({runs:[run]}));
  assert.equal(restored.originalId,'upstream-run');
  assert.equal(restored.traceId,'upstream-trace');
  assert.equal(restored.parentId,'upstream-parent');
  assert.deepEqual(restored.spans,run.spans);
});

test('correlation fields accept bounded strings without copying structured values',()=>{
  const [run]=parseLogFile(JSON.stringify({title:'Identifier fixture',run_id:'run-alias',trace_id:{private:'not an identifier'},parentRunId:'parent-alias',spans:[{spanId:'step-alias',parentSpanId:'span-parent',callId:'call-alias'}]}));
  assert.equal(run.originalId,'run-alias');
  assert.equal(run.traceId,undefined);
  assert.equal(run.parentId,'parent-alias');
  assert.equal(run.spans[0].id,'step-alias');
  assert.equal(run.spans[0].parentId,'span-parent');
  assert.throws(()=>parseLogFile(JSON.stringify({title:'Too long',trace_id:'x'.repeat(257)})),/identifier exceeds/);
});

test('ChatGPT conversation IDs survive mapping import and restoration',()=>{
  const fixture=chatGPTFixture();fixture.id='conversation-id';
  const [run]=parseLogFile(JSON.stringify(fixture));
  assert.equal(run.originalId,'conversation-id');
  assert.equal(parseLogFile(JSON.stringify(run))[0].originalId,'conversation-id');
  const alias=chatGPTFixture();alias.conversation_id='conversation-alias';
  assert.equal(parseLogFile(JSON.stringify(alias))[0].originalId,'conversation-alias');
});

test('Codex retains supplied tool identity and flags unmatched calls without inventing failure',()=>{
  const input=jsonl([
    event('session_meta',{id:'session-id'}),
    event('turn_context',{turn_id:'turn-id',trace_id:'trace-id'}),
    event('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'A tool call is still pending.'}]}),
    event('response_item',{type:'function_call',id:'tool-step',parent_id:'turn-id',name:'lookup',call_id:'call-id',arguments:'request'}),
  ]);
  const {runs:[run],report}=parseLogFileWithReport(input,'rollout.jsonl');
  assert.equal(run.originalId,'turn-id');
  assert.equal(run.traceId,'trace-id');
  assert.equal(run.status,'unknown');
  assert.equal(run.error,null);
  assert.equal(run.spans[0].id,'tool-step');
  assert.equal(run.spans[0].parentId,'turn-id');
  assert.equal(run.spans[0].callId,'call-id');
  assert.equal(run.spans[0].outputCaptured,false);
  assert.match(run.spans[0].captureWarning,/No tool output was captured/);
  assert.equal(run.spans[0].status,'unknown');
  assert.match(report.notes.join(' '),/1 tool calls have no captured output/);
  const [restored]=parseLogFile(JSON.stringify(run));
  assert.equal(restored.spans[0].outputCaptured,false);
  assert.equal(restored.spans[0].captureWarning,run.spans[0].captureWarning);
});

test('Codex import receipt counts records and skips only omitted events without leaking content',()=>{
  const input=jsonl([
    event('session_meta',{id:'secret-session-id'}),
    event('event_msg',{type:'task_started',turn_id:'secret-turn-id'}),
    event('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'private-user-content'}]}),
    event('event_msg',{type:'user_message',message:'private-user-content'}),
    event('response_item',{type:'reasoning',summary:[{text:'private-reasoning-content'}]}),
    event('response_item',{type:'message',role:'developer',content:[{type:'input_text',text:'private-instructions'}]}),
    event('world_state',{state:{private:'state'}}),
    event('response_item',{type:'custom_tool_call',id:'step',name:'lookup',call_id:'call',input:'request'}),
    event('response_item',{type:'custom_tool_call_output',call_id:'call',output:''}),
    event('response_item',{type:'message',role:'assistant',content:[{type:'output_text',text:'private-assistant-content'}]}),
    event('event_msg',{type:'task_complete',turn_id:'secret-turn-id',duration_ms:50,last_agent_message:'private-assistant-content'}),
  ]);
  const {runs:[run],report}=parseLogFileWithReport(input,'rollout.jsonl');
  assert.deepEqual({...report,notes:[]},{format:'codex-jsonl',inputRecords:11,acceptedRuns:1,capturedMessages:3,skippedEvents:3,notes:[]});
  assert.equal(run.spans[0].outputCaptured,true);
  assert.equal(run.spans[0].captureWarning,undefined);
  assert.doesNotMatch(JSON.stringify(report),/private-|secret-/);
  assert.match(report.notes.join(' '),/2 duplicate message event copies/);
});

test('report API covers generic JSON, messages JSONL, selected ChatGPT branches and text',()=>{
  const generic=parseLogFileWithReport('{"runs":[{"title":"A"},{"title":"B"}]}');
  assert.equal(generic.report.format,'json');
  assert.equal(generic.report.inputRecords,2);
  assert.equal(generic.report.acceptedRuns,2);
  assert.equal(generic.report.capturedMessages,0);
  const chat=parseLogFileWithReport(JSON.stringify(chatGPTFixture()),'conversations.json');
  assert.equal(chat.report.format,'chatgpt-json');
  assert.equal(chat.report.inputRecords,1);
  assert.equal(chat.report.capturedMessages,2);
  assert.match(chat.report.notes[0],/selected branch/);
  const lines=parseLogFileWithReport('{"role":"user","content":"Hello"}\n{"role":"assistant","content":"Hi"}','chat.jsonl');
  assert.equal(lines.report.format,'jsonl');
  assert.equal(lines.report.inputRecords,2);
  assert.equal(lines.report.acceptedRuns,1);
  assert.equal(lines.report.capturedMessages,2);
  const plain=parseLogFileWithReport('User: Hello\nAssistant: Hi','chat.txt');
  assert.equal(plain.report.format,'text');
  assert.equal(plain.report.inputRecords,2);
  assert.throws(()=>parseLogFileWithReport('{bad}'),/Invalid JSON/);
});
