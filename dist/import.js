const MAX_BYTES = 5 * 1024 * 1024;
const MAX_RUNS = 2000;
const MAX_MESSAGES = 500;
const MAX_CONTENT = 50000;
let batchSequence = 0;

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function string(value, fallback = '', limit = MAX_CONTENT) {
  if (value === null || value === undefined) return fallback;
  let result = typeof value === 'string' ? value : JSON.stringify(value);
  if (result === undefined) result = fallback;
  if (result.length > limit) throw new Error(`A text field exceeds the ${limit.toLocaleString()} character limit.`);
  return result;
}

function number(value) {
  if (value === null || value === undefined || value === '') return null;
  const result = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(result) && result >= 0 ? result : null;
}

function identifier(...values) {
  for (const value of values) {
    if (typeof value !== 'string' || !value.trim()) continue;
    if (value.length > 256) throw new Error('A correlation identifier exceeds the 256 character limit.');
    return value.trim();
  }
  return undefined;
}

function contentText(content) {
  if (object(content) && Array.isArray(content.parts)) return contentText(content.parts);
  if (object(content) && typeof content.text === 'string') return string(content.text);
  if (Array.isArray(content)) {
    return string(content.map(part => {
      if (typeof part === 'string') return part;
      if (object(part) && typeof part.text === 'string') return part.text;
      if (object(part) && object(part.text) && typeof part.text.value === 'string') return part.text.value;
      if (object(part) && Array.isArray(part.parts)) return contentText(part.parts);
      if (object(part) && (part.content_type || part.type)) return '[Non-text content omitted]';
      return '';
    }).filter(Boolean).join('\n'));
  }
  return string(content);
}

function message(value, index) {
  if (!object(value)) throw new Error(`Message ${index + 1} must be an object with a role and content.`);
  const originalRole = String(value.role || value.author?.role || 'user').toLowerCase();
  const role = ({human:'user', ai:'assistant', function:'tool', system:'assistant', developer:'assistant'})[originalRole]
    || (['user','assistant','tool'].includes(originalRole) ? originalRole : 'user');
  let content = contentText(value.content ?? value.text ?? value.message);
  if (originalRole === 'system' || originalRole === 'developer') content = string(`[${originalRole}] ${content}`);
  if (!content.trim()) throw new Error(`Message ${index + 1} has no readable text content.`);
  return {role, content};
}

function messages(value) {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) throw new Error('A transcript or messages field must be an array.');
  if (value.length > MAX_MESSAGES) throw new Error(`A run can contain at most ${MAX_MESSAGES} messages.`);
  return value.map(message);
}

function timestamp(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  const numeric = typeof value === 'number' ? value : typeof value === 'string' && /^\d+(\.\d+)?$/.test(value) ? Number(value) : null;
  const date = new Date(numeric === null ? value : numeric < 1e12 ? numeric * 1000 : numeric);
  if (Number.isNaN(date.getTime())) throw new Error('A run has an invalid timestamp. Use an ISO date or Unix timestamp.');
  return date.toISOString();
}

function status(value, hasError = false) {
  if (hasError) return 'error';
  const normalized = String(value || '').trim().toLowerCase();
  if (['error','failed','failure','fail'].includes(normalized)) return 'error';
  if (['warning','warn','partial'].includes(normalized)) return 'warning';
  if (['success','succeeded','completed','complete','ok','done'].includes(normalized)) return 'success';
  return 'unknown';
}

function duration(value) {
  if (value.duration !== null && value.duration !== undefined) return number(value.duration);
  if (value.durationMs !== null && value.durationMs !== undefined) {
    const ms = number(value.durationMs);
    return ms === null ? null : ms / 1000;
  }
  if (value.duration_ms !== null && value.duration_ms !== undefined) {
    const ms = number(value.duration_ms);
    return ms === null ? null : ms / 1000;
  }
  // Bare latency is treated as milliseconds, as in common request logs.
  const ms = number(value.latency ?? value.latency_ms);
  return ms === null ? null : ms / 1000;
}

