/** Browser-local monitoring rules and saved investigations. No background delivery. */
import { DEFAULT_STATE, getFilteredRuns, summarize } from './engine.js';

const METRICS = { errorRate: 'failure rate', latency: 'mean duration', cost: 'total cost', tokens: 'total tokens' };
const SOURCES = ['all', 'recorded', 'mock'];
const WINDOWS = ['24h', '7d', 'all'];
const synthetic = run => run.source === 'mock' || run.synthetic === true;
const measured = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const safeName = value => String(value || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);

export const DEFAULT_ALERTS = Object.freeze([
  Object.freeze({ id: 'demo-support-failure-rate', name: 'Demo · Support failure rate', agent: 'Support agent', metric: 'errorRate', operator: 'gt', threshold: 10, window: '24h', enabled: true, source: 'mock' }),
  Object.freeze({ id: 'demo-slow-agents', name: 'Demo · Slow agent runs', agent: 'all', metric: 'latency', operator: 'gt', threshold: 12, window: '24h', enabled: true, source: 'mock' }),
  Object.freeze({ id: 'demo-weekly-cost', name: 'Demo · Weekly agent cost', agent: 'all', metric: 'cost', operator: 'gt', threshold: 5, window: '7d', enabled: true, source: 'mock' }),
]);

export const SEED_WORKBOOKS = Object.freeze([
  Object.freeze({ id: 'demo-failure-investigation', name: 'Failure investigation', description: 'Demo template: inspect failed runs and their captured evidence.', query: 'Show failed runs', state: Object.freeze({ ...DEFAULT_STATE, page: 'runs', status: 'error', source: 'mock' }) }),
  Object.freeze({ id: 'demo-latency-by-agent', name: 'Latency by agent', description: 'Demo template: compare measured response times across agents.', query: 'Compare latency by agent', state: Object.freeze({ ...DEFAULT_STATE, page: 'analytics', metric: 'latency', groupBy: 'agent', chart: 'bar', source: 'mock' }) }),
  Object.freeze({ id: 'demo-cost-overview', name: 'Cost overview', description: 'Demo template: explore captured agent costs over time.', query: 'Show cost over time', state: Object.freeze({ ...DEFAULT_STATE, page: 'analytics', metric: 'cost', source: 'mock' }) }),
].map(workbook => Object.freeze({
  ...workbook,
  sections: Object.freeze([Object.freeze({ id: `${workbook.id}-section-1`, name: workbook.name, query: workbook.query, state: workbook.state })]),
})));

function sourceInfo(runs, scope) {
  const demoRuns = runs.filter(synthetic).length;
  const recordedRuns = runs.filter(run => !synthetic(run) && ['transcript', 'imported'].includes(run.source)).length;
  const mixed = demoRuns > 0 && recordedRuns > 0;
  const label = mixed ? `${demoRuns} demo and ${recordedRuns} recorded records (mixed sources)`
    : demoRuns ? `${demoRuns} demo records only` : recordedRuns ? `${recordedRuns} recorded records only` : 'no matching source records';
  return { scope, demoRuns, recordedRuns, mixed, label };
}

function ruleProblem(rule) {
  if (!rule || !Object.hasOwn(METRICS, rule.metric)) return 'Choose failure rate, latency, cost, or tokens.';
  if (rule.operator !== 'gt') return 'Only a greater-than threshold is supported.';
  if (!Number.isFinite(rule.threshold) || rule.threshold <= 0) return 'The threshold must be a finite number greater than zero.';
  if (rule.metric === 'errorRate' && rule.threshold > 100) return 'Failure-rate thresholds must be percentages greater than 0 and at most 100.';
  if (!WINDOWS.includes(rule.window)) return 'Choose a 24-hour, 7-day, or all-data window.';
  if (!SOURCES.includes(rule.source)) return 'Choose all, recorded, or demo sources.';
  if (typeof rule.agent !== 'string' || !rule.agent.trim() || rule.agent.length > 200) return 'Choose an agent or all agents.';
  return null;
}

