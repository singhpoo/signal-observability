/** Inspect only the evidence present in a supplied local dataset. No network or DOM. */
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const measured = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const synthetic = run => run.source === 'mock' || run.synthetic === true;
const knownOutcome = run => ['success', 'error', 'warning'].includes(run.status);
const list = value => Array.isArray(value) ? value.filter(object) : [];
const present = value => value !== null && value !== undefined && (typeof value !== 'string' || value.trim().length > 0);
const ratio = (captured, total) => ({ captured, total, percent: total ? captured / total * 100 : null });
const plural = (count, singular, multiple = `${singular}s`) => count === 1 ? singular : multiple;

function identifiers(value, fields) {
  return fields.flatMap(field => {
    const id = value?.[field];
    return (typeof id === 'string' && id.trim()) || (typeof id === 'number' && Number.isFinite(id)) ? [String(id).trim()] : [];
  });
}

function parentReference(value, fields) {
  const parent = identifiers(value, fields)[0];
  // All-zero OpenTelemetry parent IDs denote the absence of a parent.
  return parent && !/^0{16,32}$/.test(parent) ? parent : null;
}

function traceIdentity(value, fallback = null) {
  return identifiers(value, ['traceId', 'trace_id'])[0] || fallback;
}

export function inspectDataset(input = []) {
  const runs = list(input);
  const total = runs.length;
  const entries = runs.map(run => ({ run, spans: list(run.spans), messages: list(run.transcript) }));
  const messages = entries.reduce((count, entry) => count + entry.messages.length, 0);
  const spans = entries.reduce((count, entry) => count + entry.spans.length, 0);
  const agents = new Set(runs.map(run => run.agent).filter(agent => typeof agent === 'string' && agent.trim())).size;
  const timestamps = runs.map(run => typeof run.timestamp === 'string' || typeof run.timestamp === 'number' ? Date.parse(run.timestamp) : NaN).filter(Number.isFinite);
  const firstTimestamp = timestamps.length ? new Date(Math.min(...timestamps)).toISOString() : null;
  const lastTimestamp = timestamps.length ? new Date(Math.max(...timestamps)).toISOString() : null;
  // These categories are mutually exclusive. A synthetic import is still demo data.
  const sources = { chat: 0, demo: 0, imported: 0 };
  let syntheticImports = 0;
  let unclassifiedSources = 0;
  for (const run of runs) {
    if (synthetic(run)) {
      sources.demo++;
      if (run.source === 'imported') syntheticImports++;
    } else if (run.source === 'transcript') sources.chat++;
    else if (run.source === 'imported') sources.imported++;
    else unclassifiedSources++;
  }
  const coverage = {
    outcomes: ratio(runs.filter(knownOutcome).length, total),
    duration: ratio(runs.filter(run => measured(run.duration)).length, total),
    tokens: {...ratio(runs.filter(run => run.usageApplicable!==false&&measured(run.tokens)).length,runs.filter(run=>run.usageApplicable!==false).length),...(runs.some(run=>run.usageApplicable===false)?{notApplicable:runs.filter(run=>run.usageApplicable===false).length}:{})},
    cost: {...ratio(runs.filter(run => run.usageApplicable!==false&&measured(run.cost)).length,runs.filter(run=>run.usageApplicable!==false).length),...(runs.some(run=>run.usageApplicable===false)?{notApplicable:runs.filter(run=>run.usageApplicable===false).length}:{})},
    transcripts: ratio(entries.filter(entry => entry.messages.length > 0).length, total),
  };
  const issues = [];
  function addIssue(id, severity, title, detail, affected) {
    if (!affected.length) return;
    issues.push({ id, severity, title, detail, runIds: [...new Set(affected.flatMap(run => identifiers(run, ['id', 'originalId', 'runId', 'run_id']).slice(0, 1)))] });
  }
  const missingOutcomes = runs.filter(run => !knownOutcome(run));
  addIssue('missing-outcomes', 'info', 'Some execution outcomes are unrecorded', `${missingOutcomes.length} of ${total} records have no known execution outcome. They are excluded from success-rate measurements.`, missingOutcomes);
  for (const [field, label] of [['duration', 'duration'], ['tokens', 'token usage'], ['cost', 'cost']]) {
    const affected = runs.filter(run => !(['tokens','cost'].includes(field)&&run.usageApplicable===false)&&!measured(run[field]));
    addIssue(`missing-${field}`, 'info', `Some ${label} is unmeasured`, `${affected.length} of ${total} records have no measured ${label}. Missing values are excluded from measurements; an explicit zero remains a measurement.`, affected);
  }
  const missingMessages = entries.filter(entry => !entry.messages.length).map(entry => entry.run);
  addIssue('missing-transcripts', 'info', 'Some records have no captured messages', `${missingMessages.length} of ${total} records contain no captured messages. This does not establish whether a conversation occurred.`, missingMessages);
  const missingSteps = entries.filter(entry => !entry.spans.length).map(entry => entry.run);
  addIssue('missing-steps', 'info', 'Some records have no captured execution steps', `${missingSteps.length} of ${total} records contain no captured execution steps. This does not establish whether tools or subagents ran.`, missingSteps);
  for (const field of ['input', 'output']) {
    const affectedEntries = entries.filter(entry => entry.spans.some(span => !present(span[field]) || span[`${field}Captured`] === false));
    const count = affectedEntries.reduce((sum, entry) => sum + entry.spans.filter(span => !present(span[field]) || span[`${field}Captured`] === false).length, 0);
    addIssue(`missing-step-${field}s`, field === 'output' ? 'warning' : 'info', `Some execution-step ${field}s were not captured`, `${count} of ${spans} captured steps lack ${field} evidence. The missing content cannot be reconstructed from these records.`, affectedEntries.map(entry => entry.run));
  }
  const identities = new Map();
  const registerIdentity = (id, trace) => {
    if (!identities.has(id)) identities.set(id, new Set());
    identities.get(id).add(trace || null);
  };
  for (const { run, spans: steps } of entries) {
    const trace = traceIdentity(run);
    for (const id of identifiers(run, ['id', 'originalId', 'runId', 'run_id', 'spanId', 'span_id'])) registerIdentity(id, trace);
    for (const span of steps) for (const id of identifiers(span, ['id', 'spanId', 'span_id'])) registerIdentity(id, traceIdentity(span, trace));
  }
  const hasParent = (parent, trace) => {
    const traces = identities.get(parent);
    return Boolean(traces && (!trace || traces.has(null) || traces.has(trace)));
  };
  const orphanRuns = runs.filter(run => {
    const parent = parentReference(run, ['parentRunId', 'parent_run_id', 'parentId', 'parent_id', 'parentSpanId', 'parent_span_id']);
    return parent && !hasParent(parent, traceIdentity(run));
  });
  addIssue('orphan-run-parents', 'warning', 'Some referenced parent records are absent', `${orphanRuns.length} records supply parent IDs that are not present in this dataset. The parent may be in another export; no link is inferred.`, orphanRuns);
  const orphanSpanEntries = entries.filter(({ run, spans: steps }) => steps.some(span => {
    const parent = parentReference(span, ['parentSpanId', 'parent_span_id', 'parentId', 'parent_id']);
    return parent && !hasParent(parent, traceIdentity(span, traceIdentity(run)));
  }));
  addIssue('orphan-span-parents', 'warning', 'Some execution-step parent links are absent', `${orphanSpanEntries.length} records contain steps whose supplied parent IDs are absent from this dataset. A partial export may omit those parents.`, orphanSpanEntries.map(entry => entry.run));
  const missingDates = runs.filter(run => !present(run.timestamp) || !Number.isFinite(Date.parse(run.timestamp)));
  addIssue('missing-timestamps', 'info', 'Some record dates are unavailable', `${missingDates.length} records have no readable timestamp and cannot be placed in a date range.`, missingDates);
  if (syntheticImports) addIssue('synthetic-imports', 'info', 'Imported demo data stays labeled demo', `${syntheticImports} imported ${plural(syntheticImports, 'record')} ${syntheticImports === 1 ? 'is' : 'are'} explicitly marked synthetic and included in the demo count.`, runs.filter(run => run.source === 'imported' && synthetic(run)));
  if (unclassifiedSources) addIssue('unclassified-sources', 'info', 'Some source provenance is unrecorded', `${unclassifiedSources} records have no recognized source label. They are not classified as authentic chats or measured imports.`, runs.filter(run => !synthetic(run) && !['transcript', 'imported'].includes(run.source)));
  return {
    total, messages, spans, agents, firstTimestamp, lastTimestamp,
    sources, syntheticImports, unclassifiedSources, coverage, issues,
    summary: total ? `${total} ${plural(total, 'record')} across ${agents} ${plural(agents, 'agent')}, with ${messages} captured messages and ${spans} execution steps. ${coverage.outcomes.captured} of ${total} execution outcomes are recorded.` : 'No records in this dataset. Import logs or a transcript to inspect captured evidence.',
  };
}

export function summarizeImport(runs, filename = '') {
  const report = inspectDataset(runs);
  const name = typeof filename === 'string' ? filename : '';
  const extension = name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
  const kinds = Object.entries(report.sources).filter(([, count]) => count > 0).map(([kind]) => kind);
  return {
    filename: name,
    format: extension === 'jsonl' ? 'JSONL' : extension === 'json' ? 'JSON' : extension === 'txt' ? 'Text transcript' : 'Imported file',
    source: kinds.length === 1 && !report.unclassifiedSources ? kinds[0] : report.total ? 'mixed' : 'empty',
    sources: report.sources,
    syntheticImports: report.syntheticImports,
    runs: report.total,
    messages: report.messages,
    spans: report.spans,
    agents: report.agents,
    dateCoverage: { firstTimestamp: report.firstTimestamp, lastTimestamp: report.lastTimestamp },
    coverage: report.coverage,
    warnings: report.issues,
    localOnly: true,
    summary: report.summary,
  };
}
