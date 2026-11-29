/** Local demo query routing. No requests leave the browser. */
import {formatDuration} from './format.js';
export const DEFAULT_STATE = Object.freeze({
  page: 'overview', metric: 'volume', range: '7d', status: 'all',
  agent: 'all', source: 'all', search: '', chart: 'line', groupBy: 'time', selectedRunId: null, showHealth: false,
  minDuration: null, minCost: null, minTokens: null,
  outcome:'all',version:'all',environment:'all',toolErrors:false,serviceView:'',
  runtime:'all',
  connectionId:'all',
});

const AGENT_NAMES = ['Research agent', 'Support agent', 'Code agent', 'Orchestrator'];
const RANGE_MS = { '24h': 86400000, '7d': 604800000, '30d': 2592000000 };
const measured = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const stamp = run => Date.parse(run.timestamp);
const money = value => `$${value.toFixed(2)}`;
const seconds = value => formatDuration(value,{missing:'not measured'});
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isSynthetic = run => run.source === 'mock' || run.synthetic === true;
const hasConversation = run => Array.isArray(run.transcript) && run.transcript.length > 0;

export function getFilteredRuns(runs, state = DEFAULT_STATE) {
  const source = Array.isArray(runs) ? runs : [];
  const timestamps = source.map(stamp).filter(Number.isFinite);
  const anchor = timestamps.length ? Math.max(...timestamps) : 0;
  const cutoff = RANGE_MS[state.range] ? anchor - RANGE_MS[state.range] : -Infinity;
  const needle = String(state.search || '').toLowerCase().trim().slice(0, 1000);
  return source.filter(run => {
    if (!Number.isFinite(stamp(run)) || stamp(run) < cutoff) return false;
    if (state.agent && state.agent !== 'all' && run.agent !== state.agent) return false;
    if (state.status && state.status !== 'all' && run.status !== state.status) return false;
    if (state.outcome && state.outcome !== 'all' && run.outcome !== state.outcome) return false;
    if (state.version && state.version !== 'all' && run.agentVersion !== state.version) return false;
    if (state.runtime && state.runtime !== 'all' && run.runtime !== state.runtime) return false;
    if (state.connectionId && state.connectionId !== 'all' && run.connectedSourceId !== state.connectionId) return false;
    if (state.environment && state.environment !== 'all' && run.environment !== state.environment) return false;
    if (state.toolErrors && !(run.spans||[]).some(span=>span.type==='tool'&&span.status==='error')) return false;
    for (const [filter, field] of [['minDuration', 'duration'], ['minCost', 'cost'], ['minTokens', 'tokens']]) {
      if (measured(state[filter]) && (!measured(run[field]) || run[field] <= state[filter])) return false;
    }
    if (state.source && state.source !== 'all') {
      if (state.source === 'mock' && !isSynthetic(run)) return false;
      if (state.source === 'recorded' && (!['transcript', 'imported'].includes(run.source) || isSynthetic(run))) return false;
      if (!['mock', 'recorded'].includes(state.source) && run.source !== state.source) return false;
    }
    if (needle) {
      const haystack = [run.id,run.originalId,run.traceId,run.conversationId,run.ticketId,run.title,run.agent,run.model,run.error,run.agentVersion,run.scenario,
        ...(run.transcript || []).map(message => message.content),...(run.spans||[]).flatMap(span=>[span.name,span.status==='error'?span.output:''])].join(' ').toLowerCase();
      if (!haystack.includes(needle)) return false;
    }
    return true;
  }).sort((a, b) => stamp(b) - stamp(a));
}

