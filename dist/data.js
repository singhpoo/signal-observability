/**
 * Local demo data. Every generated run and its telemetry is synthetic.
 * The single source:"transcript" record contains the actual request from this chat;
 * it deliberately has no invented timing, token, or cost measurements.
 */
export const DATA_ANCHOR = new Date().toISOString();

export const AGENTS = [
  { id: 'research', name: 'Research agent', color: '#8ea9ff', description: 'Finds sources and turns research into useful answers.' },
  { id: 'support', name: 'Support agent', color: '#5ed6b2', description: 'Answers customer questions and retrieves account context.' },
  { id: 'code', name: 'Code agent', color: '#bd96f5', description: 'Implements changes and checks the result.' },
  { id: 'orchestrator', name: 'Orchestrator', color: '#f0bd76', description: 'Plans work and coordinates specialist agents.' },
];

const HOUR = 3_600_000;
const anchor = Date.parse(DATA_ANCHOR);
let seed = 574103;
const random = () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};
const round = (number, places = 2) => Number(number.toFixed(places));
const pick = values => values[Math.floor(random() * values.length)];

const scenarios = {
  research: [
    { title: 'Summarize customer feedback themes', prompt: 'What are the main themes in the latest customer feedback?', tool: 'search_feedback', input: 'Search the demo feedback corpus for recent product feedback.', output: 'Found 12 feedback excerpts about onboarding, search, and reporting.', answer: 'The three recurring themes are onboarding clarity, more precise search, and flexible reporting. I grouped the feedback and linked each theme to its supporting excerpts.' },
    { title: 'Research agent observability patterns', prompt: 'Find useful patterns for investigating multi-agent runs.', tool: 'search_sources', input: 'Search the demo knowledge base for agent debugging patterns.', output: 'Retrieved 8 documents covering spans, handoffs, and tool errors.', answer: 'A useful investigation starts with the user request, follows agent handoffs, and opens the first failing tool span. Trace IDs connect those steps without losing the conversation context.' },
    { title: 'Compare retrieval strategies', prompt: 'Compare keyword and semantic retrieval for support articles.', tool: 'search_knowledge', input: 'Retrieve reference examples for keyword and semantic retrieval.', output: 'Found 6 matching demo support articles and their retrieval scores.', answer: 'Keyword retrieval works well for exact product names and error codes. Semantic retrieval helps with paraphrased questions. A hybrid approach covers both kinds of support request.' },
    { title: 'Prepare weekly research brief', prompt: 'Summarize this week’s research notes into a short brief.', tool: 'read_notes', input: 'Read the seven demo research notes in the weekly collection.', output: 'Read 7 notes with 23 citations.', answer: 'This week’s brief covers better retrieval, clearer tool failure messages, and conversation-based investigation. Each recommendation includes the relevant note and a concrete next step.' },
  ],
  support: [
    { title: 'Resolve workspace access question', prompt: 'How do I give a teammate access to my workspace?', tool: 'lookup_help_article', input: 'Find the demo help article for workspace member invitations.', output: 'Found article: Invite and manage workspace members.', answer: 'Open workspace settings, choose Members, and invite your teammate by email. Select the role that matches the access they need. The invitation appears in the member list until accepted.' },
    { title: 'Investigate delayed data sync', prompt: 'My latest logs haven’t appeared yet. Can you check?', tool: 'get_sync_status', input: 'Read sync status for demo workspace ws_demo.', output: 'Last completed sync: 4 minutes ago. Next scheduled sync: in 1 minute.', answer: 'The demo workspace last synced four minutes ago and another sync is scheduled shortly. Your collector is connected. If the new logs do not appear after that sync, check the collector’s event timestamps.' },
    { title: 'Explain usage and billing', prompt: 'Where can I see which agents used the most tokens?', tool: 'lookup_help_article', input: 'Find demo usage reporting documentation.', output: 'Found article: View usage by agent and time range.', answer: 'Open Analytics and select token usage. Group by agent to compare totals, then choose a time range. You can open an agent’s runs to inspect the requests behind the total.' },
    { title: 'Find a missing conversation', prompt: 'Help me find a conversation from yesterday about onboarding.', tool: 'search_conversations', input: 'Search demo conversation titles for onboarding within yesterday’s window.', output: 'Found 3 matching conversations.', answer: 'I found three demo conversations about onboarding from yesterday. The most recent is “Simplify the first-run checklist.” Open a result to read its messages and associated agent steps.' },
  ],
  code: [
    { title: 'Add trace search filters', prompt: 'Add a filter to find failed traces by agent.', tool: 'run_checks', input: 'Run the demo trace-filter test suite after implementing status and agent filters.', output: '8 checks passed. Agent and status filters can be combined.', answer: 'The trace list now supports agent and status filters together. Selecting failed runs retains the current agent, and clearing a filter restores the matching results.' },
    { title: 'Fix transcript rendering', prompt: 'Fix long tool outputs overflowing the transcript panel.', tool: 'run_checks', input: 'Run the demo transcript layout checks for long lines and narrow viewports.', output: '6 layout checks passed at desktop and mobile widths.', answer: 'Long tool outputs now wrap inside the transcript panel. Code blocks keep their own horizontal scroll, and the conversation remains readable on a narrow screen.' },
    { title: 'Improve chart interactions', prompt: 'Let me click a chart bar to inspect the runs behind it.', tool: 'run_checks', input: 'Verify the demo chart selection updates the run filter.', output: '10 checks passed, including selection and filter reset.', answer: 'Selecting a chart bar now filters the run list to that agent. The filter is visible above the results, and you can clear it without losing the chosen time range.' },
    { title: 'Validate log import', prompt: 'Check that an imported transcript preserves message roles.', tool: 'validate_import', input: 'Validate the demo JSON transcript fixture and its role fields.', output: 'Fixture valid. Preserved 14 messages with user, assistant, and tool roles.', answer: 'The imported transcript preserves message order and roles. Missing telemetry stays empty instead of being reported as zero, so aggregate latency and cost stay accurate.' },
  ],
  orchestrator: [
    { title: 'Coordinate a product investigation', prompt: 'Investigate the increase in failed support runs and summarize the cause.', tool: 'delegate_to_agents', input: 'Ask the demo Research and Support agents to inspect the failure cluster.', output: 'Received two specialist summaries pointing to a lookup timeout.', answer: 'Both specialists found the same pattern: support lookups exceeded the tool timeout. The model completed its planning step; the failures occurred at the account-context lookup.' },
    { title: 'Plan a workspace health review', prompt: 'Review agent health and prioritize what needs attention.', tool: 'collect_agent_reports', input: 'Collect demo health reports for Research, Support, and Code agents.', output: 'Collected 3 health reports and 2 follow-up recommendations.', answer: 'The first priority is the support lookup timeout cluster. Next, review research retrieval latency. Code checks are completing normally in this demo sample.' },
    { title: 'Route a multi-step customer task', prompt: 'Find the relevant help article, verify the details, and draft a response.', tool: 'delegate_to_agents', input: 'Route document retrieval to Research agent and response drafting to Support agent.', output: 'Both demo handoffs completed with linked source context.', answer: 'I retrieved the relevant article, checked the requested details against it, and prepared a concise response. The transcript includes both handoffs and the source used for the answer.' },
    { title: 'Summarize the latest agent runs', prompt: 'Give me a quick summary of recent agent activity.', tool: 'collect_agent_reports', input: 'Read aggregate results from the latest demo run batch.', output: 'Collected outcomes, duration, and token usage from 4 agents.', answer: 'Most demo runs completed successfully. The failures cluster around tool lookups, while research runs account for the longest average durations. Open the matching run list to inspect individual examples.' },
  ],
};

