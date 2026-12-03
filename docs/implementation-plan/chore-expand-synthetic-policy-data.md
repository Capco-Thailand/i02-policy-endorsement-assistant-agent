---
title: 'Expand synthetic policy data in Neon'
type: chore
ticket: 'chore-expand-synthetic-policy-data'
created: '2026-12-03'
status: built
baseline_revision: '77b72bafdd93816297f9b6ee653cf4fefefcf4f5'
route: oneshot
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context: ['docs/tickets/chore-expand-synthetic-policy-data.md', 'docs/CODING_STANDARDS.md', 'docs/TESTING_STANDARD.md']
---

<frozen-after-approval reason="human-owned intent">

## Intent

**Problem** The `narin` demo account has one active policy, which limits demonstrations of the existing endorsement flow.

**Approach** Add the `POL-NARIN-003` Secure Future Plan enrollment from [Issue #185](https://github.com/Capco-Thailand/i02-policy-endorsement-assistant-agent/issues/185) and its [ticket](../tickets/chore-expand-synthetic-policy-data.md). Reuse the existing product rules. Apply the checked seed and corpus to the configured synthetic Neon database and verify the existing customer screens there.

</frozen-after-approval>

## Tasks & Acceptance

- [x] Extend the persistence integration test through the database seed and policy repository. Check fixture facts, owners, statuses, and exactly one enrollment after reseeding. This covers persistence independently of corpus or calculator data.
- [x] Add the structured fixture to `apps/api/src/db.ts`.
- [x] Extend the evidence integration test through the corpus loader and owner-authenticated detail response. Check that reloading keeps the selected document unique and returns its own confirmed terms. This covers policy wording independently of the calculator and browser.
- [x] Add the policy-specific document in `apps/ai/corpus/policies.json`.
- [x] Add a Playwright scenario through the customer UI for eligibility and the exact premium. Verify the policy and rule citations on its existing API response. The browser and real calculator together prove the quoted result and request path.
- [x] Add the policy rating in `apps/calculator/fixtures/synthetic-rating-v1.json`.
- [x] Verify browser ownership and the expired-policy restriction. Verify unchanged legacy rows by snapshotting pre-existing policy, request, proposal, decision, and audit data before two applications on an isolated upgrade database.
- [x] Update demo setup documentation in `docs/API_DEVELOPMENT.md`.
- [x] Apply the additive seed and corpus changes to the synthetic Neon database. Check both customers and the expired-policy restriction there.

## Implementation Notes

Use the existing loaders and customer workflow for this additive fixture. The requester confirmed the PostgreSQL, API, and browser test interfaces on 2026-12-03.

## Plan Change Log

## Review Triage Log

- Medium, patched. The additional row would change the reviewed FR-16 list screenshots. The Windows-only visual test now uses the two rows from its reviewed reference. Functional tests exercise the live three-row list. The Windows comparison requires a Windows runner.
- Medium, patched. The quote scenario now checks current and proposed premiums in separate cells and the exact proposed annualized total.
- Medium, patched. `apps/api/src/proposal-decision.integration.test.ts` verifies exact request, decided proposal, and audit rows after both loaders run twice. The focused integration run passed (2/2).

## Verification

- Run the focused PostgreSQL and browser tests red, then green against an isolated synthetic database.
- Run `npm test`, `npm run typecheck`, `npm run format:check`, `npm run build`, and `npm run test:e2e` against the isolated environment where applicable.
- Record the dated browser report and evidence for the four criteria. Verify Neon after applying the same repository commands.

### Local verification on 2026-12-03

- **Seed.** The persistence test first failed because `POL-NARIN-003` was missing. It passed after the structured fixture was added. The full API suite confirms both customers' exact policy lists.
- **Evidence and quote.** The evidence test exposed the missing selected document and then the unresolved policy terms. It passed with the versioned wording and product registration. The Chromium quote scenario reached eligible status with the correct citations, failed to create a proposal with the rating absent, and passed after adding the fixture. It verifies THB 9,000 annually, THB 810 monthly, and THB 9,720 annualized.
- **Reapplication.** Seed and corpus each ran twice against an isolated copy of the previous database. Fingerprints matched for 3 original policies, 4 beneficiaries, 2 requests, 1 proposal with a decision, and 26 audit events. The new policy, beneficiary, document, and document selection each appeared once.
- Workspace tests passed (206). Typecheck and format check passed. Next.js production build passed with Webpack after the local sandbox blocked Turbopack's helper port.
- **Browser coverage.** Chromium regression on 2026-12-03 at 14:36 ICT passed 62 scenarios and skipped four Windows-only scenarios. Two macOS FR-10 proposal screenshots failed against the older baseline. The same failures reproduced against the original three-policy database at 14:35 ICT. This ticket makes no proposal UI change.
  - Full report `test-results/chore-expand-synthetic-policy-data/report-20261203143601/e2e-20261203143601.html`.
  - Original-database reproduction `test-results/chore-expand-synthetic-policy-data/report-20261203143517/e2e-20261203143517.html`.
  - Focused Chromium run after review passed both ticket scenarios and both FR-19 viewport scenarios. Report `test-results/chore-expand-synthetic-policy-data/report-20261203143737/e2e-20261203143737.html`.
- **Neon demo.** On 2026-12-03, ran `db:seed` and `db:load-corpus` against the configured synthetic Neon database. Original policy, beneficiary, request, proposal, decision, and audit fingerprints matched across application. Confirmed exactly one new owned policy, beneficiary, document, and selection. Chromium verified that Narin opens the new policy and starts a request, Mali cannot list or open it, and the expired policy remains visible with no request action. Hosted access report `test-results/chore-expand-synthetic-policy-data/report-20261203143852/e2e-20261203143852.html`. The calculated quote was verified with the real calculator on isolated PostgreSQL.

### CI follow-up

- The first Linux Chromium run confirmed all ticket scenarios and exposed a timing race in the existing FR-16 session-expiry test. Its [CI trace artifact](https://github.com/Capco-Thailand/i02-policy-endorsement-assistant-agent/actions/runs/47059768322) showed the test reloading the sign-in URL before the browser registered the policy navigation. The sign-in helper now waits for the policy URL. Five targeted repetitions passed at 14:44 ICT. Report `test-results/chore-expand-synthetic-policy-data/report-20261203144413/e2e-20261203144413.html`.