function valueLabel(metric, value) {
  if (value === null) return 'not measured';
  if (metric === 'errorRate') return `${value.toFixed(1)}%`;
  if (metric === 'latency') return `${value.toFixed(2)}s`;
  if (metric === 'cost') return `$${value.toFixed(4)}`;
  return `${value.toLocaleString('en-US')} tokens`;
}

/** Evaluate only the loaded records; callers explicitly reevaluate after imports. */
export function evaluateAlerts(runs = [], rules = []) {
  const records = Array.isArray(runs) ? runs : [];
  return (Array.isArray(rules) ? rules : []).map(rule => {
    const problem = ruleProblem(rule);
    const scoped = problem ? [] : getFilteredRuns(records, { ...DEFAULT_STATE, range: rule.window, source: rule.source, agent: rule.agent });
    const provenance = sourceInfo(scoped, rule?.source || 'all');
    const base = { ruleId: rule?.id || '', value: null, matchedRuns: 0, totalRuns: scoped.length, runIds: [], source: rule?.source || 'all', sourceInfo: provenance };
    if (rule?.enabled === false) return { ...base, status: 'disabled', message: 'This local rule is disabled; no threshold is evaluated.' };
    if (problem) return { ...base, status: 'no-data', message: `Rule cannot be evaluated: ${problem}` };
    const eligible = scoped.filter(run => rule.metric === 'errorRate' ? ['success', 'error', 'warning'].includes(run.status) : measured(run[{ latency: 'duration', cost: 'cost', tokens: 'tokens' }[rule.metric]]));
    if (!eligible.length) return { ...base, status: 'no-data', message: `No recorded ${rule.metric === 'errorRate' ? 'execution outcomes' : METRICS[rule.metric]} in this scope. Missing evidence is not a healthy result. Source: ${provenance.label}.` };
    const summary = summarize(eligible);
    const value = { errorRate: summary.errors / eligible.length * 100, latency: summary.avgDuration, cost: summary.cost, tokens: summary.tokens }[rule.metric];
    const firing = value > rule.threshold;
    return {
      ...base, status: firing ? 'firing' : 'healthy', value, matchedRuns: eligible.length, runIds: eligible.map(run => run.id),
      message: `${METRICS[rule.metric]} is ${valueLabel(rule.metric, value)}, ${firing ? 'above' : 'not above'} ${valueLabel(rule.metric, rule.threshold)}. ${eligible.length}/${scoped.length} scoped records provide evidence. Source: ${provenance.label}. Evaluated locally on loaded data; no notification has been sent.`,
    };
  });
}

function uniqueId(prefix, name, existing = []) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 45) || 'untitled';
  const used = new Set(existing.map(item => item.id));
  let id = `${prefix}-${slug}`, index = 2;
  while (used.has(id)) id = `${prefix}-${slug}-${index++}`;
  return id;
}