function spans(value) {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) throw new Error('A spans field must be an array.');
  if (value.length > MAX_MESSAGES) throw new Error(`A run can contain at most ${MAX_MESSAGES} spans.`);
  return value.map((span, index) => {
    if (!object(span)) throw new Error(`Span ${index + 1} must be an object.`);
    return {
      id:identifier(span.id,span.spanId,span.span_id),
      parentId:identifier(span.parentId,span.parentSpanId,span.parent_id,span.parent_span_id),
      callId:identifier(span.callId,span.call_id),
      name:string(span.name || span.tool || `Step ${index + 1}`, '', 240),
      type:['llm','tool','agent'].includes(span.type) ? span.type : 'agent',
      status:status(span.status, Boolean(span.error)),
      duration:duration(span),
      start:number(span.start) ?? 0,
      attempt:number(span.attempt),
      tokens:number(span.tokens),
      input:string(span.input),
      output:string(span.output ?? span.error),
      ...(typeof span.outputCaptured === 'boolean' ? {outputCaptured:span.outputCaptured} : {}),
      ...(typeof span.captureWarning === 'string' && span.captureWarning.trim() ? {captureWarning:string(span.captureWarning,'',500)} : {}),
    };
  });
}

function isMessage(value) {
  return object(value) && (value.role !== undefined || value.author?.role !== undefined)
    && (value.content !== undefined || value.text !== undefined || value.message !== undefined);
}

function decodeJSON(text, filename) {
  if (/\.jsonl$/i.test(filename)) {
    const lines = text.split(/\r?\n/).filter(line => line.trim());
    return lines.map((line, index) => {
      try { return JSON.parse(line); }
      catch { throw new Error(`Invalid JSON on line ${index + 1}. Each JSONL line must contain one complete object.`); }
    });
  }
  try { return JSON.parse(text); }
  catch { throw new Error('Invalid JSON. Use a run, an array of runs, {"runs": [...]}, or {"messages": [...]}.'); }
}

function decodePlainText(text) {
  const transcript = [];
  let role = null;
  let buffer = [];
  function flush() {
    const content = buffer.join('\n').trim();
    if (content) transcript.push({role:role || 'user',content});
    buffer = [];
  }
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*(user|human|assistant|ai|tool|system):\s*(.*)$/i);
    if (match) {
      flush();
      role = ({human:'user',ai:'assistant',system:'assistant'})[match[1].toLowerCase()] || match[1].toLowerCase();
      buffer.push(match[1].toLowerCase() === 'system' ? `[system] ${match[2]}` : match[2]);
    } else buffer.push(line);
  }
  flush();
  return {messages:transcript};
}

function hash(text) {
  let result = 2166136261;
  for (let i = 0; i < text.length; i++) result = Math.imul(result ^ text.charCodeAt(i),16777619);
  return (result >>> 0).toString(36);
}

function chatGPTConversation(value) {
  if (!object(value.mapping)) return value;
  const mapping = value.mapping;
  const nodes = Object.keys(mapping);
  if (!nodes.length) throw new Error('This ChatGPT conversation has no message nodes.');
  let cursor = value.current_node;
  if (!cursor) {
    const leaves = nodes.filter(id => !Array.isArray(mapping[id]?.children) || !mapping[id].children.length);
    cursor = (leaves.length ? leaves : nodes).sort((a,b) => (Number(mapping[b]?.message?.create_time)||0) - (Number(mapping[a]?.message?.create_time)||0))[0];
  }
  const branch = [], seen = new Set();
  while (cursor !== null && cursor !== undefined) {
    if (typeof cursor !== 'string' || !Object.hasOwn(mapping,cursor)) throw new Error('The selected ChatGPT conversation branch refers to a missing message node.');
    if (seen.has(cursor)) throw new Error('The ChatGPT conversation contains a cycle in its message branch.');
    seen.add(cursor);
    const node = mapping[cursor];
    if (!object(node)) throw new Error('A ChatGPT conversation node is invalid.');
    if (object(node.message)) {
      const text = contentText(node.message.content);
      if (text.trim()) branch.push({role:node.message.author?.role || 'user',content:text});
    }
    cursor = node.parent;
  }
  branch.reverse();
  if (!branch.length) throw new Error('This ChatGPT conversation has no readable messages on its selected branch.');
  return {
    ...value,
    originalId:identifier(value.originalId,value.conversation_id,value.id),
    agent:value.agent || 'ChatGPT',
    timestamp:value.timestamp ?? value.create_time,
    messages:branch,
  };
}

