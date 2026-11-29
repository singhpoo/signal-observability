/** Local monitoring coverage over supplied captured records and saved configuration. */
const DEFAULT_AGENTS = ['Research agent', 'Support agent', 'Code agent', 'Orchestrator'];
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const array = value => Array.isArray(value) ? value.filter(object) : [];
const measured = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const present = value => value !== null && value !== undefined && (typeof value !== 'string' || value.trim().length > 0);
const ratio = (captured, total) => ({ captured, total, percent: total ? captured / total * 100 : null });
const synthetic = run => run.source === 'mock' || run.synthetic === true;
const enabled = rule => object(rule) && rule.enabled === true;
const matchesAgent = (rule, name) => rule.agent === 'all' || rule.agent === name;
const sourceMatches = (rule, run) => !rule.source || rule.source === 'all'
  || (rule.source === 'mock' && synthetic(run))
  || (rule.source === 'recorded' && ['transcript', 'imported'].includes(run.source) && !synthetic(run));
const isTool = span => span.type === 'tool' || present(span.callId) || present(span.call_id) || present(span.tool);

function effectiveCollectionRule(rules, name) {
  const active = rules.filter(enabled);
  return active.findLast(rule => rule.agent === name) || active.findLast(rule => rule.agent === 'all') || null;
}