export function summarize(runs = []) {
  const total = runs.length;
  const success = runs.filter(run => run.status === 'success').length;
  const errors = runs.filter(run => run.status === 'error').length;
  const warnings = runs.filter(run => run.status === 'warning').length;
  const outcomesMeasured = success + errors + warnings;
  const unknown = total - outcomesMeasured;
  const durations = runs.map(run => run.duration).filter(measured).sort((a, b) => a - b);
  return {
    total, success, errors, warnings, unknown, outcomesMeasured,
    successRate: outcomesMeasured ? success / outcomesMeasured * 100 : null,
    avgDuration: durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : null,
    p95: durations.length ? durations[Math.ceil(durations.length * 0.95) - 1] : null,
    cost: runs.reduce((sum, run) => sum + (measured(run.cost) ? run.cost : 0), 0),
    tokens: runs.reduce((sum, run) => sum + (measured(run.tokens) ? run.tokens : 0), 0),
    measured: durations.length,
    costMeasured: runs.filter(run => measured(run.cost)).length,
    tokensMeasured: runs.filter(run => measured(run.tokens)).length,
    usageNotApplicable:runs.filter(run=>run.usageApplicable===false).length,
  };
}

function scopeDescription(state) {
  const agent = state.agent === 'all' ? 'all agents' : state.agent;
  const range = { '24h': 'the last 24 hours', '7d': 'the last 7 days', '30d': 'the last 30 days', all: 'all available dates' }[state.range] || 'all available dates';
  const source = { mock: 'demo data', transcript: 'chat transcripts', imported: 'imported logs', recorded: 'chat transcripts and non-demo imports' }[state.source];
  const numeric = [measured(state.minDuration) ? `duration > ${state.minDuration}s` : '', measured(state.minCost) ? `cost > $${state.minCost}` : '', measured(state.minTokens) ? `tokens > ${state.minTokens}` : ''].filter(Boolean);
  return `${agent}, ${range}${source ? `, ${source}` : ''}${numeric.length ? `, ${numeric.join(', ')}` : ''}`;
}

function suggestionsFor(state) {
  if (state.status === 'error' || state.metric === 'errors') return ['Open the latest failed run', 'Compare errors by agent', 'Show all runs'];
  if (state.page === 'conversations') return ['Open the latest conversation', 'Show failed runs', 'Show the overview'];
  if (state.metric === 'latency') return ['Open the slowest run', 'Compare latency by agent', 'Show failed runs'];
  if (state.metric === 'cost') return ['Open the most expensive run', 'Compare cost by agent', 'Show token usage'];
  return ['Show latency by agent', 'Show failed runs', 'Compare cost by agent'];
}

function healthResponse(runs, state, query) {
  const summary = summarize(runs);
  const messageCount = runs.reduce((sum, run) => sum + (Array.isArray(run.transcript) ? run.transcript.length : 0), 0);
  const conversations = runs.filter(hasConversation).length;
  const synthetic = runs.filter(isSynthetic).length;
  const chats = runs.filter(run => run.source === 'transcript' && !isSynthetic(run)).length;
  const imports = runs.filter(run => run.source === 'imported' && !isSynthetic(run)).length;
  const scope = scopeDescription(state);
  const coverage = `Captured measurements: duration ${summary.measured}/${summary.total}, tokens ${summary.tokensMeasured}/${summary.total}, cost ${summary.costMeasured}/${summary.total}, and execution outcomes ${summary.outcomesMeasured}/${summary.total}.`;
  let response = summary.total
    ? `For ${scope}, there are ${summary.total} records with ${messageCount} captured messages across ${conversations} conversations: ${synthetic} demo records, ${chats} chat transcripts, and ${imports} non-demo imports. ${coverage}`
    : `No records match ${scope}. This view has 0 captured messages. ${coverage} Check the source and date filters, or import a log; an empty view alone does not establish that an agent failed.`;
  if (/\b(?:cost|spend|price)\b/.test(query)) {
    response += summary.usageNotApplicable===summary.total&&summary.total
      ? ' API cost and token usage do not apply to these local rule-based executions. No language model was called.'
      : summary.costMeasured < summary.total
      ? ` ${summary.total - summary.costMeasured} record${summary.total - summary.costMeasured === 1 ? ' has' : 's have'} no captured cost. Token counts alone do not establish a price; missing cost stays unmeasured.`
      : summary.total ? ' Every matching record has a captured cost. An explicit zero is preserved as zero.' : ' No matching cost records are available.';
  }
  response += ' This checks only records loaded in this browser. No live collector or remote ingestion connection has been checked.';
  return response;
}

