const MAX_RUNS = 2000;
const MAX_RULES = 100;

const DEFAULT_RULE = Object.freeze({
  id:'collection-default',name:'Default collection',agent:'all',enabled:true,
  collectMessages:true,collectTools:true,sampleSuccessPercent:100,redactSecrets:true,
});

export const DEFAULT_COLLECTION_RULES = Object.freeze([DEFAULT_RULE]);

function object(value) {return value !== null && typeof value === 'object' && !Array.isArray(value);}

function policyString(value,field,limit=120) {
  if (typeof value !== 'string' || !value.trim() || value.length>limit) throw new Error(`Collection rule ${field} must be a non-empty string of at most ${limit} characters.`);
  return value.trim();
}

function validateRules(rules) {
  if (!Array.isArray(rules) || rules.length>MAX_RULES) throw new Error(`Collection rules must be an array of at most ${MAX_RULES} policies.`);
  const ids=new Set();
  return rules.map((rule,index)=>{
    if (!object(rule)) throw new Error(`Collection rule ${index+1} must be a policy object.`);
    const value={id:policyString(rule.id,'ID'),name:policyString(rule.name,'name'),agent:policyString(rule.agent,'agent')};
    if (ids.has(value.id)) throw new Error('Collection rule IDs must be unique.');
    ids.add(value.id);
    for (const field of ['enabled','collectMessages','collectTools','redactSecrets']) {
      if (typeof rule[field] !== 'boolean') throw new Error(`Collection rule ${field} must be true or false.`);
      value[field]=rule[field];
    }
    if (!Number.isInteger(rule.sampleSuccessPercent) || rule.sampleSuccessPercent<0 || rule.sampleSuccessPercent>100) throw new Error('Successful-run sampling must be a whole percentage from 0 to 100.');
    value.sampleSuccessPercent=rule.sampleSuccessPercent;
    return value;
  });
}

function effectiveRule(agent,rules) {
  const enabled=rules.filter(rule=>rule.enabled);
  return enabled.findLast(rule=>rule.agent===agent && rule.agent!=='all') || enabled.findLast(rule=>rule.agent==='all') || null;
}

function hash(value) {
  let result=2166136261;
  for (let i=0;i<value.length;i++) result=Math.imul(result^value.charCodeAt(i),16777619);
  result^=result>>>16;result=Math.imul(result,0x7feb352d);
  result^=result>>>15;result=Math.imul(result,0x846ca68b);
  return (result^(result>>>16))>>>0;
}

function sampleIdentity(run) {
  for (const key of ['originalId','id']) if (typeof run[key]==='string' && run[key]) return run[key];
  return [run.agent,run.title,run.timestamp].map(value=>typeof value==='string'?value:'').join('\u0000');
}

