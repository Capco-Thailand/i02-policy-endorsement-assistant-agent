# [Chore] Expand synthetic policy data in Neon
**Title:** [Story] Add an active synthetic policy to the demo account
**Labels:** `type:story`, `role:dev`
**GitHub Issue:** https://github.com/Capco-Thailand/i02-policy-endorsement-assistant-agent/issues/185
**Product context:** [PRD](../PRD.md)
**Risk:** Medium. Incomplete fixtures could make the policy visible but unusable for endorsements.

## Summary and objective

Give the `narin` demo account a second active policy so customers can try the existing endorsement flow on more than one policy. Deliver it through repeatable seed and corpus loading commands and verify the result in the synthetic Neon demo database.

## Requirement

Add the following synthetic enrollment in the existing Secure Future Plan. Use a policy-specific wording document and rating record, and resolve endorsement rules through the existing `SECURE_FUTURE` product.

| Field | Value |
| --- | --- |
| Policy ID and owner | `POL-NARIN-003`, `narin` |
| Insurer and product | Example Mutual (Synthetic), Secure Future Plan v1 (`SECURE_FUTURE`) |
| Status and dates | `ACTIVE`, 2026-01-01 through 2035-12-31 |
| Payment frequency and beneficiary | `ANNUAL`, Kanya R. (100%) |
| Coverage | THB 750,000 life benefit |
| Exclusion | The life benefit does not cover death caused by intentional self-injury. |
| Payment-frequency example | Change to `MONTHLY` effective 2027-01-01. Current THB 9,000 annually. Proposed THB 810 monthly and THB 9,720 annualized. |

## Acceptance criteria

- [ ] **Seed.** A fresh seed creates the full enrollment above. `narin` still owns active `POL-NARIN-001` and expired `POL-NARIN-002`. `mali` still owns active `POL-MALI-001`.
- [ ] **Evidence and quote.** The structured values match `POL-NARIN-003:v1`. The existing detail and endorsement flow cite the policy's own wording. The payment-frequency example cites the applicable `SECURE_FUTURE` rule and returns the specified quote from the synthetic calculator.
- [ ] **Reapplication.** On an existing seeded database, run the seed and corpus loaders twice. The new policy, beneficiary, and selected wording exist exactly once. The existing policy records, requests, proposals, decisions, and audit history are preserved.
- [ ] **Neon demo.** After applying the seed and loading the corpus in the synthetic Neon demo database, `narin` can see the new policy in the policy list, open its detail, and start an endorsement. `mali` neither sees it in the list nor can open it directly. `POL-NARIN-002` remains visible to `narin` with the request action disabled.

## Scope and dependencies

- Add only synthetic seed, wording, and rating data needed for one enrollment. Preserve the existing customer screens, authorization, and non-binding endorsement flow.
- [Neon persistence](chore-migrate-persistence-to-neon.md) owns the existing seed and history. [FR-03](fr-03-check-policy-access.md) owns policy access. [FR-04](fr-04-retrieve-policy-details-with-rag.md) and [FR-05](fr-05-retrieve-endorsement-rules-with-rag.md) own policy and rule evidence. [FR-09](fr-09-calculate-premium-impact-mock-quote.md) owns calculation. [FR-14](fr-14-expand-policy-detail-with-coverage.md) owns the detail terms.
- This rollout is independent of FR-21 repeat-request work. FR-21 can use isolated fixtures.

## Accepted decisions and readiness

- 2026-12-03. Selected one additional active policy for `narin`. The existing Secure Future Plan supplies the product rules. Its fixture and exact payment-frequency example are defined above.
- The rollout target is the existing synthetic Neon demo database configured for the application in the developer's ignored repository-root `.env`. Use isolated PostgreSQL for automated tests and verify the demo target before applying the rollout.

## UX handoff references

N/A. The existing policy list, detail, and endorsement screens display the added enrollment.

## Definition of Done

- [ ] Acceptance criteria satisfied
- [ ] Applicable tests completed with criterion coverage recorded
- [ ] Demo setup documentation updated
- [ ] Code review and CI checks completed
- [ ] Related Issue and implementation PR linked
- [ ] Progress and handover updated