export function assessCoverage(input = [], options = {}) {
  const runs = array(input);
  const configuration = object(options) ? options : {};
  const configured = Array.isArray(configuration.agents) ? configuration.agents : DEFAULT_AGENTS;
  const names = [...new Set([...configured.map(agent => typeof agent === 'string' ? agent : agent?.name), ...runs.map(run => run.agent)]
    .filter(name => typeof name === 'string' && name.trim()).map(name => name.trim()))];
  const alerts = array(configuration.alerts).filter(enabled);
  const collectionRules = array(configuration.collectionRules);
  const agents = names.map(name => {
    const records = runs.filter(run => typeof run.agent === 'string' && run.agent.trim() === name);
    const total = records.length;
    const steps = records.flatMap(run => array(run.spans)).filter(isTool);
    const stamps = records.map(run => present(run.timestamp) ? Date.parse(run.timestamp) : NaN).filter(Number.isFinite);
    const coverage = {
      messages: ratio(records.filter(run => array(run.transcript).length > 0).length, total),
      timing: ratio(records.filter(run => measured(run.duration)).length, total),
      outcomes: ratio(records.filter(run => ['success', 'error', 'warning'].includes(run.status)).length, total),
      tokens: {...ratio(records.filter(run => run.usageApplicable!==false&&measured(run.tokens)).length,records.filter(run=>run.usageApplicable!==false).length),notApplicable:records.filter(run=>run.usageApplicable===false).length},
      cost: {...ratio(records.filter(run => run.usageApplicable!==false&&measured(run.cost)).length,records.filter(run=>run.usageApplicable!==false).length),notApplicable:records.filter(run=>run.usageApplicable===false).length},
      toolOutputs: ratio(steps.filter(span => present(span.output) && span.outputCaptured !== false).length, steps.length),
    };
    const agentAlerts = alerts.filter(rule => matchesAgent(rule, name));
    const applicableAlerts = total ? agentAlerts.filter(rule => records.some(run => sourceMatches(rule, run))) : agentAlerts;
    const recordsWithoutAlerts = records.filter(run => !agentAlerts.some(rule => sourceMatches(rule, run))).length;
    const policy = effectiveCollectionRule(collectionRules, name);
    const gaps = [];
    const add = (key, label, detail) => gaps.push({ key, label, detail });
    if (!total) add('no-data', 'No captured records', 'No records for this agent are present in the supplied selection. Collector connectivity has not been checked.');
    if (total) {
      for (const [key, label, noun] of [
        ['messages', 'Missing captured messages', 'captured messages'],
        ['timing', 'Missing duration measurements', 'measured duration'],
        ['outcomes', 'Unknown execution outcomes', 'a recorded execution outcome'],
        ['tokens', 'Token usage not fully measured', 'measured token usage'],
        ['cost', 'Cost not fully measured', 'measured cost'],
      ]) if (coverage[key].captured < coverage[key].total) add(key, label, `${coverage[key].total - coverage[key].captured} of ${coverage[key].total} applicable records lack ${noun}.${key === 'tokens' || key === 'cost' ? ' This optional signal does not alone change core coverage.' : ''}`);
      if (coverage.toolOutputs.captured < steps.length) add('toolOutputs', 'Missing captured tool outputs', `${steps.length - coverage.toolOutputs.captured} of ${steps.length} recorded tool calls lack captured output. No missing tool calls are inferred.`);
      if (stamps.length < total) add('timestamps', 'Missing recorded timestamps', `${total - stamps.length} of ${total} records have no readable recorded timestamp. Last seen uses only captured timestamps.`);
    }
    if (!applicableAlerts.length) add('alerts', 'No applicable enabled alert rule', total ? 'No enabled local alert rule applies to this agent and the sources in the supplied selection.' : 'No enabled local alert rule is configured for this agent.');
    else if (recordsWithoutAlerts) add('alert-scope', 'Some sources have no alert rule', `${recordsWithoutAlerts} of ${total} records are outside the source scope of this agent’s enabled local alert rules.`);
    if (!policy) add('collectionRule', 'No enabled collection rule', 'No enabled local collection rule applies to this agent. Collection rules govern future imports, not live collection.');
    if (policy?.collectMessages === false) add('message-policy', 'Message capture disabled by policy', 'The effective collection rule omits messages from future imports for this agent.');
    if (policy?.collectTools === false) add('tool-policy', 'Tool capture disabled by policy', 'The effective collection rule omits tool evidence from future imports for this agent.');
    const coreComplete = ['messages', 'timing', 'outcomes'].every(key => coverage[key].captured === total)
      && coverage.toolOutputs.captured === steps.length && stamps.length === total;
    const configuredCoverage = applicableAlerts.length > 0 && recordsWithoutAlerts === 0 && Boolean(policy)
      && policy.collectMessages !== false && policy.collectTools !== false;
    const sources = { chat: 0, demo: 0, imported: 0 };
    for (const run of records) {
      if (synthetic(run)) sources.demo++;
      else if (run.source === 'transcript') sources.chat++;
      else if (run.source === 'imported') sources.imported++;
    }
    return {
      name, records: total, lastSeen: stamps.length ? new Date(Math.max(...stamps)).toISOString() : null,
      status: !total ? 'no-data' : coreComplete && configuredCoverage ? 'covered' : 'partial',
      coverage, alertRules: applicableAlerts.length, collectionRule: Boolean(policy),
      collectionRuleId: policy?.id || null, sources, gaps,
    };
  });
  const demoRecords = runs.filter(synthetic).length;
  const unidentified = runs.filter(run => typeof run.agent !== 'string' || !run.agent.trim()).length;
  return {
    agents,
    summary: {
      totalAgents: agents.length,
      covered: agents.filter(agent => agent.status === 'covered').length,
      partial: agents.filter(agent => agent.status === 'partial').length,
      noData: agents.filter(agent => agent.status === 'no-data').length,
      withAlerts: agents.filter(agent => agent.alertRules > 0).length,
      withCollectionRules: agents.filter(agent => agent.collectionRule).length,
    },
    notes: [
      'Coverage describes supplied captured records and locally configured rules. It does not verify collector connectivity or alert delivery.',
      'Last seen is the latest recorded timestamp in the supplied selection, not a collector heartbeat.',
      'Tokens and cost are optional signals. Their absence alone does not change core coverage; explicit zero values are measurements.',
      'Tool-output coverage is unmeasured when no tool calls were captured. Missing calls are not inferred.',
      ...(demoRecords ? [`${demoRecords} supplied records are marked demo or synthetic; their coverage is sample evidence.`] : []),
      ...(unidentified ? [`${unidentified} records have no agent identity and could not be assigned to an agent row.`] : []),
    ],
  };
}
