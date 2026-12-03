# FR-21 — Repeat Endorsement Requests

**Title:** [Story] Submit a repeat endorsement or replace a pending proposal
**Labels:** `type:story`, `role:dev`
**GitHub Issue:** https://github.com/Capco-Thailand/i02-policy-endorsement-assistant-agent/issues/189
**Feature ID:** FR-21
**Product context:** [PRD](../PRD.md)
**Risk:** High — a stale comparison or competing approvals could record a decision the customer did not review.
**State:** Selected for delivery

## Summary and objective

Let a customer request another change in the same category on the same policy using their latest approved proposal as the comparison baseline. Let the customer explicitly replace a proposal that is awaiting their decision.

## User story or requirement

As a customer requesting another change to my policy, I want to see which value my new request builds on and replace a pending proposal if I change my mind, so I can review the intended change and revisit earlier proposals.

## Business or technical context

- The [API boundary](../ADR.md#decision) places ownership, proposal decisions, and writes on the server.
- A category is one of the four change types in [FR-02](../tickets/fr-02-create-endorsement-request.md). The policy detail continues to show the policy record. Prior approvals supply comparison values for this workflow under the [PRD's non-binding boundary](../PRD.md#3-product-and-safety-boundaries).
- [FR-20](../tickets/fr-20-fix-history-data-fetch.md) records that some approved legacy proposals have incomplete change details. A verified linked request can supply the value when its details are complete.

## Acceptance criteria

- [ ] For the authenticated owner of an active policy, the request and proposal identify the original policy value or the value from the latest approved proposal for the same policy and category, ordered by server-recorded approval. When an approved proposal supplies the value, both screens label its source and link to it. Pending, rejected, and replaced proposals are excluded from this lookup, as are proposals for other policies or categories.
- [ ] If a prior approval could affect the comparison and its category or value cannot be verified, show **Comparison unavailable** and block proposal creation. Use linked request details only after verifying the owner, policy, request, and proposal relationships. An approval with an unknown category blocks the comparison when it is newer than the latest verified approval for that category, cannot be ordered against it, or there is no verified approval for that category. Preserve all historical decisions.
- [ ] If the requested value matches the latest approved value for that policy and category, explain that it was already approved and link to that proposal. The duplicate creates no new proposal.
- [ ] Starting a request in a category with exactly one proposal awaiting decision opens that proposal. The owner can choose **Start a new request to replace this proposal**. The new form is prefilled with the pending request's values for editing and identifies the approved or original comparison value separately.
- [ ] When several legacy proposals await decision for one policy and category, list links to each existing proposal and pause new proposals and replacements until at most one remains. The customer can reject an existing pending proposal after reviewing its original comparison. Each approval still requires the freshness check.
- [ ] The owner can review the new comparison before confirming replacement. On success, the new proposal is available for decision and the prior proposal is marked **Replaced** in the same operation. The old proposal stays readable from its original link with its original comparison and a link to the replacement. It no longer accepts a decision.
- [ ] Leaving the replacement flow, failing eligibility or calculation, or failing to save the replacement leaves the old proposal available for decision. Retrying a successful replacement returns the same result. Concurrent approvals and replacements cannot approve a replaced proposal or leave two proposals awaiting decision for the same policy and category.
- [ ] If an approval changes the baseline or a value used in the quote after the customer opens the proposal, the server prevents approval of the stale comparison and requires the customer to review a refreshed proposal before approving.
- [ ] A new or replacement proposal passes a fresh [FR-08 assessment](../tickets/fr-08-check-endorsement-eligibility.md). Eligible requests affecting premium or benefits get a new [FR-09 calculation](../tickets/fr-09-calculate-premium-impact-mock-quote.md) from the validated comparison values. For example, after an approved monthly-to-annual change, an eligible request to return to monthly compares annual to monthly. Address and beneficiary changes continue to skip the calculator.
- [ ] Each approval has its own entry in the [FR-12](../tickets/fr-12-record-activity-audit-history.md) approved-only history, with a link to the exact comparison the customer reviewed. Earlier approvals keep their original values, status, and proposal identity. The latest approval only determines the comparison for a later request. The audit trail links the original and replacement records with the actor and server time.
- [ ] Session and ownership checks apply to all lookup, preview, replacement, and decision actions. An expired policy cannot start or submit a request or replacement. All proposal and approval actions use synthetic data and leave policy records and coverage unchanged.

## Scope and out of scope

- In scope — repeat requests, replacement of pending proposals, comparison and quote updates, stale proposal handling, and related audit records.
- Out of scope — new change types, eligibility rule changes, consumption by downstream systems, live insurer integration, issuance, policy writes, and coverage binding.

## Dependencies

- [FR-02](../tickets/fr-02-create-endorsement-request.md) and [FR-03](../tickets/fr-03-check-policy-access.md) for request data and policy access.
- [FR-08](../tickets/fr-08-check-endorsement-eligibility.md) and [FR-09](../tickets/fr-09-calculate-premium-impact-mock-quote.md) for assessment and calculation.
- [FR-10](../tickets/fr-10-create-draft-endorsement-for-human-approval.md), [FR-11](../tickets/fr-11-review-approve-reject-endorsement-draft.md), and [FR-12](../tickets/fr-12-record-activity-audit-history.md) for proposals, decisions, and history.
- Use isolated synthetic fixtures to verify that repeat requests for two policies owned by the same customer remain independent. [Expanding the Neon demo policy data](chore-expand-synthetic-policy-data.md) is tracked separately.

## Related subtasks

None identified.

## Accepted decisions and readiness

- 2026-12-03 — Use the latest customer-approved value for repeat requests in the same policy and category, preserve each proposal, and allow an explicit replacement of a pending proposal. Keep the pending proposal available if the replacement is abandoned or fails. Source — customer discussion.
- 2026-12-03 — The customer selected FR-21 and accepted the request and proposal layouts at desktop and 320px and the legacy approval and multiple-pending handling. Approved proposals retain their own history. The latest approval supplies the next same-category comparison. Replacing a pending proposal changes its status at confirmation. Integration with downstream systems is outside this delivery. Source — customer discussion.
- Verification focus — exercise a race between approval and replacement in separate sessions for the same synthetic account. Verify the recorded decision, replacement state, and audit trail together.
- Readiness — approved requirements and UX references are ready for ticket/UX review. Create or reuse the Issue after merge.

## UX handoff references

- Accepted [visual contract](../../_bmad-output/initiative-customer-ui-redesign/ux-fr-21/DESIGN.md) and [experience contract](../../_bmad-output/initiative-customer-ui-redesign/ux-fr-21/EXPERIENCE.md).
- Accepted [request layout](../../design/page/fr-21-request.html) and [proposal review layout](../../design/page/fr-21-proposal-review.html). Both extend the [FR-17 request](../tickets/fr-17-redesign-request-and-eligibility.md) and [FR-15 proposal review](../tickets/fr-15-redesign-policy-detail-and-proposal-review.md) patterns.

## Definition of Done

- [ ] Acceptance criteria satisfied
- [ ] Applicable browser, API, and persistence checks completed
- [ ] Relevant documentation updated
- [ ] Code review and CI checks passed
- [ ] Related Issues and PRs linked
- [ ] Progress and handover updated
- [ ] No unresolved blockers