function codexRollout(events,stats) {
  const groups = [], byTurn = new Map(), calls = new Map();
  let active = null, sessionTime = null, sessionId, traceId, model = null;
  const create = turnId => {
    if (turnId && byTurn.has(turnId)) return byTurn.get(turnId);
    // Some exports begin with a user item before the first turn_context. Its
    // later turn ID belongs to that pending request, rather than a new run.
    if (turnId && active && !active._turnId && !active._complete) {
      active._turnId=turnId;
      active.originalId=identifier(turnId) || active.originalId;
      byTurn.set(turnId,active);
      return active;
    }
    const group = {agent:'Codex',originalId:identifier(turnId,sessionId),traceId,timestamp:null,model,transcript:[],spans:[],_fallback:[],_turnId:turnId || null,_complete:false};
    groups.push(group);
    if (turnId) byTurn.set(turnId,group);
    return group;
  };
  const current = () => active && !active._complete ? active : (active=create());
  const addMessage = (group,role,content,order,fallback=false) => {
    const text = contentText(content);
    if (text.trim()) (fallback ? group._fallback : group.transcript).push({role,content:text,_order:order});
  };
  const outputError = payload => {
    if (payload.is_error === true || payload.isError === true) return true;
    let output = payload.output;
    if (typeof output === 'string' && output.trim().startsWith('{')) {try{output=JSON.parse(output);}catch{}}
    return object(output) && (output.is_error === true || output.isError === true);
  };
  events.forEach((event,order) => {
    if (!object(event) || !object(event.payload)) {stats.skippedEvents++;return;}
    const payload = event.payload;
    if (event.type === 'session_meta') {sessionTime=event.timestamp ?? payload.timestamp;sessionId=identifier(payload.session_id,payload.id);traceId=identifier(payload.traceId,payload.trace_id);return;}
    if (event.type === 'turn_context' || (event.type === 'event_msg' && payload.type === 'task_started')) {
      active = payload.turn_id ? create(payload.turn_id) : current();
      active.timestamp ??= payload.started_at ?? event.timestamp;
      active.traceId ??= identifier(payload.traceId,payload.trace_id);
      active.parentId ??= identifier(payload.parentId,payload.parent_id,payload.parent_span_id);
      if (typeof payload.model === 'string') active.model = model = payload.model;
      return;
    }
    if (event.type === 'response_item') {
      if (payload.type === 'message' && ['user','assistant','tool'].includes(payload.role)) {
        const group=current();group.timestamp ??= event.timestamp;
        group.traceId ??= identifier(payload.traceId,payload.trace_id);
        addMessage(group,payload.role,payload.content,order);
      } else if (['function_call','custom_tool_call'].includes(payload.type)) {
        const group=current();group.timestamp ??= event.timestamp;
        group.traceId ??= identifier(payload.traceId,payload.trace_id);
        const span={id:identifier(payload.id,payload.span_id),parentId:identifier(payload.parentId,payload.parent_id,payload.parent_span_id),callId:identifier(payload.callId,payload.call_id),name:payload.name || 'Tool call',type:'tool',status:'unknown',duration:null,start:0,input:payload.arguments ?? payload.input ?? '',output:'',outputCaptured:false};
        group.spans.push(span);
        if (payload.call_id) calls.set(payload.call_id,{span,group});
      } else if (['function_call_output','custom_tool_call_output'].includes(payload.type)) {
        const call=calls.get(payload.call_id),group=call?.group || current();
        group.timestamp ??= event.timestamp;
        if (call) {call.span.output=contentText(payload.output);call.span.outputCaptured=Object.hasOwn(payload,'output');call.span.status=outputError(payload)?'error':status(payload.status);}
        else stats.unmatchedOutputs++;
        addMessage(group,'tool',`${call?.span.name || 'Tool output'}\n${contentText(payload.output)}`,order);
      } else stats.skippedEvents++;
      return;
    }
    if (event.type === 'token_usage_record') {
      const group = payload.turn_id ? byTurn.get(payload.turn_id) : null;
      // This is an explicit per-turn cumulative measurement, never a sum of
      // duplicate token_count events or a session total assigned to every turn.
      const total=number(payload.turn_token_usage?.total_tokens);
      if (group && total !== null) group.tokens=total;
      else stats.skippedEvents++;
      return;
    }
    if (event.type !== 'event_msg') {stats.skippedEvents++;return;}
    if (['user_message','agent_message'].includes(payload.type)) {
      const group=current();group.timestamp ??= event.timestamp;
      addMessage(group,payload.type === 'user_message'?'user':'assistant',payload.message ?? payload.text,order,true);
    } else if (payload.type === 'task_complete') {
      const group=(payload.turn_id && byTurn.get(payload.turn_id)) || current();
      const ms=number(payload.duration_ms ?? payload.durationMs);
      if (ms !== null) group.duration=ms/1000;
      if (payload.status !== undefined) group.status=payload.status;
      if (payload.error) group.error=payload.error;
      if (payload.last_agent_message) addMessage(group,'assistant',payload.last_agent_message,order,true);
      group._complete=true;
    } else if (payload.type === 'error' || payload.type === 'task_failed') {
      const group=current();group.status='error';group.error=payload.message ?? payload.error ?? 'The log recorded an execution error.';
    } else stats.skippedEvents++;
  });
  return groups.map(group => {
    const messageKey=item=>`${item.role}\u0000${item.content.replace(/\s+/g,' ').trim()}`;
    const nativeMessages=new Set(group.transcript.map(messageKey)),fallbackMessages=new Set();
    const transcript=[...group.transcript,...group._fallback.filter(item=>{
      const key=messageKey(item);
      if (nativeMessages.has(key) || fallbackMessages.has(key)) {stats.duplicateMessages++;return false;}
      fallbackMessages.add(key);return true;
    })]
      .sort((a,b)=>a._order-b._order)
      .map(({role,content})=>({role,content}));
    const normalizedSpans=group.spans.map(span=>span.outputCaptured === false ? {...span,captureWarning:'No tool output was captured for this call in the imported log.'} : span);
    return {...group,spans:normalizedSpans,timestamp:group.timestamp ?? sessionTime,transcript,messages:undefined,_fallback:undefined};
  }).filter(group=>group.transcript.length || group.spans.length);
}

