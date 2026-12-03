'use client';

import { Button } from '@/components/ui/button';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { WorkflowConflict } from '../lib/api';
import { usePrepareProposal } from '../lib/queries';
import { routes } from '../lib/routes';
import { RequestWorkflowOutcome } from './RequestWorkflowOutcome';

export function ProposalPrepare({
  policyId,
  requestId,
  replacementFor,
  onEditRequest,
}: {
  policyId: string;
  requestId: string;
  replacementFor?: string;
  onEditRequest?: () => void;
}) {
  const prepare = usePrepareProposal(policyId, requestId);
  const router = useRouter();
  const error = prepare.error;
  const conflict = error instanceof WorkflowConflict ? error : undefined;
  const multiple = conflict?.message === 'MULTIPLE_PENDING';
  const unavailable = conflict?.message === 'COMPARISON_UNAVAILABLE';
  const duplicate = conflict?.message === 'ALREADY_APPROVED';
  const pending = conflict?.message === 'PENDING_PROPOSAL';
  const pendingId = pending ? conflict.proposalId : undefined;
  const expired = conflict?.message === 'POLICY_EXPIRED';
  const stale = conflict?.message === 'STALE_COMPARISON';
  const invalidTarget = conflict?.message === 'REPLACEMENT_CONFLICT';
  const comparisonLost =
    duplicate || unavailable || stale || expired || invalidTarget;
  const original = replacementFor && routes.proposal(policyId, replacementFor);
  return (
    <div>
      <Button
        type="button"
        disabled={
          prepare.isPending || Boolean(comparisonLost || multiple || pendingId)
        }
        onClick={async () => {
          try {
            const proposal = await prepare.mutateAsync();
            router.push(routes.proposal(policyId, proposal.id));
          } catch (cause) {
            if (cause instanceof Error && cause.message === 'UNAUTHORIZED') {
              router.replace(`${routes.signIn}?ended=1`);
            } else if (
              cause instanceof WorkflowConflict &&
              cause.message === 'PENDING_PROPOSAL' &&
              cause.proposalId
            ) {
              router.replace(routes.proposal(policyId, cause.proposalId));
            }
          }
        }}
      >
        {prepare.isPending
          ? 'Preparing proposal…'
          : 'Prepare proposal for review'}
      </Button>
      {unavailable && (
        <RequestWorkflowOutcome
          policyId={policyId}
          kind="COMPARISON_UNAVAILABLE"
        />
      )}
      {multiple && (
        <RequestWorkflowOutcome
          policyId={policyId}
          kind="MULTIPLE_PENDING"
          proposalIds={conflict?.proposalIds}
        />
      )}
      {pendingId && (
        <RequestWorkflowOutcome
          policyId={policyId}
          kind="PENDING_PROPOSAL"
          proposalIds={[pendingId]}
        />
      )}
      {prepare.isError && !unavailable && !multiple && !pendingId && (
        <p role="alert">
          {duplicate ? (
            <>
              This value was already approved.
              {conflict.proposalId && (
                <>
                  {' '}
                  <Link href={routes.proposal(policyId, conflict.proposalId)}>
                    View approved proposal {conflict.proposalId}
                  </Link>
                </>
              )}
            </>
          ) : expired ? (
            'This policy is expired. Change requests are unavailable.'
          ) : stale || invalidTarget ? (
            <>
              This request needs a fresh comparison.{' '}
              <Link href={original || routes.request(policyId)}>
                {original
                  ? 'Return to the original proposal'
                  : 'Start a new request'}
              </Link>
            </>
          ) : error?.message === 'CALCULATION_UNAVAILABLE' ? (
            'Could not calculate the proposal. Try again.'
          ) : error?.message === 'PROPOSAL_UNAVAILABLE' ? (
            'Could not save the proposal. Try again.'
          ) : error?.message === 'API_UNAVAILABLE' ? (
            'Could not prepare the proposal. Try again.'
          ) : (
            'This request cannot proceed to a proposal.'
          )}
        </p>
      )}
      {duplicate && onEditRequest && (
        <Button type="button" variant="outline" onClick={onEditRequest}>
          Edit request
        </Button>
      )}
    </div>
  );
}