function redact(text) {
  if (typeof text!=='string') return text;
  return text
    .replace(/(\bBearer\s+)[A-Za-z0-9._~+\/-]+=*/gi,'$1[REDACTED]')
    .replace(/((?:["']?)(?:[A-Za-z][A-Za-z0-9_-]*[_-])?(?:api[_-]?key|password|passwd|pwd|access[_-]?token|client[_-]?secret)(?:["']?)\s*[:=]\s*)(\[REDACTED\]|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[^\s,;}\]\r\n]+)/gi,(_match,prefix,value)=>{
      const quote=value[0]==='"'||value[0]==="'"?value[0]:'';
      return `${prefix}${quote}[REDACTED]${quote}`;
    })
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g,'[REDACTED]');
}

/** Apply policies to newly imported, normalized runs. This does not configure a live collector. */
export function applyCollectionRules(runs,rules=DEFAULT_COLLECTION_RULES) {
  if (!Array.isArray(runs) || runs.length>MAX_RUNS) throw new Error(`Apply collection rules to an array of at most ${MAX_RUNS} imported runs.`);
  const policies=validateRules(rules);
  const report={received:runs.length,accepted:0,sampledOut:0,redactedFields:0,omittedMessages:0,omittedSpans:0,notes:[]};
  const output=[];
  let contentOmitted=0,titlesOmitted=0,unmatchedRules=0;
  const cleanField=(target,key)=>{
    const before=target[key],after=redact(before);
    if (after!==before) {target[key]=after;report.redactedFields++;}
  };
  for (const input of runs) {
    if (!object(input)) throw new Error('Each imported run must be an object before applying collection rules.');
    const rule=effectiveRule(input.agent,policies);
    if (rule && input.status==='success' && hash(sampleIdentity(input))/4294967296>=rule.sampleSuccessPercent/100) {report.sampledOut++;continue;}
    let run;
    try {run=structuredClone(input);} catch {throw new Error('Imported runs must contain serializable log data.');}
    if (!rule) {unmatchedRules++;output.push(run);continue;}
    if (!rule.collectMessages && run.titleFromMessages === true && run.title!=='Imported run') {run.title='Imported run';titlesOmitted++;}
    if (rule.redactSecrets) for (const key of ['title','agent','model','agentVersion','conversationId','ticketId','channel','scenario']) cleanField(run,key);
    if (Array.isArray(run.transcript)) {
      const kept=run.transcript.filter(message=>rule.collectMessages && (rule.collectTools || message?.role!=='tool'));
      report.omittedMessages+=run.transcript.length-kept.length;
      run.transcript=kept;
      if (rule.redactSecrets) for (const message of run.transcript) if (object(message)) cleanField(message,'content');
    }
    if (Array.isArray(run.spans)) {
      const kept=run.spans.filter(span=>rule.collectTools || span?.type!=='tool');
      report.omittedSpans+=run.spans.length-kept.length;
      run.spans=kept;
      for (const span of run.spans) {
        if (!object(span)) continue;
        if (rule.redactSecrets) cleanField(span,'name');
        for (const key of ['input','output']) {
          if (!rule.collectMessages && typeof span[key]==='string' && span[key]) {span[key]='';contentOmitted++;}
          else if (rule.redactSecrets) cleanField(span,key);
        }
      }
    }
    if (rule.redactSecrets) cleanField(run,'error');
    output.push(run);
  }
  report.accepted=output.length;
  if (report.sampledOut) report.notes.push(`${report.sampledOut} successful runs were excluded by deterministic sampling. Errors, warnings, and unknown outcomes are always retained.`);
  if (report.redactedFields) report.notes.push(`Secret patterns were redacted in ${report.redactedFields} captured text fields. This is pattern-based redaction, not a guarantee that every secret is detected.`);
  if (report.omittedMessages) report.notes.push(`${report.omittedMessages} transcript messages were omitted by content collection settings.`);
  if (report.omittedSpans) report.notes.push(`${report.omittedSpans} tool execution spans were omitted by tool collection settings.`);
  if (contentOmitted) report.notes.push(`Message collection is disabled: content was also removed from ${contentOmitted} span input/output fields; execution metadata was retained.`);
  if (titlesOmitted) report.notes.push(`${titlesOmitted} message-derived titles were replaced with a generic label because message collection is disabled.`);
  if (unmatchedRules) report.notes.push(`${unmatchedRules} runs had no matching enabled rule and were imported unchanged.`);
  return {runs:output,report};
}

function requestedAgent(query,{state,rules,runs}) {
  if (/\b(?:all agents|every agent|globally|workspace[- ]wide)\b/i.test(query)) return 'all';
  const names=[...new Set([...runs.map(run=>run?.agent),...rules.map(rule=>rule.agent)].filter(name=>typeof name==='string'&&name!=='all'))];
  const lower=query.toLowerCase();
  const full=names.sort((a,b)=>b.length-a.length).find(name=>lower.includes(name.toLowerCase()));
  if (full) return full;
  for (const name of names) {
    const short=name.replace(/\s+agent$/i,'').toLowerCase();
    if (short && new RegExp(`\\b${short.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}\\b`,'i').test(query)) return name;
  }
  const explicit=query.match(/\b(?:for|on)\s+([a-z][a-z0-9 _-]*?)(?:\s+(?:imports?|logs?|runs?))?\s*[.!?]?$/i);
  if (explicit && !/^(?:all|successful|success|new|imported)(?:\s|$)/i.test(explicit[1])) return null;
  return typeof state?.agent==='string' ? state.agent : 'all';
}

/** Build a reviewable policy draft from bounded supported phrases. Never applies it. */
export function interpretCollectionQuery(query,context={}) {
  const text=String(query||'').trim().slice(0,2000),q=text.toLowerCase().replace(/[’‘]/g,"'");
  const sampling=/\b(?:sample|sampling|keep|retain)\b/.test(q) && /(?:%|\bpercent\b)/.test(q);
  const redactRequest=/\b(?:redact|redacting|redaction|mask|masking)\b/.test(q) && /\b(?:secrets?|credentials?|passwords?|api[-_ ]?keys?)\b/.test(q);
  const contentRequest=/\b(?:collect|collecting|capture|capturing|record|recording)\b/.test(q) && /\b(?:messages?|prompts?|responses?|transcripts?|tools?|tool calls?|content)\b/.test(q);
  const navigation=/\b(?:collection (?:rules?|polic(?:y|ies)|settings)|(?:show|list|view) (?:the )?(?:collection|sampling) rules)\b/.test(q);
  if (!sampling && !redactRequest && !contentRequest && !navigation) return null;
  const suggestions=['Show collection rules','Redact secrets from imported logs','Sample 25% of successful runs'];
  let rules;
  try {rules=validateRules(context.rules ?? DEFAULT_COLLECTION_RULES);} catch(error) {return {page:'collection',understood:false,response:error.message,suggestions};}
  if (!sampling && !redactRequest && !contentRequest) return {page:'collection',understood:true,response:`Showing ${rules.length} collection rules. These rules affect new local imports; they do not configure a running agent or collector.`,suggestions};
  const runs=Array.isArray(context.runs)?context.runs:[];
  const agent=requestedAgent(text,{state:context.state,rules,runs});
  if (agent===null) return {page:'collection',understood:false,response:'I could not match that agent to the loaded data or collection rules. Use its exact name, or say “for all agents.”',suggestions};
  const existing=rules.findLast(rule=>rule.agent===agent);
  const base=existing || effectiveRule(agent,rules) || DEFAULT_RULE;
  const rule={...base,id:existing?.id || (agent==='all'?'collection-default':`collection-agent-${hash(agent).toString(36)}`),name:existing?.name || (agent==='all'?'Workspace collection':`${agent} collection`).slice(0,120),agent,enabled:true};
  const changes=[];
  const stopPattern=/\b(?:stop|disable|omit|exclude|without|don't|do not)\b/;
  let inheritedStop=false;
  const clauses=q.split(/\b(?:and|then|also|but)\b|[;\n]|[.!?](?:\s|$)/).map(value=>{
    if (/\b(?:collect|collecting|capture|capturing|record|recording|redact|redacting|mask|masking)\b/.test(value)) inheritedStop=stopPattern.test(value);
    return {text:value,stop:inheritedStop};
  });
  const stopped=pattern=>clauses.findLast(clause=>pattern.test(clause.text))?.stop ?? false;
  if (redactRequest) {rule.redactSecrets=!stopped(/\b(?:secrets?|credentials?|passwords?|api[-_ ]?keys?)\b/);changes.push(`${rule.redactSecrets?'enable':'disable'} secret-pattern redaction`);}
  if (contentRequest) {
    const tools=/\b(?:tools?|tool calls?|tool outputs?)\b/.test(q);
    const messageContent=/\b(?:messages?|prompts?|responses?|transcripts?)\b/.test(q) || (!tools && /\bcontent\b/.test(q));
    if (tools) {rule.collectTools=!stopped(/\btools?\b/);changes.push(`${rule.collectTools?'capture':'omit'} tool calls`);}
    if (messageContent) {rule.collectMessages=!stopped(/\b(?:messages?|prompts?|responses?|transcripts?|content)\b/);changes.push(`${rule.collectMessages?'capture':'omit'} message content`);}
  }
  if (sampling) {
    const match=q.match(/(\d+(?:\.\d+)?)\s*(?:%|percent\b)/);
    const percent=match?Number(match[1]):NaN;
    if (!Number.isInteger(percent) || percent<0 || percent>100) return {page:'collection',understood:false,response:'Choose a whole sampling percentage from 0% to 100%. Only successful runs are sampled; errors, warnings, and unknown outcomes are always kept.',suggestions};
    if (/\b(?:failed|failures?|errors?|warnings?|unknown)\b/.test(q) && !/\b(?:keep|preserve|retain) (?:all )?(?:failed|failures?|errors?|warnings?|unknown)\b/.test(q)) return {page:'collection',understood:false,response:'Collection sampling only applies to successful runs. Errors, warnings, and unknown outcomes are always retained.',suggestions};
    rule.sampleSuccessPercent=percent;changes.push(`retain ${percent}% of successful runs`);
  }
  if (!changes.length) return {page:'collection',understood:false,response:'I can draft message collection, tool collection, secret redaction, or successful-run sampling changes. Choose one of those settings.',suggestions};
  return {page:'collection',understood:true,response:`Draft for ${agent==='all'?'all agents':agent}: ${changes.join('; ')}. Review before applying. It affects future imports only; existing runs and live agents are unchanged.`,suggestions,draft:{kind:'collection',rule}};
}