/** Route supported phrases into a small, inspectable view-state patch. */
function routeQuery(query, state = DEFAULT_STATE, runs = []) {
  const text = String(query || '').trim().slice(0, 2000);
  const q = text.toLowerCase().replace(/[’‘]/g, "'");
  const current = { ...DEFAULT_STATE, ...state };
  const patch = {};
  let recognized = false;
  let reset = false;
  const set = (key, value) => { patch[key] = value; recognized = true; };
  const conversationRequested = /\b(?:conversations?|transcripts?|chats?)\b/.test(q);
  const investigationConcern = /\b(?:what went wrong|what needs attention|what's wrong|what is wrong|what happened|something (?:broke|is wrong))\b/.test(q);
  const healthRequested = /\b(?:coverage|data (?:health|quality|gaps?)|capture (?:health|completeness)|setup|set up|getting started|onboard(?:ing)?|can i trust (?:this |the |my )?data|what(?:'s| is) missing|how complete)\b/.test(q)
    || (/\b(?:cost|tokens?|telemetry|traces?|data|inputs?|outputs?|measurements?)\b/.test(q) && /\b(?:missing|unavailable|not captured|not recorded|no traces?|no data|not showing|gaps?)\b/.test(q))
    || (current.showHealth && /^(?:and |what about |how about ).*\b(?:cost|tokens?|duration|latency|messages?|outcomes?|missing|coverage)\b/.test(q));

  if (!q) return { patch, response: 'Ask about run volume, failures, latency, cost, tokens, or conversations. For example: “Compare latency by agent.”', suggestions: suggestionsFor(current) };
  if (/\b(reset|start over|clear (?:all )?filters|reset (?:the )?view)\b/.test(q)) {
    Object.assign(patch, DEFAULT_STATE);
    recognized = true;
    reset = true;
  }

  const showAll = /\b(?:show|see|view|include) (?:me )?all (?:the )?(?:runs|agents|data|results)\b/.test(q);
  if (showAll) {
    set('status', 'all'); set('agent', 'all'); set('search', ''); set('selectedRunId', null);
    set('minDuration', null); set('minCost', null); set('minTokens', null);
    if (/\b(?:data|results|runs)\b/.test(q)) set('source', 'all');
    if (/\b(?:runs|results)\b/.test(q)) set('page', 'runs');
  }
  if (/\b(?:all (?:time|dates)|entire history|any time)\b/.test(q)) set('range', 'all');
  else if (/\b(?:24\s*(?:h|hours?)|today|past day|last day)\b/.test(q)) set('range', '24h');
  else if (/\b(?:30\s*(?:d|days?)|past month|last month|this month)\b/.test(q)) set('range', '30d');
  else if (/\b(?:7\s*(?:d|days?)|past week|last week|this week|weekly)\b/.test(q)) set('range', '7d');

  const demoExcluded = /\b(?:hide|exclude|excluding|without|no)\s+(?:the\s+)?(?:demo|mock|sample|synthetic)(?:\s+(?:runs?|data|logs?|conversations?))?\b|\b(?:don't|do not)\s+(?:show|include)\s+(?:the\s+)?(?:demo|mock|sample|synthetic)\b/.test(q);
  if (/\b(?:all sources|include (?:the )?(?:demo|mock|sample)(?: data| runs?| logs?)?)\b/.test(q)) set('source', 'all');
  else if (/\b(?:(?:this|our|my) chats?|(?:this|our) conversations?|(?:this|our) transcripts?)\b/.test(q)) set('source', 'transcript');
  else if (/\b(?:only (?:the )?imported (?:logs?|runs?|data|conversations?)|my imports|imported (?:logs?|runs?|data|conversations?) only)\b/.test(q)) set('source', 'imported');
  else if (demoExcluded || /\b(?:real|recorded|non-demo) (?:logs?|runs?|data|conversations?)\b/.test(q)) set('source', 'recorded');
  else if (/\b(?:demo|mock|sample|synthetic) (?:runs?|data|logs?|conversations?)\b/.test(q)) set('source', 'mock');

  if (/\b(?:all agents|every agent|across agents|by agent|per agent|each agent)\b/.test(q)) set('agent', 'all');
  else {
    const agentNames = [...new Set([...runs.map(run => run.agent).filter(name => typeof name === 'string' && name), ...AGENT_NAMES])];
    const requestedAgent = agentNames.sort((a, b) => b.length - a.length).find(name => {
      const aliases = [name.toLowerCase()];
      if (AGENT_NAMES.includes(name)) aliases.push(name.split(' ')[0].toLowerCase());
      if (name === 'Orchestrator') aliases.push('orchestration');
      return aliases.some(alias => new RegExp(`(?:^|[^a-z0-9])${escapeRegex(alias)}(?:$|[^a-z0-9])`).test(q));
    });
    if (requestedAgent) set('agent', requestedAgent);
  }

  if (/\b(?:overview|dashboard|home|what's happening|how are (?:my |the )?agents|summary|summarize|health)\b/.test(q)) set('page', 'overview');
  if (/\b(?:runs|traces|executions|logs)\b/.test(q)) set('page', 'runs');
  if (conversationRequested) set('page', 'conversations');
  const visual = /\b(?:charts?|graphs?|plots?|analytics|trends?|compare|comparison|distribution|breakdown)\b/.test(q);
  if (visual) set('page', 'analytics');

  const errorWords = investigationConcern || /\b(?:errors?|failures?|fail|failed|failing|broken)\b/.test(q);
  const errorExcluded = /\b(?:no|without|exclude|excluding|hide)\s+(?:the\s+)?(?:errors?|failures?|failed(?:\s+runs)?)\b|\b(?:don't|do not|not)\s+(?:show|include|display)\s+(?:me\s+)?(?:the\s+)?(?:errors?|failures?|failed)\b/.test(q);
  const successWords = /\b(?:successful|success(?:es)?|succeeded|passing)\b/.test(q);
  const compareStatuses = errorWords && successWords && /\b(?:compare|versus|vs|both|and)\b/.test(q);
  if (compareStatuses) {
    set('status', 'all'); set('metric', 'errors'); set('page', 'analytics');
  } else if (errorExcluded) {
    set('status', 'success'); set('page', conversationRequested ? 'conversations' : 'runs');
  } else if (errorWords) {
    // A rate/trend compares failures to the full selected population.
    if (visual || /\b(?:rate|percentage|percent)\b/.test(q)) {
      set('metric', 'errors'); set('status', 'all'); set('page', 'analytics');
    } else {
      set('status', 'error'); set('page', conversationRequested ? 'conversations' : 'runs');
    }
  } else if (successWords) {
    set('status', 'success'); set('page', conversationRequested ? 'conversations' : 'runs');
  }
  if (/\b(?:unknown (?:status|outcomes?)|unmeasured outcomes?|unrecorded outcomes?)\b/.test(q)) {
    set('status', 'unknown'); set('page', conversationRequested ? 'conversations' : 'runs');
  }

  let requestedMetric = null;
  if (/\b(?:latency|duration|slow(?:est|er|ing)?|speed|response time|p95|p50|fast(?:est|er)?)\b/.test(q)) requestedMetric = 'latency';
  else if (/\b(?:cost|costs|spend|spending|expensive|price|pricing|budget|dollars?)\b/.test(q)) requestedMetric = 'cost';
  else if (/\b(?:tokens?|token usage)\b/.test(q)) requestedMetric = 'tokens';
  else if (/\b(?:volume|traffic|throughput|activity|run count|how many)\b/.test(q) && !errorWords) requestedMetric = 'volume';
  if (requestedMetric) {
    set('metric', requestedMetric);
    if (!/\b(?:open|inspect|drill into)\b/.test(q)) set('page', 'analytics');
  }

  if (/\b(?:by agent|per agent|each agent|across agents|compare agents|agent comparison)\b/.test(q)) {
    set('groupBy', 'agent'); set('chart', 'bar'); set('page', 'analytics');
  } else if (/\b(?:over time|by (?:day|hour|time)|timeline|trend)\b/.test(q)) set('groupBy', 'time');
  if (/\bwhich agent\b/.test(q) && (requestedMetric || errorWords)) {
    set('agent', 'all'); set('groupBy', 'agent'); set('chart', 'bar'); set('page', 'analytics');
  }
  if (/\b(?:bar (?:chart|graph)|bars)\b/.test(q)) set('chart', 'bar');
  else if (/\b(?:line (?:chart|graph)|lines)\b/.test(q)) { set('chart', 'line'); set('groupBy', 'time'); }

  const searchMatch = text.match(/\b(?:search|find|look for)\s+["“]([^"”]+)["”]/i);
  if (searchMatch) {
    set('search', searchMatch[1].slice(0, 1000)); set('page', 'runs');
  } else if (/\b(?:clear|remove) (?:the )?search\b/.test(q)) set('search', '');

  // Bounded numeric predicates, never executable query text.
  const durationFilter = q.match(/\b(?:slower than|taking (?:more than|over)|(?:duration|latency|response time)\s*(?:>|over|above|greater than|more than))\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(milliseconds?|ms|seconds?|secs?|s)?\b/);
  const costFilter = q.match(/\b(?:cost|spend|spending)\s*(?:>|over|above|greater than|more than)\s*\$?\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\b/);
  const tokenFilter = q.match(/\b(?:tokens?\s*(?:>|over|above|greater than|more than)\s*|(?:using |with )?(?:more than|over|above|>)\s*)([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*tokens?\b/)
    || q.match(/\btokens?\s*(?:>|over|above|greater than|more than)\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\b/);
  if (durationFilter && measured(Number(durationFilter[1]))) set('minDuration', Number(durationFilter[1]) / (/^(?:ms|milliseconds?)$/.test(durationFilter[2] || '') ? 1000 : 1));
  if (costFilter && measured(Number(costFilter[1]))) set('minCost', Number(costFilter[1]));
  if (tokenFilter && measured(Number(tokenFilter[1]))) set('minTokens', Number(tokenFilter[1]));
  if (['minDuration', 'minCost', 'minTokens'].some(key => measured(patch[key]))) set('page', visual ? 'analytics' : 'runs');

  if (healthRequested) {
    set('page', 'overview'); set('showHealth', true); set('selectedRunId', null);
    const healthState = { ...current, ...patch };
    return { patch, response: healthResponse(getFilteredRuns(runs, healthState), healthState, q), suggestions: ['Show our chats', 'Show only imported logs', 'Show latency by agent'] };
  }

  // A fresh workspace request dismisses an unrelated run inspection.
  if (recognized) patch.selectedRunId = null;
  const next = { ...current, ...patch };
  const filtered = getFilteredRuns(runs, next);
  const summary = summarize(filtered);
  const runId = text.match(/\b(?:run|trace)[-_][a-z0-9-]+\b/i)?.[0];
  const explainRequested = /\b(?:why|explain|analy[sz]e|what (?:went wrong|happened|failed))\b/.test(q);
  const refersToSelected = /\b(?:this|it|that|selected|the run|what went wrong|what happened)\b/.test(q) || /^(?:explain|analy[sz]e)(?: (?:this )?run)?[?!.]*$/.test(q);
  if (explainRequested && current.selectedRunId && refersToSelected && (!patch.source || patch.source === current.source) && (!runId || runId.toLowerCase() === current.selectedRunId.toLowerCase())) {
    const selectedRun = runs.find(run => run.id === current.selectedRunId);
    if (selectedRun) {
      const failedStep = (selectedRun.spans || []).find(span => span.status === 'error');
      const reason = selectedRun.error || failedStep?.output;
      const detail = selectedRun.status === 'error'
        ? `${reason ? `Recorded error: ${reason}.` : 'The recorded status is failed, but no error details were captured.'}${failedStep ? ` The failing step was “${failedStep.name}” (${seconds(failedStep.duration)}).` : ''}`
        : selectedRun.status === 'warning'
          ? `This run completed with a warning.${reason ? ` Recorded detail: ${reason}.` : ''}`
          : selectedRun.status === 'success'
            ? 'This run has no recorded failure. Open its transcript to inspect the conversation.'
            : 'No execution outcome was recorded. A transcript alone does not establish success or failure.';
      const provenance = isSynthetic(selectedRun) ? 'This is sample telemetry.' : selectedRun.source === 'transcript' ? 'Only recorded transcript data is available.' : 'This explanation uses the imported log fields.';
      return { patch: { selectedRunId: selectedRun.id, page: current.page === 'conversations' ? 'conversations' : 'runs' }, response: `“${selectedRun.title}”: ${detail} ${provenance}`, suggestions: ['Show failed runs', 'Open the slowest run', 'Show all runs'] };
    }
  }
  let selected = null;
  const openRequested = /\b(?:open|inspect|drill into)\b|\bshow (?:me )?(?:the )?(?:slowest|most expensive)\b|\bshow (?:me )?(?:the )?(?:latest|last)(?: (?:failed|successful))? (?:run|trace|log|execution|conversation|transcript|chat)\b/.test(q);
  const conversationSelection = conversationRequested || (next.page === 'conversations' && !/\b(?:runs?|traces?|logs?|executions?)\b/.test(q));
  const candidates = conversationSelection ? filtered.filter(hasConversation) : filtered;
  if (runId) {
    patch.selectedRunId = null;
    selected = runs.find(run => run.id.toLowerCase() === runId.toLowerCase());
    recognized = true;
    if (!selected) return { patch, response: `I couldn't find ${runId} in the loaded dataset. Choose a run from the list or ask to open the latest run.`, suggestions: ['Show all runs', 'Open the latest run'] };
  } else if (openRequested) {
    patch.selectedRunId = null;
    recognized = true;
    if (/\b(?:slowest|longest)\b/.test(q)) selected = candidates.filter(run => measured(run.duration)).sort((a, b) => b.duration - a.duration)[0];
    else if (/\b(?:most expensive|highest cost|costliest)\b/.test(q)) selected = candidates.filter(run => measured(run.cost)).sort((a, b) => b.cost - a.cost)[0];
    else selected = candidates[0];
    if (!selected) return { patch, response: `There are no matching ${conversationSelection ? 'conversations' : 'runs'}${/\b(?:slowest|longest|most expensive|highest cost|costliest)\b/.test(q) ? ' with the required measurements' : ''} to open for ${scopeDescription(next)}. Try clearing the filters or expanding the date range.`, suggestions: ['Show all runs', 'Show the overview'] };
  }
  if (selected) {
    patch.selectedRunId = selected.id;
    patch.page = conversationSelection ? 'conversations' : 'runs';
    const sourceDescription = selected.source === 'mock' ? 'This is a sample run' : selected.source === 'transcript' ? 'This is a chat transcript' : isSynthetic(selected) ? 'This is an imported demo log' : 'This is an imported log';
    const outcome = ['success', 'error', 'warning'].includes(selected.status) ? selected.status : 'outcome unrecorded';
    return { patch, response: `Opened “${selected.title}” (${selected.id}). ${sourceDescription} from ${selected.agent}: ${outcome}, duration ${seconds(selected.duration)}${selected.usageApplicable===false?', API cost not applicable':measured(selected.cost) ? `, cost ${money(selected.cost)}` : ', cost not measured'}. You can inspect its available transcript and recorded steps.`, suggestions: ['Show failed runs', 'Compare latency by agent', 'Show all runs'] };
  }

  if (!recognized) return {
    patch: {},
    response: 'This demo understands requests about runs, failures, latency, cost, tokens, and conversations. Try “Show failed support runs” or “Compare cost by agent.” You can also import a transcript from the data menu.',
    suggestions: ['Show failed runs', 'Show latency by agent', 'Show conversations'],
  };

  if (!summary.total) return { patch, response: `No runs match ${scopeDescription(next)}${next.status !== 'all' ? ` with status ${next.status}` : ''}${next.search ? ` matching “${next.search}”` : ''}. The workspace shows this empty result; try clearing the filters.`, suggestions: ['Show all runs', 'Show the overview', 'Show all dates'] };

  let response;
  const scope = scopeDescription(next);
  const unknownNote = summary.unknown ? ` ${summary.unknown} execution outcome${summary.unknown === 1 ? ' is' : 's are'} unrecorded.` : '';
  if (reset) response = `Reset the workspace. Showing ${summary.total} runs for ${scope}.${unknownNote}`;
  else if (next.page === 'conversations') {
    const conversations = filtered.filter(hasConversation);
    const chat = conversations.filter(run => run.source === 'transcript' && !isSynthetic(run)).length;
    const demo = conversations.filter(isSynthetic).length;
    const imported = conversations.length - chat - demo;
    response = `Showing ${conversations.length} conversations for ${scope}: ${demo} demo conversation${demo === 1 ? '' : 's'}, ${chat} chat transcript${chat === 1 ? '' : 's'}, and ${imported} imported conversation${imported === 1 ? '' : 's'}. Telemetry-only logs are excluded. Select a conversation to follow the exchange and its recorded steps.`;
  } else if (next.status === 'error' && next.page === 'runs') {
    const groups = {};
    for (const run of filtered) groups[run.agent] = (groups[run.agent] || 0) + 1;
    const top = Object.entries(groups).sort((a, b) => b[1] - a[1])[0];
    response = `Found ${summary.errors} failed run${summary.errors === 1 ? '' : 's'} for ${scope}. ${top ? `${top[0]} has ${top[1]} of them. ` : ''}Select a run to inspect the error and the step where it occurred.`;
  } else if (next.page === 'analytics') {
    const metricText = {
      volume: `${summary.total} runs`,
      latency: `average duration ${seconds(summary.avgDuration)} and p95 ${seconds(summary.p95)}`,
      cost: summary.usageNotApplicable===summary.total&&summary.total?'API cost not applicable; no language model was used':summary.costMeasured ? `${money(summary.cost)} total recorded cost` : 'cost not measured',
      tokens: summary.usageNotApplicable===summary.total&&summary.total?'API tokens not applicable; no language model was used':summary.tokensMeasured ? `${summary.tokens.toLocaleString('en-US')} recorded tokens` : 'token usage not measured',
      errors: summary.outcomesMeasured ? `${summary.errors} failed runs out of ${summary.outcomesMeasured}${summary.unknown ? ' recorded outcomes' : ''} (${(summary.errors / summary.outcomesMeasured * 100).toFixed(1)}%)${summary.unknown ? `; ${summary.unknown} outcome${summary.unknown === 1 ? '' : 's'} unrecorded` : ''}` : 'execution outcomes not recorded',
    }[next.metric];
    response = `Showing ${next.metric} ${next.groupBy === 'agent' ? 'by agent' : 'over time'} for ${scope}: ${metricText}.`;
    if (next.groupBy === 'agent') {
      const grouped = new Map();
      filtered.forEach(run => { if (!grouped.has(run.agent)) grouped.set(run.agent, []); grouped.get(run.agent).push(run); });
      const ranked = [...grouped].map(([agent, list]) => {
        const s = summarize(list);
        const value = { volume: s.total, latency: s.avgDuration, cost: s.costMeasured ? s.cost : null, tokens: s.tokensMeasured ? s.tokens : null, errors: s.outcomesMeasured ? s.errors : null }[next.metric];
        return { agent, value };
      }).filter(item => item.value !== null).sort((a, b) => b.value - a.value);
      if (ranked[0]) response += ` ${ranked[0].agent} has the highest ${next.metric === 'latency' ? 'average duration' : next.metric}.`;
    }
    if (['latency', 'cost', 'tokens'].includes(next.metric)) response += ' Missing telemetry is excluded; sample telemetry is labeled in the workspace.';
  } else {
    response = `Showing ${summary.total} ${next.status === 'success' ? 'successful ' : ''}runs for ${scope}. Recorded outcomes: ${summary.success} succeeded, ${summary.errors} failed${summary.warnings ? `, and ${summary.warnings} completed with warnings` : ''}.${unknownNote} Average measured duration is ${seconds(summary.avgDuration)}; recorded cost is ${summary.costMeasured ? money(summary.cost) : 'not measured'}.`;
  }
  return { patch, response, suggestions: suggestionsFor(next) };
}

/** Add a short statement of purpose without inventing facts or a root cause. */
export function interpretQuery(query, state = DEFAULT_STATE, runs = []) {
  const result = routeQuery(query, state, runs);
  const q = String(query || '').trim().toLowerCase().slice(0, 2000);
  const recognized = Object.keys(result.patch).length > 0;
  if (recognized && !Object.hasOwn(result.patch, 'showHealth')) result.patch.showHealth = false;
  const next = { ...DEFAULT_STATE, ...state, ...result.patch };
  const agent = next.agent !== 'all' ? ` for ${next.agent}` : '';
  let understood;
  if (result.patch.showHealth) {
    understood = /\bcost\b/.test(q) ? 'You want to know whether the cost figures are backed by captured data.'
      : /\b(?:setup|set up|getting started|onboard)\b/.test(q) ? 'You want to get usable agent logs into the workspace.'
      : /\b(?:no traces?|no data|missing traces?|missing data)\b/.test(q) ? 'You want to find out what data is missing from this workspace.'
      : 'You want to check what this data can and cannot tell you.';
  } else if (!recognized) understood = q ? 'That request is outside the local analyst’s supported questions.' : 'Ask a question about your agent logs.';
  else if (next.selectedRunId) understood = /\b(?:why|explain|what went wrong|what happened)\b/.test(q) ? 'You want to understand the evidence recorded for this run.' : 'You want to inspect the underlying run and its captured evidence.';
  else if (result.patch.page === 'conversations') understood = `You want to follow the captured conversations${agent}.`;
  else if (['minDuration', 'minCost', 'minTokens'].some(key => measured(result.patch[key]))) understood = `You want to narrow this investigation to records that exceed your measured thresholds${agent}.`;
  else if (result.patch.status === 'error' || result.patch.metric === 'errors') understood = `You want to find the recorded failures that need investigation${agent}.`;
  else if (result.patch.metric === 'latency') understood = `You want to see where agent response times are high${agent}.`;
  else if (result.patch.metric === 'cost') understood = `You want to understand recorded agent spending${agent}.`;
  else if (result.patch.metric === 'tokens') understood = `You want to understand captured token usage${agent}.`;
  else if (result.patch.range && !result.patch.page) understood = 'You want to focus the current investigation on a different time window.';
  else understood = `You want to understand the agent activity in this selection${agent}.`;
  return { ...result, understood };
}
