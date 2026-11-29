# Using Signal as the Northstar Care team

Date: November 29, 2026. Agent: [Northstar Care](https://github.com/singhpoo/northstar-care-agent). User roles exercised: developer investigating failures and PM reviewing customer outcomes.

## Evidence and limits

The agent uses the actual OpenAI Agents SDK, application-owned order/return/refund-draft/handoff tools, and a measured execution recorder. All business inputs and orders are fictional. Its API access checks produced two recorded HTTP 429 credit-exhaustion failures. These are actual failed executions, not synthetic successful conversations. No tools ran before those requests failed; token usage, cost, and customer outcomes remain unknown. An earlier attempt failed to save because of a recorder path bug and is excluded from all counts.

The API project needs credits before successful live customer conversations and the six-case scenario suite can be verified. SDK-loop tests use clearly synthetic model adapters and temporary logs; they are not evidence of live model behavior. No production customer data or product CSAT was collected.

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

## Remaining verification

1. Fund the API project or select a funded key through secure setup.
2. Run the live v1 and v2 scenario commands; inspect their actual tool calls and outcomes in Signal.
3. Investigate any real agent defects those runs reveal and verify the repair through a second captured run.

The goal remains incomplete until successful live customer-service runs and their investigation have been verified.