function isCodexRollout(values) {
  return values.some(value=>object(value) && object(value.payload) &&
    (['session_meta','turn_context'].includes(value.type) || value.type === 'response_item' && ['message','function_call','function_call_output','custom_tool_call','custom_tool_call_output'].includes(value.payload.type)));
}

/**
 * Normalize browser-local JSON, JSONL, or plain text logs. Explicit duration is
 * seconds; durationMs, duration_ms, and latency are milliseconds. Missing
 * telemetry remains null. No properties are copied wholesale from input.
 */
export function parseLogFileWithReport(text, filename = 'logs.json') {
  if (typeof text !== 'string' || !text.trim()) throw new Error('This file is empty. Choose a transcript or agent log file.');
  if (text.length > MAX_BYTES || new TextEncoder().encode(text).length > MAX_BYTES) throw new Error('This file is too large. Choose a file smaller than 5 MB.');
  const plain = /\.txt$/i.test(filename);
  let decoded = plain ? decodePlainText(text) : decodeJSON(text,filename);
  const stats={skippedEvents:0,duplicateMessages:0,unmatchedOutputs:0};
  const codex=Array.isArray(decoded) && isCodexRollout(decoded);
  const inputRecords=Array.isArray(decoded)?decoded.length:object(decoded)&&Array.isArray(decoded.runs)?decoded.runs.length:plain?decoded.messages.length:1;
  let values;
  if (Array.isArray(decoded)) values = codex ? codexRollout(decoded,stats) : decoded.length && decoded.every(isMessage) ? [{messages:decoded}] : decoded;
  else if (object(decoded) && Array.isArray(decoded.runs)) values = decoded.runs;
  else if (object(decoded)) values = [decoded];
  else throw new Error('Logs must contain a run object, an array of runs, or a messages array.');
  if (!values.length) throw new Error('No runs or messages were found in this file.');
  if (values.length > MAX_RUNS) throw new Error(`Import at most ${MAX_RUNS.toLocaleString()} runs at a time.`);
  const now = new Date().toISOString();
  const batch = `${hash(text)}-${++batchSequence}`;
  const mapping=values.some(value=>object(value)&&object(value.mapping));
  const runs=values.map((rawValue,index) => {
    const value=object(rawValue) ? chatGPTConversation(rawValue) : rawValue;
    if (!object(value)) throw new Error(`Run ${index + 1} must be an object.`);
    const transcript = messages(value.transcript ?? value.messages ?? value.conversation);
    const normalizedSpans = spans(value.spans);
    const measuredDuration = duration(value);
    const tokens = number(value.tokens ?? value.total_tokens ?? value.usage?.total_tokens);
    const cost = number(value.cost ?? value.total_cost ?? value.usage?.cost);
    if (!transcript.length && !normalizedSpans.length && !value.title && !value.name && !value.agent && measuredDuration === null && tokens === null && cost === null && !value.error) {
      throw new Error(`Run ${index + 1} has no recognizable log data. Include messages, a title, agent, spans, or telemetry.`);
    }
    const error = value.error ? string(object(value.error) ? value.error.message ?? value.error : value.error) : null;
    const firstUser = transcript.find(item => item.role === 'user')?.content;
    const fallbackTitle = firstUser ? firstUser.replace(/\s+/g,' ').slice(0,100) : `Imported run ${index + 1}`;
    const synthetic=value.synthetic === true || value.source === 'mock' || value.originSource === 'mock';
    return {
      id:`import-${batch}-${index + 1}`,
      originalId:identifier(value.originalId,value.run_id,value.id,value.span_id),
      traceId:identifier(value.traceId,value.trace_id),
      parentId:identifier(value.parentId,value.parentRunId,value.parent_run_id,value.parent_id,value.parent_span_id),
      agent:string(value.agent ?? value.agent_name ?? 'Imported agent','Imported agent',120),
      title:string(value.title ?? value.name ?? fallbackTitle,'',240),
      titleFromMessages:value.titleFromMessages === true || (value.title === undefined || value.title === null) && (value.name === undefined || value.name === null) && Boolean(firstUser),
      status:status(value.status,Boolean(error)),
      timestamp:timestamp(value.timestamp ?? value.created_at ?? value.started_at ?? value.create_time,now),
      duration:measuredDuration,
      tokens,
      cost,
      model:string(value.model ?? 'Not recorded','Not recorded',120),
      runtime:['local-rules','openai-sdk'].includes(value.runtime)?value.runtime:null,
      usageApplicable:value.usageApplicable!==false,
      executionLocation:['node','browser'].includes(value.executionLocation)?value.executionLocation:null,
      outcome:['resolved','escalated','needs_information','pending_approval'].includes(value.outcome)?value.outcome:'unknown',
      outcomeSource:['application','agent','human'].includes(value.outcomeSource)?value.outcomeSource:'not recorded',
      environment:['test','staging','production'].includes(value.environment)?value.environment:null,
      testData:value.testData===true,
      agentVersion:string(value.agentVersion ?? value.metadata?.agentVersion,'',80),
      conversationId:identifier(value.conversationId,value.conversation_id),
      ticketId:identifier(value.ticketId,value.ticket_id),
      channel:string(value.channel,'',80),
      scenario:string(value.scenario,'',120),
      connectedSourceId:identifier(value.connectedSourceId),
      captureFingerprint:identifier(value.captureFingerprint),
      source:'imported',
      synthetic,
      originSource:synthetic?'mock':value.originSource === 'transcript' || value.source === 'transcript'?'transcript':'imported',
      transcript,
      spans:normalizedSpans,
      error,
    };
  });
  const notes=[];
  if (mapping) notes.push('Only each conversation’s selected branch is imported; alternate branches are not included.');
  if (stats.skippedEvents) notes.push(`${stats.skippedEvents} internal or unused event records were omitted from the conversation view.`);
  if (stats.duplicateMessages) notes.push(`${stats.duplicateMessages} duplicate message event copies were omitted.`);
  if (stats.unmatchedOutputs) notes.push(`${stats.unmatchedOutputs} tool outputs had no matching call event in this file.`);
  const missingOutputs=runs.reduce((sum,run)=>sum+run.spans.filter(span=>span.outputCaptured===false).length,0);
  if (missingOutputs) notes.push(`${missingOutputs} tool calls have no captured output in this file; this does not establish that those calls failed.`);
  return {runs,report:{format:plain?'text':codex?'codex-jsonl':mapping?'chatgpt-json':/\.jsonl$/i.test(filename)?'jsonl':'json',inputRecords,acceptedRuns:runs.length,capturedMessages:runs.reduce((sum,run)=>sum+run.transcript.length,0),skippedEvents:stats.skippedEvents,notes}};
}

export function parseLogFile(text, filename = 'logs.json') {
  return parseLogFileWithReport(text,filename).runs;
}
