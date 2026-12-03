import { Button, buttonVariants } from '@/components/ui/button';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { WorkflowConflict, type Proposal } from '../lib/api';
import { useConfirmReplacement } from '../lib/queries';
import { routes } from '../lib/routes';
import { RequestWorkflowOutcome } from './RequestWorkflowOutcome';

export function ReplacementConfirmation({
  proposal,
  originalId,
}: {
  proposal: Proposal;
  originalId: string;
}) {
  const confirmation = useConfirmReplacement(proposal.policyId, proposal.id);
  const notice = useRef<HTMLHeadingElement>(null);
  const error = confirmation.error;
  useEffect(() => {
    if (error) notice.current?.focus();
  }, [error]);
  const conflict = error instanceof WorkflowConflict ? error : undefined;
  const stale = conflict?.message === 'STALE_COMPARISON';
  const expired = conflict?.message === 'POLICY_EXPIRED';
  const multiple = conflict?.message === 'MULTIPLE_PENDING';
  const unavailable = conflict?.message === 'COMPARISON_UNAVAILABLE';
  const cannotReplace =
    conflict?.message === 'REPLACEMENT_CONFLICT' ||
    error?.message === 'NOT_FOUND';
  const blocked = stale || expired || multiple || unavailable || cannotReplace;
  const original = routes.proposal(proposal.policyId, originalId);
  return (
    <section
      className="request-panel proposal-decision-panel proposal-workflow"
      aria-labelledby="replacement-heading"
    >
      <h2 id="replacement-heading">Confirm replacement</h2>
      <p>
        Replacing <Link href={original}>pending proposal {originalId}</Link>{' '}
        closes it for decision. The replacement will open for approval or
        rejection.
      </p>
      {error && !multiple && !unavailable && (
        <section role="alert">
          <h3 ref={notice} tabIndex={-1}>
            {stale ? 'Comparison changed' : 'Could not save the replacement'}
          </h3>
          <p>
            {expired
              ? 'This policy is expired. Change requests are unavailable.'
              : stale
                ? 'Review a fresh comparison before replacing the pending proposal.'
                : cannotReplace
                  ? 'Open the original proposal for its latest status.'
                  : 'You can try again or return to the original proposal.'}
          </p>
          {stale && (
            <Link
              href={routes.replacement(
                proposal.policyId,
                originalId,
                proposal.requestedChange.changeType,
              )}
            >
              Start a fresh replacement request
            </Link>
          )}
          {error.message === 'UNAUTHORIZED' && (
            <Link href={`${routes.signIn}?ended=1`}>Sign in again</Link>
          )}
        </section>
      )}
      {multiple && (
        <RequestWorkflowOutcome
          policyId={proposal.policyId}
          kind="MULTIPLE_PENDING"
          proposalIds={conflict?.proposalIds}
        />
      )}
      {unavailable && (
        <RequestWorkflowOutcome
          policyId={proposal.policyId}
          kind="COMPARISON_UNAVAILABLE"
        />
      )}
      {confirmation.isPending && <p role="status">Saving replacement…</p>}
      <div className="replacement-actions">
        <Button
          type="button"
          disabled={
            confirmation.isPending ||
            blocked ||
            error?.message === 'UNAUTHORIZED'
          }
          onClick={() => confirmation.mutate()}
        >
          Replace pending proposal
        </Button>
        <Link
          href={original}
          data-slot="button"
          className={buttonVariants({ variant: 'outline' })}
        >
          Keep pending proposal
        </Link>
      </div>
    </section>
  );
}
