# FR-21 verification

Requirements are in the [FR-21 ticket](../tickets/fr-21-repeat-endorsement-requests.md). The API tests use Fastify and PostgreSQL. Chromium uses the built application, API, calculator, and a fresh synthetic schema.

| Criterion | Scenario and evidence | Layer |
| --- | --- | --- |
| Comparison source and policy/category scope | The FR-21 repeat comparison scenario selects payment frequency on two policies under one account, checks the original and approved labels, and follows the approval source link on request and proposal. The quote integration test verifies the annual source does not replace policy facts. | Chromium, API |
| Incomplete legacy records | The legacy browser scenario blocks creation, opens the existing history, then sees readable details once the linked request supplies a verified value. The API test distinguishes older, newer, and unorderable approvals with unverifiable category. | Chromium, API |
| Duplicate requested value | Repeat request shows the approved proposal link, focuses the duplicate message, and retains inputs. The API test compares proposal rows before and after the rejected attempt. | Chromium, web component, API |
| Pending navigation and prefill | The replacement browser scenario opens the sole pending proposal from the category selector. It verifies the fixed category, prefilled requested value and date, and editable replacement date. | Chromium, web component |
| Several legacy pending proposals | The browser and decision integration tests list the existing proposals and prevent another request or replacement. Rejection remains available. | Chromium, API |
| Explicit replacement and original view | The replacement browser scenario checks separate confirmation controls, original and replacement links, dates, and disabled decisions on the old proposal. | Chromium, web component, API |
| Abandonment, rollback, retry, and race | The browser keeps the old proposal, checks failed assessment and calculation, simulates a failed confirmation, retries, and checks that the second session cannot approve the replaced proposal. The integration test induces an audit failure and races real approval and confirmation in separate sessions. | Chromium, API |
| Stale approval | The legacy browser scenario changes the approved baseline, focuses recovery after a stale attempt, and shows the fresh comparison before confirmation. The quote integration test also changes a structured rating input and verifies the reviewed snapshot remains intact. | Chromium, web component, API |
| Fresh assessment and calculation | Payment frequency round trip shows the calculator's annual and monthly totals. The quote suite covers unchanged address and beneficiary requests, referred rider, failed calculation, and policy evidence. | Chromium, API, calculator |
| Approved history and audit | The repeat browser scenario opens both approval links and compares policy data before and after. The replacement integration tests assert actor, server time, and both proposal IDs in the audit. | Chromium, API |
| Authorization, expiry, and synthetic boundary | Decision integration tests reject missing sessions, foreign policy paths and expired policy context. The browser regression covers session and ownership guards. Before/after policy reads match. | Chromium, API |

## Red to green

- Calculator contract initially priced the repeat request from the policy's monthly schedule and returned zero delta. Its approved annual comparison now prices a 108,000-satang annualized increase.
- API tests initially returned 503 for the repeat quote and 404 for the legacy context route. The same tests now return the verified comparison and reject duplicates with the source ID.
- The first replacement test showed a read implicitly promoted the preview. The corrected flow leaves it unconfirmed and commits only one winner in the approval and replacement race.
- Five web component tests initially failed on the missing source, pending navigation, prefill, preview, or stale recovery states. All five pass after wiring the API and controls.

## Evidence and limits

The runner attaches the application screenshots and accepted mockups at 320px and 1280px. On macOS it also compares the repeat form, repeat review, replacement preview, and first proposal review against reviewed application baselines. FR-08 still refers rider requests, so an approved repeat rider is outside the reachable browser workflow. The calculator suite verifies its rider contract directly.

The 2026-12-03 16:15:09 ICT post-review run passed 68 scenarios with four existing platform-specific skips. Local HTML report: `test-results/fr-21-repeat-endorsement-requests/report-20261203161509/e2e-20261203161509.html`.