function makeSpans(agent, scenario, status, duration, error) {
  const planDuration = round(duration * .13);
  const toolDuration = round(duration * (status === 'error' ? .82 : .51));
  const finishStart = round(planDuration + toolDuration);
  const spans = [
    { name: 'Understand request', type: 'llm', status: 'success', duration: planDuration, start: 0, input: scenario.prompt, output: `Plan the task for ${agent.name}.` },
    { name: scenario.tool, type: agent.id === 'orchestrator' ? 'agent' : 'tool', status: status === 'error' ? 'error' : 'success', duration: toolDuration, start: planDuration, input: scenario.input, output: status === 'error' ? error : scenario.output },
  ];
  if (status !== 'error') spans.push({ name: status === 'warning' ? 'Answer with fallback context' : 'Compose response', type: 'llm', status: 'success', duration: round(duration - finishStart), start: finishStart, input: scenario.output, output: scenario.answer });
  return spans;
}

// Counts run from the latest rolling day to the oldest. The total remains 196.
const DAILY_RUN_COUNTS = [36, 31, 24, 33, 20, 29, 23];
const mocks = Array.from({ length: 196 }, (_, i) => {
  let day = 0;
  let slot = i;
  while (slot >= DAILY_RUN_COUNTS[day]) {
    slot -= DAILY_RUN_COUNTS[day];
    day += 1;
  }
  const ageHours = day * 24 + (slot + .08 + random() * .32) * (24 / DAILY_RUN_COUNTS[day]);
  const agent = AGENTS[(i * 7 + Math.floor(i / 9)) % AGENTS.length];
  const scenario = pick(scenarios[agent.id]);
  const supportCluster = agent.id === 'support' && day === 0 && slot < 19;
  const failed = supportCluster || i % 23 === 9 || i % 41 === 17;
  const warning = !failed && i % 19 === 7;
  const status = failed ? 'error' : warning ? 'warning' : 'success';
  const base = { research: 7.4, support: 2.2, code: 5.6, orchestrator: 4.1 }[agent.id];
  const durationSample = random();
  const duration = round(failed
    ? agent.id === 'support' ? 19 + durationSample * 11
      : agent.id === 'research' ? 25 + durationSample * 11
        : agent.id === 'code' ? .9 + durationSample * 2.8
          : 1.7 + durationSample * 4.8
    : base * (.65 + durationSample * 1.05) + (day === 0 && agent.id === 'research' ? 3 : 0));
  const tokens = Math.round((agent.id === 'code' ? 2700 : agent.id === 'research' ? 2150 : agent.id === 'orchestrator' ? 1700 : 850) * (.55 + random()));
  const cost = round(tokens * (agent.id === 'code' || agent.id === 'orchestrator' ? .0000062 : .0000017), 4);
  const error = failed ? agent.id === 'support' ? 'ToolTimeoutError: account-context lookup exceeded the 15s deadline.' : agent.id === 'research' ? 'RetrievalTimeoutError: source search exceeded the 20s deadline.' : agent.id === 'code' ? 'ValidationError: expected an array of messages; received a string.' : 'RateLimitError: specialist dispatch exceeded the demo concurrency limit.' : null;
  const toolOutput = failed ? error : warning ? `${scenario.output} One optional source was unavailable; using the remaining context.` : scenario.output;
  const answer = failed ? 'The run stopped at the tool step. The original request and tool error are preserved so the task can be retried with the missing context.' : warning ? `${scenario.answer} One optional source was unavailable, so this response uses the remaining context.` : scenario.answer;
  return {
    id: `run_${String(1284 - i).padStart(4, '0')}`,
    agent: agent.name,
    agentId: agent.id,
    title: scenario.title,
    status,
    timestamp: new Date(anchor - ageHours * HOUR - 90_000).toISOString(),
    duration,
    tokens,
    cost,
    model: agent.id === 'code' || agent.id === 'orchestrator' ? 'gpt-5' : 'gpt-5-mini',
    source: 'mock',
    transcript: [
      { role: 'user', content: scenario.prompt },
      { role: 'assistant', content: `I’ll ${agent.id === 'research' ? 'check the relevant sources' : agent.id === 'support' ? 'look up the workspace context' : agent.id === 'code' ? 'make the change and verify it' : 'coordinate the specialist steps'} and summarize the result.` },
      { role: 'tool', content: `${scenario.tool}\n${toolOutput}` },
      { role: 'assistant', content: answer },
    ],
    spans: makeSpans(agent, scenario, status, duration, error),
    error,
  };
});

const conversation = {
  id: 'chat_observability_goal',
  agent: 'Code agent',
  agentId: 'code',
  title: 'Design a chat-driven observability platform',
  status: 'unknown',
  timestamp: new Date(anchor - 60_000).toISOString(),
  duration: null,
  tokens: null,
  cost: null,
  model: 'Not recorded',
  source: 'transcript',
  transcript: [
    { role: 'user', content: '/goal build an observability platform for agent logs, not like langchain not like msft, goal is to have a chat, and the UI changes based on the chat. For logs user our chats ans transcript + add mocks if needed. Goal is to build it intuitive. Chat based + background UI. So for example if the customer wants to see charts, they\'ll see it based on the chat, use the charts and then the UI changes. UI pages are fixed, but the changes happen to them based on chat.' },
    { role: 'assistant', content: 'I’ll build a working prototype with a persistent chat and fixed views that update as you ask about runs, errors, latency, or charts. I’ll check the workspace first and use available conversation data, with clearly labeled mocks where needed.' },
  ],
  spans: [],
  error: null,
};

export const SEED_RUNS = [conversation, ...mocks].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
