---
status: final
updated: 2026-12-03
sources:
  - docs/tickets/fr-21-repeat-endorsement-requests.md
---

# FR-21 experience contract

## Foundation

Responsive customer web in the existing shadcn and Base UI system. The [visual contract](DESIGN.md) and this document govern the mockups. The [ticket](../../../docs/tickets/fr-21-repeat-endorsement-requests.md) owns the acceptance criteria. The API supplies all comparison values, source links, and workflow outcomes.

## Information Architecture

- [Request](../../../design/page/fr-21-request.html) presents the selected policy and category, baseline source, requested values, and assessment action. Replacement keeps the category fixed and prepopulates the pending request’s editable fields, including its requested effective date.
- [Proposal](../../../design/page/fr-21-proposal-review.html) presents stored comparisons, assessment evidence, quote where applicable, and actions for its state. An eligible replacement preview uses the proposal layout with explicit confirmation.
- Policy detail continues to show policy facts. Approved history links to the original approved proposal when its detail is available.

## Voice and Tone

Use “Latest approved proposal” or “Original policy value” for the source. Name the proposal in each link. Put the non-binding explanation before decision controls. Use “This value was already approved” for a duplicate and “Comparison unavailable” when the server cannot verify a relevant approval.

## Component Patterns

| Component         | Behavior                                                                                                                                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Comparison source | Place {components.comparison-source.background} before editable or comparable values. An approval source links to that exact proposal.                                                                           |
| Proposal actions  | On an available pending proposal, show the usual decision controls and “Start a new request to replace this proposal.” A replacement preview offers only “Replace pending proposal” and “Keep pending proposal.” |
| Decision history  | Each approval has its own entry. An incomplete legacy entry follows FR-20.                                                                                                                                       |

## State Patterns

| State                                                      | Customer experience                                                                                                     |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Pending proposal for selected category                     | Open its review page. The owner can decide or open a prefilled replacement form.                                        |
| Duplicate of latest approval                               | Show the prior approval link beside the message. Preserve the inputs so the customer can edit.                          |
| Comparison unavailable                                     | Explain that an older approval cannot be verified. Block proposal creation. Keep history accessible.                    |
| Assessment or calculation fails, or replacement save fails | Show the reason and applicable retry or return action. Keep the pending proposal available for decision.                |
| Replacement succeeds                                       | Open the new pending proposal. The older link shows “Replaced,” its original comparison, and a link to the replacement. |
| Comparison is stale at decision                            | Explain what changed when known. Require review of a fresh proposal before approval.                                    |
| Several legacy proposals await decision                    | Show links to each pending proposal. Apply the ticket rules for decisions and replacements.                             |
| Policy expired or session ended                            | Use the existing access and eligibility states. Preserve access to authorized history after sign-in.                    |

## Interaction Primitives

The customer checks eligibility before reviewing a replacement. Closing the preview, going back, or choosing “Keep pending proposal” leaves the original pending. Focus the new page heading on navigation and the outcome heading after an in-place response. Keep input values during recoverable errors and preserve the original proposal link throughout the replacement flow.

## Accessibility Floor

At 320px the comparison pairs and actions stack in DOM order. Keep each field label associated with both values, source links underlined, and nominal touch targets at least 44px. Announce assessment and save outcomes in a live region and place keyboard focus at the relevant heading after a state change. Give all decision and replacement links names that identify their purpose and target.

## Key Flows

1. Narin opens a payment-frequency request after approving an annual proposal. The form shows “Annual” with its source link. He selects “Monthly,” gets a fresh assessment, and sees a proposal comparing annual to monthly.
2. Narin opens pending proposal PRP-0421 and changes its effective date in the prefilled replacement form. He reviews the quote and date before confirming replacement. The new proposal opens for decision. PRP-0421 stays readable, with its original date and a link to the replacement.
3. Narin opens the old proposal in a second session while the first session confirms replacement. The old page shows the latest status when he attempts approval and directs him to the replacement.
