# Signal

[Open Signal](https://signal-observability.vercel.app/) · [Try Northstar Care](https://signal-observability.vercel.app/care) · [GitHub repository](https://github.com/singhpoo/signal-observability)

A working agent observability prototype with a central conversation and supporting evidence canvas. Chat controls eight fixed capabilities: Overview, Agent logs, Analytics, Alerts, Workbooks, Coverage, Collection rules, and Conversations. It keeps investigation context as charts, filters, and inspected records change beside the conversation.

Alerts, workbook saves, and collection-policy changes appear as reviewable proposals in chat. Applying a proposal changes the saved local configuration. The supporting canvas always explains the source and available evidence.

Try the keyless [Northstar Care customer service agent](https://github.com/singhpoo/northstar-care-agent), included at `care/` in this build. It runs local rules and order/policy tools, records actual execution, and uses no language model or API key. From **Data sources**, open the agent, run its sample conversations, preview this browser’s captures, then connect. Signal follows those captures on the same origin. The standalone Node edition can also connect through its `signal.agent.v1` HTTP feed. Collection policies apply to new or updated captures, and stable identities prevent duplicates. A recorded twelve-scenario local capture is available for preview before import.

Customer-service views distinguish reported customer outcomes from execution success, preserve agent version and environment, expose failed tool attempts in recovered runs, and give specific next actions for captured API failures. See [hands-on findings and verification limits](docs/DOGFOODING.md).

Run locally with Node 20 or later:

```sh
npm run dev
```

Open the printed localhost URL. No installation, credentials, or build step is needed. Run `npm test` and `npm run check` for verification.

Try these requests:

- “Where are things slowing down?”
- “Compare cost by agent”
- “Show failed support runs in the last 24 hours”
- “Open the latest failed run” then “Explain this run”
- “Show conversations”
- “Show our chats” or “Hide demo data”
- “Show only imported logs”
- “Reset the workspace”
- “Show Support runs slower than 10s”
- “Alert me when Support failure rate is over 10%”
- “Save this view as a workbook called Support health”
- “Add this view to workbook Support health”
- “Check monitoring coverage”
- “Sample 25% of successful runs for Support agent”
- “Stop collecting message content”
- “Why is cost missing?”
- “How many customer requests did Northstar Care resolve?”
- “Show escalated conversations”
- “Which tools failed?”
- “Compare agent versions”

Click an agent bar to inspect its runs. Open a run for its captured-message count, transcript, execution steps, and supplied correlation IDs. A workbook can hold up to 12 saved investigation views, each with its own source and filters. Press Cmd/Ctrl+K to focus chat; Enter sends, Shift+Enter adds a line, and Escape closes a detail panel. On mobile, chat remains primary and the Evidence button opens the supporting canvas.

## Data and scope

The included request transcript comes from this chat. Its execution outcome, timing, token usage, and cost are unknown and remain unmeasured. Unknown outcomes are excluded from the success-rate denominator. The 196 additional runs, their transcripts, and all associated telemetry are synthetic and labeled demo, including when exported and imported again. Charts, summaries, and sparklines are computed from the selected records.

The demo analyst uses deterministic query and operation engines in the browser. It supports the requests above and common variations; it is not connected to an LLM. Unsupported requests receive an explanation. Alerts evaluate captured records while the workspace is used; they do not run in the background or deliver external notifications. Coverage checks captured fields and configured local rules. An opted-in connection separately verifies access to its agent feed; this does not establish agent execution health. Collection policies transform new imports and changed feed captures, not running agents. This prototype has no server-side ingestion service, unattended monitoring, production authentication, or shared database.

Imported logs and chat history stay in browser local storage. Imports and connected captures are not uploaded. Exports contain only the selected records. The Data sources panel explains provenance, lets you view one source, and removes imported records without changing the original files. Removing imports also disconnects a feed so polling cannot immediately restore removed records. The explicitly named examples in `dist/examples/` contain measured keyless development executions and historical API access failures with fictional customer prompts. Local-agent API usage is explicitly not applicable, rather than missing or estimated. Use the source filter or chat to separate recorded data from demos.

The product changes were informed by official vendor issue reports and troubleshooting documentation, rather than invented CSAT scores. See [research and evidence mapping](docs/RESEARCH.md) for source links, historical qualifications, and implemented responses.

## Import format

Use **Import your logs**, **Data sources**, or **Add context**. Before adding anything, the import receipt shows accepted records, captured messages, omitted context, collection-policy effects, and measurement coverage. Accepts JSON, JSONL, and plain-text transcripts, up to 5 MB per file and 2,000 imported runs per workspace. JSON accepts an array, `{ "runs": [...] }`, a single run, `{ "messages": [...] }`, or ChatGPT conversation exports with a message mapping. JSONL accepts one run or message per line and Codex rollout event logs. TXT recognizes `User:`, `Assistant:`, and `Tool:` labels. ChatGPT exports follow the selected message branch; Codex logs preserve messages and tool calls while skipping internal context and duplicate message events.

```json
{
  "agent": "My agent",
  "title": "Investigate a tool timeout",
  "timestamp": "2026-11-29T18:00:00Z",
  "status": "error",
  "duration": 15.2,
  "tokens": 1200,
  "cost": 0.003,
  "error": "Search timed out after 15 seconds",
  "messages": [
    { "role": "user", "content": "Find the latest release notes." },
    { "role": "tool", "content": "Search timed out after 15 seconds." }
  ]
}
```

`duration` is seconds; `durationMs`, `duration_ms`, `latency`, and `latency_ms` are milliseconds. Optional fields stay unknown when absent, including execution outcome. Dates also accept Unix timestamps. Only records with messages appear on Conversations; telemetry-only imports open Runs. Imported content is rendered as text, never HTML.

## Source

- `dist/app.js`: UI, shared view state, chat, run inspection, persistence, and export.
- `dist/engine.js`: local query interpretation and filtered summaries.
- `dist/operations.js`: alert evaluation and reviewable workbook/alert proposals.
- `dist/collection.js`: reviewable data-collection policies, sampling, and redaction.
- `dist/coverage.js`: per-agent monitoring evidence and configuration coverage.
- `dist/health.js`: capture gaps, measurement coverage, and correlation checks.
- `dist/control-views.js`: fixed supporting alert, workbook, coverage, and policy views.
- `dist/charts.js`: chart bucketing and measurement aggregation.
- `dist/import.js`: bounded log and transcript parsing.
- `dist/data.js`: reproducible demo scenarios and the authentic request.
- `dist/service.js`: customer outcomes, tool reliability, version comparisons, and failure diagnosis.
- `dist/care/`: the exported keyless customer service agent; its shared core comes from the Northstar repository.
- `dist/format.js`: measurement-aware duration formatting, including fast local executions.
- `dist/connection.js`, `dist/onboarding.js`: validated agent feeds, reviewed onboarding, deduplication, and browser polling.
- `dist/workspace.js`: versioned browser persistence, shared capture updates, and protection against stale-tab saves.
- `dist/styles.css`, `dist/conversation.css`, `dist/controls.css`: responsive central conversation and side canvas.
- `vercel.json`: Vercel static hosting configuration; publishes only `dist/`.

The deployable output is the buildless `dist/` directory. The Google Fonts stylesheet is optional; system fonts serve as fallback.

## Deployment

Production is live at [signal-observability.vercel.app](https://signal-observability.vercel.app/). The current app was published directly from `dist/` using Vercel Drop. The GitHub repository is not connected to Vercel yet, so pushing a commit does not automatically update production.

The repository is configured for Vercel's Other framework preset, with no build or install command and `dist` as the output directory. After connecting the GitHub repository, Vercel can deploy updates from `main` automatically.

For a manual production deployment from a signed-in Vercel CLI:

```sh
vercel deploy --prod
```

The site requires no environment variables or server-side secrets. Local Vercel account settings, environment files, and legacy hosting metadata are excluded from Git.
