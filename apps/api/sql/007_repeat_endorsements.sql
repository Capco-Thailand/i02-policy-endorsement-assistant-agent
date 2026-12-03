ALTER TABLE endorsement_proposals DROP CONSTRAINT IF EXISTS endorsement_proposals_status_check;
ALTER TABLE endorsement_proposals ADD CONSTRAINT endorsement_proposals_status_check
  CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'REPLACEMENT_PREVIEW', 'REPLACED'));
ALTER TABLE endorsement_proposals ADD COLUMN IF NOT EXISTS approval_order bigint;
ALTER TABLE endorsement_requests ADD COLUMN IF NOT EXISTS replacement_for text;
CREATE INDEX IF NOT EXISTS endorsement_proposals_category_lookup_idx
  ON endorsement_proposals(requester_id, policy_id, status, decided_at DESC);
