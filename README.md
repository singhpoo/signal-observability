# Signal

A working prototype of a chat-driven observability workspace for agent logs. Overview, Runs, Analytics, and Conversations are fixed pages. Chat changes the selected page, date range, agent, status, metric, chart grouping, and inspected run. Manual chart and filter interactions update the same state, so chat follow-ups retain that context.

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

Click an agent bar to inspect its runs. Open a run for its transcript, execution steps, and metadata. Press Cmd/Ctrl+K to focus chat; Enter sends, Shift+Enter adds a line, and Escape closes a detail panel.

## Data and scope

The included request transcript comes from this chat. Its execution outcome, timing, token usage, and cost are unknown and remain unmeasured. Unknown outcomes are excluded from the success-rate denominator. The 196 additional runs, their transcripts, and all associated telemetry are synthetic and labeled demo, including when exported and imported again. Charts, summaries, and sparklines are computed from the selected records.

The demo analyst uses a deterministic query engine in the browser. It supports the requests above and common variations; it is not connected to an LLM. Unsupported requests receive an explanation. This prototype has no live collector, background ingestion, production authentication, or shared database.

Imported logs and chat history stay in browser local storage. Imported records are not uploaded or embedded into the source. Exports contain only the selected records. The Data sources panel explains provenance, lets you view one source, and removes imported records without changing the original files. Use the source filter or chat to separate recorded data from demos.

## Import format

Use **Import your logs**, **Data sources**, or **Add context**. Accepts JSON, JSONL, and plain-text transcripts, up to 5 MB per file and 2,000 imported runs per workspace. JSON accepts an array, `{ "runs": [...] }`, a single run, `{ "messages": [...] }`, or ChatGPT conversation exports with a message mapping. JSONL accepts one run or message per line and Codex rollout event logs. TXT recognizes `User:`, `Assistant:`, and `Tool:` labels. ChatGPT exports follow the selected message branch; Codex logs preserve messages and tool calls while skipping internal context and duplicate message events.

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
- `dist/charts.js`: chart bucketing and measurement aggregation.
- `dist/import.js`: bounded log and transcript parsing.
- `dist/data.js`: reproducible demo scenarios and the authentic request.
- `dist/styles.css`: responsive dark workspace.
- `vercel.json`: Vercel static hosting configuration; publishes only `dist/`.

The deployable output is the buildless `dist/` directory. The Google Fonts stylesheet is optional; system fonts serve as fallback.

## Deployment

The repository is configured for Vercel's Other framework preset, with no build or install command and `dist` as the output directory. After connecting the GitHub repository, Vercel can deploy updates from `main` automatically.

For a manual production deployment from a signed-in Vercel CLI:

```sh
vercel deploy --prod
```

The site requires no environment variables or server-side secrets. Local Vercel account settings, environment files, and legacy hosting metadata are excluded from Git.