function namedValue(text) {
  const match = text.match(/\b(?:called|named)\s+(?:["“]([^"”]+)["”]|'([^']+)'|(.+))$/i);
  return match ? safeName(match[1] || match[2] || match[3]) : '';
}

function requestedAgent(query, runs, state) {
  if (/\b(?:all agents|every agent|across agents)\b/.test(query)) return 'all';
  const names = [...new Set(runs.map(run => run.agent).filter(name => typeof name === 'string').concat(['Research agent', 'Support agent', 'Code agent', 'Orchestrator']))];
  const matched = names.sort((a, b) => b.length - a.length).find(name => {
    const aliases = [name.toLowerCase()];
    if (/ agent$/i.test(name)) aliases.push(name.replace(/ agent$/i, '').toLowerCase());
    return aliases.some(alias => new RegExp(`(?:^|[^a-z0-9])${escapeRegex(alias)}(?:$|[^a-z0-9])`).test(query));
  });
  return matched || state.agent || 'all';
}

function sourceScope(query, state) {
  if (/\b(?:all sources|include (?:demo|mock|sample))\b/.test(query)) return 'all';
  if (/\b(?:hide|exclude|without) (?:demo|mock|sample)|\b(?:real|recorded|non-demo) (?:data|runs?|logs?)\b/.test(query)) return 'recorded';
  if (/\b(?:demo|mock|sample|synthetic)\b/.test(query)) return 'mock';
  if (/\b(?:imports?|imported|my chats|our chats|this chat)\b/.test(query)) return 'recorded';
  // New monitoring rules default to recorded evidence even in a mixed demo view.
  return state.source === 'mock' ? 'mock' : 'recorded';
}

function savedView(state) {
  const safe = { ...DEFAULT_STATE };
  for (const key of Object.keys(DEFAULT_STATE)) {
    if (key === 'selectedRunId') continue;
    if (['minDuration', 'minCost', 'minTokens'].includes(key) && measured(state[key])) { safe[key] = state[key]; continue; }
    if (typeof state[key] === typeof DEFAULT_STATE[key] && (typeof state[key] !== 'string' || state[key].length <= 1000)) safe[key] = state[key];
  }
  if (!['overview', 'runs', 'analytics', 'conversations'].includes(safe.page)) safe.page = 'overview';
  return safe;
}

function viewQuery(view) {
  if (view.page === 'conversations') return 'Show conversations';
  if (view.page === 'analytics') return `Show ${view.metric} ${view.groupBy === 'agent' ? 'by agent' : 'over time'}`;
  if (view.page === 'runs') return view.status === 'error' ? 'Show failed runs' : 'Show runs';
  return view.showHealth ? 'Can I trust this data?' : 'Show overview';
}

function viewSection(view, existing = [], name) {
  const label = safeName(name || `${view.page === 'analytics' ? ({ volume: 'Run volume', latency: 'Latency', cost: 'Cost', errors: 'Failures', tokens: 'Token usage' }[view.metric] || 'Analytics') : { overview: 'Overview', runs: 'Run investigation', conversations: 'Conversations' }[view.page]}${view.agent !== 'all' ? ` · ${view.agent}` : ''}`);
  return { id: uniqueId('section', label, existing), name: label, query: viewQuery(view), state: { ...view } };
}

function workbookNamed(workbooks, value) {
  const requested = safeName(String(value || '').replace(/^["“']|["”']$/g, '')).toLowerCase();
  return workbooks.find(item => String(item.name).toLowerCase() === requested || String(item.id).toLowerCase() === requested);
}

/** Return preview drafts only. This function never mutates rules or workbooks. */
export function interpretOperation(query, context = {}) {
  const text = String(query || '').trim().slice(0, 2000);
  const q = text.toLowerCase().replace(/[’‘]/g, "'");
  const state = { ...DEFAULT_STATE, ...(context.state || {}) };
  const runs = Array.isArray(context.runs) ? context.runs : [];
  const alerts = Array.isArray(context.alerts) ? context.alerts : DEFAULT_ALERTS;
  const workbooks = Array.isArray(context.workbooks) ? context.workbooks : SEED_WORKBOOKS;
  if (!text) return null;

  if (/\b(?:alerts?|notify me|warn me)\b/.test(q) && !/\bworkbooks?\b/.test(q)) {
    const base = { page: 'alerts', understood: 'You want to watch a clear condition in your loaded agent logs.', suggestions: ['Show alerts', 'Create an alert for latency over 10s', 'Show monitoring coverage'] };
    if (!/\b(?:create|add|set(?: up)?|alert me|notify me|warn me)\b/.test(q)) return { ...base, response: `There are ${alerts.length} local alert rules. Their conditions are evaluated against loaded records only; this workspace does not send background notifications.` };
    let metric = /\b(?:error|failure|failed)\s*(?:rate|percentage|percent)|\b(?:error rate|failure rate)\b/.test(q) ? 'errorRate'
      : /\b(?:latency|duration|slow|response time)\b/.test(q) ? 'latency'
      : /\b(?:cost|spend|spending|budget)\b|\$/.test(q) ? 'cost'
      : /\btokens?\b/.test(q) ? 'tokens' : null;
    const thresholdMatch = q.match(/(?:>|\b(?:over|above|exceeds?|greater than|more than|at)\b)\s*\$?\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(%|percent|milliseconds?|ms|seconds?|secs?|s|tokens?|dollars?|usd)?/);
    if (!metric || !thresholdMatch) return { ...base, response: 'Specify a supported metric and a greater-than threshold, such as “Alert me when Support failure rate > 10%” or “Create an alert for latency over 10s.” Nothing has been saved.' };
    let threshold = Number(thresholdMatch[1]);
    const unit = thresholdMatch[2] || '';
    if (metric === 'latency' && /^(?:ms|milliseconds?)$/.test(unit)) threshold /= 1000;
    const wrongUnit = (metric === 'errorRate' && unit && !['%', 'percent'].includes(unit)) || (metric === 'cost' && unit && !['dollar', 'dollars', 'usd'].includes(unit)) || (metric === 'tokens' && unit && !['token', 'tokens'].includes(unit)) || (metric === 'latency' && unit && !/^(?:ms|milliseconds?|seconds?|secs?|s)$/.test(unit));
    if (wrongUnit) return { ...base, response: 'The threshold unit does not match the metric. Use percent for failure rate, seconds for latency, dollars for cost, or tokens for token usage. Nothing has been saved.' };
    const window = /\b(?:all time|all data|entire history)\b/.test(q) ? 'all' : /\b(?:7\s*(?:days?|d)|week|weekly)\b/.test(q) ? '7d' : /\b(?:24\s*(?:hours?|h)|daily|per day|today)\b/.test(q) ? '24h' : WINDOWS.includes(state.range) ? state.range : '24h';
    const agent = requestedAgent(q, runs, state);
    const source = sourceScope(q, state);
    const name = namedValue(text) || safeName(`${agent === 'all' ? 'All agents' : agent} · ${METRICS[metric]} > ${valueLabel(metric, threshold)}`);
    const rule = { id: uniqueId('alert', name, alerts), name, agent, metric, operator: 'gt', threshold, window, enabled: true, source };
    const problem = ruleProblem(rule);
    if (problem) return { ...base, response: `${problem} Nothing has been saved.` };
    const scope = source === 'all' ? 'all loaded sources, including demo records' : source === 'mock' ? 'demo records only' : 'chat transcripts and non-demo imported records';
    const widened = source === 'recorded' && ['transcript', 'imported'].includes(state.source) ? ' Alert rules use the combined recorded-data scope rather than a single recorded source.' : '';
    const evaluation = evaluateAlerts(runs, [rule])[0];
    return { ...base, response: `Preview: ${agent === 'all' ? 'all agents' : agent}, ${METRICS[metric]} greater than ${valueLabel(metric, threshold)}, window ${window}, using ${scope}.${widened} On the currently loaded data: ${evaluation.message} Confirm the preview to save this local rule; no alert has been created or notification sent.`, draft: { kind: 'alert', rule } };
  }

  if (/\bworkbooks?\b/.test(q)) {
    const base = { page: 'workbooks', understood: 'You want to keep a useful investigation easy to return to.', suggestions: ['Show workbooks', 'Save this view as a workbook called My investigation', 'Open workbook Latency by agent'] };
    if (/\b(?:add|append|save)\s+(?:this|the current)\s+view\s+to\s+(?:the\s+)?workbook\b/.test(q)) {
      const target = text.match(/\b(?:add|append|save)\s+(?:this|the current)\s+view\s+to\s+(?:the\s+)?workbook\s+(.+)$/i)?.[1];
      const existing = workbookNamed(workbooks, target);
      if (!existing) return { ...base, response: target ? `No saved workbook named “${safeName(target)}” is available. Open an existing workbook or create one before adding a view. Nothing has been changed.` : 'Name the existing workbook, for example “Add this view to workbook My investigation.” Nothing has been changed.' };
      const previous = Array.isArray(existing.sections) && existing.sections.length ? existing.sections : [viewSection(savedView(existing.state || {}), [], existing.name)];
      if (previous.length >= 12) return { ...base, response: `Workbook “${existing.name}” already has 12 sections, the local limit. Save this view in a new workbook instead. Nothing has been changed.` };
      const sections = previous.map((section, index) => ({ id: String(section.id || `section-${index + 1}`), name: safeName(section.name || `View ${index + 1}`), query: String(section.query || '').slice(0, 2000), state: savedView(section.state || {}) }));
      const view = savedView(state);
      const section = viewSection(view, sections);
      const workbook = { ...existing, state: savedView(existing.state || sections[0].state), sections: [...sections, section] };
      return { ...base, understood: 'You want to combine this investigation with the saved views in an existing workbook.', response: `Preview: add “${section.name}” to workbook “${existing.name}” as section ${workbook.sections.length} of 12. This section preserves source ${view.source}, ${view.range}, agent ${view.agent}, and its current filters. Existing sections retain their own source and filters. Confirm to update the workbook; nothing has been changed yet.`, draft: { kind: 'workbook', workbook } };
    }
    if (/\b(?:save|create|add)\b/.test(q)) {
      const name = namedValue(text) || safeName(`${state.metric === 'volume' ? 'Agent activity' : state.metric} investigation`);
      const view = savedView(state);
      const section = viewSection(view, [], name);
      const workbook = { id: uniqueId('workbook', name, workbooks), name, description: 'Saved investigation with view sections; each section preserves its source and filters.', query: `Open workbook ${name}`, state: view, sections: [section] };
      return { ...base, response: `Preview workbook “${name}”: ${view.page}, ${view.agent === 'all' ? 'all agents' : view.agent}, ${view.range}, source ${view.source}, status ${view.status}${view.search ? `, search “${view.search}”` : ''}. Confirm to save it. This saves the view configuration, not a copy of imported log data.`, draft: { kind: 'workbook', workbook } };
    }
    const openMatch = text.match(/\b(?:open|show|view)\s+(?:the\s+)?workbook\s+(.+)$/i);
    if (openMatch) {
      const workbook = workbookNamed(workbooks, openMatch[1]);
      if (!workbook) return { ...base, response: `No saved workbook named “${safeName(openMatch[1])}” is available. Choose a workbook from the list or save the current view.` };
      return { ...base, workbookId: workbook.id, response: `Opened workbook “${workbook.name}” with ${workbook.sections?.length || 1} saved view${workbook.sections?.length === 1 ? '' : 's'}. Each section retains its own source and filters and uses the records currently loaded in this browser.` };
    }
    return { ...base, response: `${workbooks.length} workbooks are available. Combine up to 12 saved views in each workbook. Demo templates are explicitly scoped to demo data; each section retains its source and filters without duplicating imported records.` };
  }

  if (/\b(?:monitoring coverage|show coverage|open coverage|coverage gaps|monitoring status|what(?:'s| is) monitored|which agents (?:are|aren't|are not) monitored)\b/.test(q)) {
    const selected = getFilteredRuns(runs, state);
    return { page: 'coverage', understood: 'You want to see which agents have evidence and configured monitoring.', response: `This selection contains ${selected.length} loaded records across ${new Set(selected.map(run => run.agent)).size} agents. Coverage compares captured fields and configured local rules. It does not establish live collector connectivity or background monitoring.`, suggestions: ['Show alerts', 'Show collection rules', 'Can I trust this data?'] };
  }
  if (/\b(?:show|open|view|list)\s+(?:the\s+)?(?:data\s+)?collection(?:\s+rules)?\b/.test(q)) {
    return { page: 'collection', understood: 'You want to understand how imported data is collected and transformed.', response: `${Array.isArray(context.collectionRules) ? context.collectionRules.length : 0} local collection rules are configured. They apply to imported records in this browser; no live collector or remote ingestion configuration is changed.`, suggestions: ['Show monitoring coverage', 'Show only imported logs', 'Show alerts'] };
  }
  return null;
}
