# Using Signal as the Northstar Care team

The Northstar Care team workflow was exercised on November 29 and December 1, 2026, from the perspective of a developer investigating failures and a PM reviewing customer outcomes. [Customer agent repository](https://github.com/singhpoo/northstar-care-agent)

## Evidence and limits

The default agent uses a bounded local rule engine, application-owned order/return/refund-draft/handoff tools, and a measured execution recorder. All business inputs and orders are fictional. Local Node and browser workflows need no API key and make no model calls. No production customer data or product CSAT was collected.

The optional OpenAI Agents SDK implementation remains separate. Its earlier access checks produced two recorded HTTP 429 credit-exhaustion failures. No tools ran before those requests failed; token usage, cost, and customer outcomes remain unknown. An earlier attempt failed to save because of a recorder path bug and is excluded from all counts. SDK-loop tests use clearly synthetic model adapters and temporary logs; they are not evidence of live model behavior.

## Observed friction and resulting changes

| Role and action in the original live UI | Observed behavior | Implemented response |
| --- | --- | --- |
| Developer: import the actual access-check capture | File preview worked, but each new capture required another export/import | Added explicit feed preview and opt-in five-second polling while the workspace is used; supplied identities update existing records |
| Developer: “Why is Northstar Care failing?” | Answer counted two failed runs and required manual error inspection | Added evidence-based failure classification, a specific API-credit next action, billing link, and direct access to the failing model step |
| PM: “How many customer requests did Northstar Care resolve?” | Answer switched to volume and reported two runs | Added conversation-level customer outcomes using the latest captured outcome; unknown stays unknown, independent of execution status |
| Review imported records | Version, environment, test-workload, and customer-outcome dimensions were discarded | Import, restoration, exports, scoped queries, and saved workbook contexts preserve these fields; test workloads receive an explicit label |
| Review the imported workspace | Header still said “Demo workspace” | Header now identifies demo, mixed, captured, or captured-test evidence from the current selection |
| Developer: reason about a recovered request | Parent execution success alone could hide failed child steps | Added tool-attempt reliability and recovered-execution counts; retry attempts remain distinct and inspectable |

## Browser verification after the changes

Connected `http://127.0.0.1:4174/api/signal` to local Signal through its new preview and confirmation controls. The preview showed Northstar Care, test environment, two captured failures, zero established customer outcomes, and the credit-exhaustion explanation before saving. Repeated polling and manual **Sync now** kept two records and advanced the last-sync timestamp without duplication.

The resulting investigation showed **API credits exhausted** with its supporting model span and actionable billing link. The PM question returned zero answered conversations and two unknown outcomes, with the test-workload qualification. “Which tools failed?” correctly showed zero captured tool attempts and redirected attention to the model/API failure. The central conversation remained visible beside the supporting evidence.

Automated checks cover independent customer/execution filters, stale failure-context reset for PM questions, latest-per-conversation outcomes, retry visibility, version sample qualifications, quota versus rate-limit diagnosis, endpoint validation, stable-ID upserts, feed identity validation, metadata redaction, and saved workbook dimensions.

## Earlier model-backed verification

The original model-backed scenario suite could not pass the exhausted API quota. The user's subsequent keyless direction removes that dependency from the default workflow; the optional model implementation remains unverified and separate.

## Keyless workflow requested by the user

The user subsequently asked to run without an API key. Northstar Care now defaults to a bounded local rule engine and executes actual order, policy, refund-draft, and handoff functions. The optional model implementation is isolated behind an explicit engine choice. A browser edition shares the same core and is included at `care/`; it records actual local execution into a browser capture source that Signal can preview and follow on the same origin.

Both versions' six scenarios were executed with the API key and base URL removed from the process. All twelve completed their required checks. The archived local capture contains 24 tool attempts: two deliberately injected timeouts, a v1 handoff, and a successful v2 retry. Its latest outcomes are three answered, five human-review, two needs-information, and two pending-approval conversations. No model calls were made.

Inspecting this evidence exposed two additional product issues. First, missing API usage was the wrong explanation for a local agent: Signal now preserves an explicit applicability flag, shows N/A, and excludes these records from token/cost capture gaps. Second, the earlier recovery count treated a successful handoff as a recovered tool. Recovery now requires a successful retry of the same supplied call, or explicit attempt evidence; the local capture has one recovered execution rather than two. Subsecond execution timings now use milliseconds, so fast local runs do not appear to take zero seconds.

The browser capture source uses explicit preview and connection, stable-ID upserts, source/runtime filters, and the existing collection policies. The default workflow needs no model key or remote ingestion service. The earlier requirement to fund an API project no longer applies to this keyless workflow.

## Hands-on keyless browser verification

Executed the six sample conversations in v1 and v2 through the browser agent. The captured-feed dialog showed twelve actual executions and 24 tool attempts. Signal previewed the local rule runtime, test environment, twelve reported outcomes, and zero execution failures before connection. The connected view stayed scoped to this browser source, separate from the Node and historical API captures.

As a PM, asked “How many customer requests did Northstar Care resolve?” Signal returned three answered, five human-review, two needs-information, and two pending-approval conversations. As a developer, asked “Which tools failed?” Signal showed two failed attempts and one recovered execution. Inspecting the v2 timeout showed the failed lookup and successful retry with the same call ID. Version comparison showed one answered case in v1 versus two in v2, with an explicit small-sample qualification.

Then sent “I would like a refund.” followed by “NS-1004” in the same conversation. The agent first requested the missing order number, then prepared a $32 refund draft requiring human approval. Signal followed the new captures and reported fourteen runs across thirteen conversations: three answered, five human-review, three pending-approval, and two needs-information outcomes. The developer view showed 27 tool attempts, two failed attempts, and one recovered execution. Repeated reloads preserved these counts and the selected source without reopening setup. API usage stayed N/A.

This exercise exposed and fixed additional friction:

- An existing connection could refresh the workspace while a different source was being previewed. Polling now waits while the source dialog is open.
- The browser agent’s feed link targeted the Node-only endpoint. It now opens the actual captured JSON in an accessible dialog.
- The delayed-order handoff used a generic explanation. It now includes the captured delay and pending carrier update.
- Returning from the agent repeated setup, and an older open Signal tab could overwrite a newer workspace. Returning to a connected source now resumes its evidence; versioned storage, merged capture identities, removal tombstones, and storage-event updates protect the shared browser workspace.
- Feed URL setup competed with the keyless path. The primary controls now open the customer agent and preview browser captures, with other feeds under an optional disclosure.

Signal’s 131 automated tests and syntax checks passed after these changes. Northstar’s twelve tests passed, including keyless execution with network access forbidden and the grounded delayed-order handoff. The exported browser edition identifies Northstar source commit `96a4a1952c9b2aea98b653972d396df29110b2fb` with a clean source tree.

## Public deployment on December 1, 2026

Vercel served the agent directory at `/care`. The page initially requested the workspace’s JavaScript from the site root, so clicking the sample button had no effect. The browser export now uses `/care/` as its base and links directly to the hosted Signal workspace. A regression test checks asset and onboarding URLs for both spellings of the directory and its index document.

On the public site, the agent executed six cases in each version. Signal previewed and connected all twelve runs. The PM chat reported three answered conversations, five for human review, two awaiting approval, and two requesting more information. The developer chat found two failed tool attempts out of 24. In the v2 trace, the failed lookup and successful retry shared a call ID. The v1 timeout opened a local handoff. Both version cards showed their six-run sample sizes. [Published customer agent](https://signal-observability.vercel.app/care) · [Signal workspace](https://signal-observability.vercel.app/)

A new two-message refund request produced a $32 draft for human approval. The connected overview updated to fourteen runs across thirteen conversations and retained the latest outcome on reload. At a 902-pixel browser width, the chat remained between the navigation rail and the supporting evidence.

Source review also exposed a blocked **Sync now** button. Signal now defers background reads while the dialog is open and honors an explicit refresh. The regression test covers a read already in flight when the dialog opens. In the published app, a new return-policy question arrived during review. Clicking **Sync now** advanced the import count from 16 to 17 and kept the dialog open. The Northstar source then showed 15 runs across 14 conversations, with four answered, five for human review, three awaiting approval, and two requesting information. The developer view counted 28 tool attempts, including two injected failures and one recovered execution.

The final release passed 132 Signal tests and 13 agent tests. All 32 files served by the public alias matched the deployed Git revision by SHA-256 and expected content type. [Vercel deployment](https://vercel.com/singhpoo/signal-observability/8xxAKDpLUrCT5r7o1n4hhhHRX9tb) · [Signal release source](https://github.com/singhpoo/signal-observability/commit/7ab2e04a98dbabfcfc36aaab205ec7c0a915f4a9) · [Agent release source](https://github.com/singhpoo/northstar-care-agent/commit/0656b8d794de7b7eb7b96ab548df3957d38d97a6)
