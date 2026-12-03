---
title: 'FR-21 — Repeat Endorsement Requests'
type: feature
ticket: 'fr-21-repeat-endorsement-requests'
created: '2026-12-03'
status: built
baseline_revision: '9c02d0654796a2ea7782e33d004bab0b3edab3ae'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - docs/tickets/fr-21-repeat-endorsement-requests.md
  - docs/CODING_STANDARDS.md
  - docs/TESTING_STANDARD.md
  - _bmad-output/initiative-customer-ui-redesign/ux-fr-21/DESIGN.md
  - _bmad-output/initiative-customer-ui-redesign/ux-fr-21/EXPERIENCE.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** A repeat request compares against the original policy, and customers lack an explicit way to replace a pending proposal.
**Approach:** Resolve and store the comparison server-side. Prepare replacements for review, then commit the status changes and audit together.

## Boundaries & Constraints

**Always:** Scope reads and writes to an authenticated owner. Apply active-policy checks and fresh FR-08 assessment. Quote eligible premium or benefit changes with FR-09. Keep each historical comparison and approval.
**Never:** Change policy data, bind coverage, change eligibility or rating rules, or add downstream integration.

## I/O & Edge-Case Matrix

| Given | When | Then |
| --- | --- | --- |
| No approval, or a verified approval | Owner starts a request | Show the original value or latest same-policy and category approval, with its link. |
| Legacy approval may affect comparison | Owner starts or submits | Verify linked records and server order. Unresolved relevant approval blocks creation. History stays readable. |
| Requested value equals approved value | Owner submits | Show the approved proposal link and preserve input. No proposal is created. |
| One or several pending proposals | Owner selects category | Open the sole pending proposal, or list all and pause creation and replacement. Existing pending proposals can be rejected after review. |
| One pending proposal | Owner edits and reviews a replacement | Prefill request fields. Confirmation commits both statuses and audit, retry returns the same result, and cancellation or failure leaves the original pending. |
| Baseline or quote inputs changed | Owner attempts approval | Reject stale approval and require review of a fresh comparison. A concurrent replacement and approval have one winner. |
| Expired policy, invalid session, or different owner | Caller attempts protected work | Existing access and policy guards block the operation. |
| Customer approves repeat proposal | Customer opens history | Both approvals link to their original comparisons. Policy detail still shows the original record. |

</frozen-after-approval>

## Code Map

- `apps/api/src/app.ts`: reuse guards, `assess`, calculator client, and request/proposal routes. Keep evidence reconciliation on the original policy.
- `apps/api/src/db.ts`, `apps/api/sql/`: extend proposal save/present/decide transactions and reuse the owner/policy/request join from history. Legacy request `change_type` is stored outside JSON.
- `apps/calculator/src/{contract,calculator}.ts` and `apps/api/src/endorsement/calculator-client.ts`: retain exact fixture checks on original facts, price and validate the separate server-authorized comparison.
- `apps/web/src/lib/{api,api-types,queries,routes}.ts`: use typed outcomes, recovery links, and cache invalidation.
- `apps/web/src/endorsement/RequestForm.tsx`, `CurrentContext.tsx`, `ProposalPage.tsx`, `ProposalReview.tsx`, and `ProposalDecision.tsx`: reuse validated inputs and review. Share the source panel. Separate replacement confirmation from approval actions.

## Tasks & Acceptance

- [x] Red in `apps/api/src/quote.integration.test.ts` and calculator tests for annual approval → monthly quote, duplicate, same-owner second policy, and verified legacy fallback. Add a baseline resolver, preserve original-fact validation, and store source identity, comparison values and quote inputs. Return readable legacy source details when historical comparison is incomplete. Assert address and beneficiary skip calculation.
- [x] Red in `apps/api/src/proposal-decision.integration.test.ts` for two sessions racing approval vs replacement, retry, rollback, legacy multiple pending, stale quote inputs, session/ownership and expiry. Add migration and per-policy transaction lock shared by presentation, replacement and decisions. Keep previews outside ordinary promotion. At confirmation revalidate preview, pending target, active ownership and input snapshot. Persist both statuses, links and actor/time audit atomically. Require fresh preview and review for stale approval.
- [x] Red in corresponding web component tests and `e2e/fr21.spec.ts`. Wire request lookup, prefill, duplicate, unavailable, replacement, stale and replaced views. Regenerate OpenAPI client types. Verify keyboard focus, status announcements and 320px reflow. Isolate shared mutating test fixtures for existing API and browser cases.
- [x] Update `docs/PRD.md` and `docs/API_DEVELOPMENT.md` for repeat behavior and typed outcomes. Record criterion coverage beside this plan for the implementation PR linked to Issue #189.

## Implementation Notes

Run implementation and tests from this plan’s worktree root. The ignored worktree .env configures the isolated synthetic PostgreSQL instance prepared for this run. Export its variables for integration and browser test commands.

Use server-recorded approval order. Retain legacy records and distinguish an address absent in the original policy from unverifiable approval details. Capture comparison snapshots before presenting, preserve them across terminal transitions, and validate under the same lock before accepting approval.

## Plan Change Log

- 2026-12-03 — Customer approved the plan and authorized implementation.

- 2026-12-03 — Draft from merged UX PR #188 and linked Issue #189. Preflight passed.

## Review Triage Log

| Finding | Verdict | Route and evidence |
| --- | --- | --- |
| Legacy records disagree about change category | High | Patch. Verified the fallback accepted a relational category even when the stored snapshot named another. Conflicts block all potentially relevant lookups. |
| Recorded form uses cached comparison | Medium | Patch. The POST check and displayed comparison came from separate reads. Return the comparison used in the locked acceptance. |
| Concurrent DRAFT presentation drops recovery IDs | Medium | Patch. The 409 handler retained IDs in the client error but the proposal screen only offered retry. Route or link to existing proposals. |
| Duplicate after recording has no edit action | Medium | Patch. The form is still mounted with the inputs in state. Reopen it and refresh comparison on Edit request. |
| Confirmation retry depends on later status or expiry | High | Patch. The owned preview and original replacement link establish the prior transition. Retry returns its confirmation result even if a later decision or expiry occurred. |
| Workflow 503 hides the cause of preparation failure | Medium | Patch. Preserve preparation error codes and show the appropriate recovery. |
| Reference captures lack visual regression assertions | Medium | Patch. Compare the 320px request and proposal and 1280px preview against reviewed platform baselines. |


## Design Notes

Use the accepted source panel and confirmation view. A replaced proposal keeps its bookmark and links to its replacement.

## Verification

The independent review identified seven findings. All seven were fixed. The complete repository tests, typecheck, formatting and production build passed after the fixes. Chromium passed 68 scenarios, including all four FR-21 scenarios. Four existing platform-specific screenshots were skipped on macOS. See the [criterion record](fr-21-criterion-traceability.md).

- Record focused red/green outputs, then run `npm test`, `npm run typecheck`, `npm run format:check`, and `npm run build -w apps/web`.
- Run `npm run test:e2e` on a disposable synthetic database. Attach screenshots for repeat, replacement, stale and legacy states. Record the dated report path, evidence per criterion, and uncovered cases.
