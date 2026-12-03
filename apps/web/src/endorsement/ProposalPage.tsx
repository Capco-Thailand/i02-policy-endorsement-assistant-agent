'use client';

import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import {
  WorkflowConflict,
  type Proposal,
  type ProposalDetail,
} from '../lib/api';
import { FocusHeading } from '../policies/FocusHeading';
import {
  useDecideProposal,
  useProposal,
  useRequestContext,
} from '../lib/queries';
import { routes } from '../lib/routes';
import { ProposalReview, isRepeatReview } from './ProposalReview';
import { ProposalDecision } from './ProposalDecision';
import { ReplacementConfirmation } from './ReplacementConfirmation';
import { RequestWorkflowOutcome } from './RequestWorkflowOutcome';
import { frequencyLabel } from './ComparisonSource';

export function ProposalPage({
  policyId,
  proposalId,
}: {
  policyId: string;
  proposalId: string;
}) {
  const proposal = useProposal(policyId, proposalId);
  const failure =
    proposal.error instanceof WorkflowConflict ? proposal.error : undefined;
  const pendingId =
    failure?.message === 'PENDING_PROPOSAL' ? failure.proposalId : undefined;
  const originalId =
    proposal.data?.status === 'REPLACEMENT_PREVIEW'
      ? proposal.data.replacesProposalId
      : undefined;
  return (
    <>
      <Link
        className="policy-back"
        href={
          originalId
            ? routes.proposal(policyId, originalId)
            : routes.policy(policyId)
        }
      >
        <span aria-hidden="true">←</span>{' '}
        {originalId ? 'Back to pending proposal' : 'Back to policy'}
      </Link>
      {proposal.isPending ? (
        <p role="status">Loading proposal…</p>
      ) : pendingId ? (
        <PendingDraftRecovery policyId={policyId} proposalId={pendingId} />
      ) : failure?.message === 'MULTIPLE_PENDING' ? (
        <RequestWorkflowOutcome
          policyId={policyId}
          kind="MULTIPLE_PENDING"
          proposalIds={failure.proposalIds}
        />
      ) : proposal.isError ? (
        <section role="alert">
          <FocusHeading>Proposal unavailable</FocusHeading>
          {proposal.error.message === 'UNAUTHORIZED' ? (
            <Link href={`${routes.signIn}?ended=1`}>Sign in again</Link>
          ) : proposal.error.message === 'STALE_COMPARISON' ? (
            <>
              <p>
                The comparison changed before this proposal could be reviewed.
              </p>
              <Link href={routes.request(policyId)}>Start a new request</Link>
            </>
          ) : (
            <>
              <p>
                {proposal.error.message === 'NOT_FOUND'
                  ? 'This proposal is unavailable.'
                  : 'Could not load the proposal. Try again.'}
              </p>
              {proposal.error.message !== 'NOT_FOUND' && (
                <Button type="button" onClick={() => void proposal.refetch()}>
                  Try again
                </Button>
              )}
            </>
          )}
        </section>
      ) : 'detailStatus' in proposal.data ? (
        <LegacyApproval proposal={proposal.data} />
      ) : proposal.data.impact.status === 'CALCULATED' &&
        !proposal.data.impact.quote ? (
        <section role="alert" className="request-panel">
          <h1>Proposal quote unavailable</h1>
          <p>
            Cannot review this proposal yet. Its server quote is unavailable.
          </p>
          <Button type="button" onClick={() => void proposal.refetch()}>
            Try again
          </Button>
        </section>
      ) : (
        <>
          <ProposalReview proposal={proposal.data} />
          {proposal.data.status === 'PENDING_APPROVAL' && (
            <PendingDecision proposal={proposal.data} />
          )}
          {proposal.data.status === 'REPLACEMENT_PREVIEW' &&
            proposal.data.replacesProposalId && (
              <ReplacementConfirmation
                proposal={proposal.data}
                originalId={proposal.data.replacesProposalId}
              />
            )}
        </>
      )}
    </>
  );
}

function PendingDraftRecovery({
  policyId,
  proposalId,
}: {
  policyId: string;
  proposalId: string;
}) {
  const router = useRouter();
  useEffect(() => {
    router.replace(routes.proposal(policyId, proposalId));
  }, [router, policyId, proposalId]);
  return (
    <RequestWorkflowOutcome
      policyId={policyId}
      kind="PENDING_PROPOSAL"
      proposalIds={[proposalId]}
    />
  );
}

function PendingDecision({ proposal }: { proposal: Proposal }) {
  const { policyId, id, requestedChange } = proposal;
  const decision = useDecideProposal(policyId, id);
  const context = useRequestContext(policyId, requestedChange.changeType, id);
  const notice = useRef<HTMLHeadingElement>(null);
  const error = decision.error;
  const conflict = error instanceof WorkflowConflict ? error : undefined;
  const stale = conflict?.message === 'STALE_COMPARISON';
  const replaced = conflict?.message === 'DECISION_CONFLICT';
  const expired = conflict?.message === 'POLICY_EXPIRED';
  const unauthorized = error?.message === 'UNAUTHORIZED';
  const recovery = stale || replaced || expired || unauthorized;
  useEffect(() => {
    if (recovery) notice.current?.focus();
  }, [recovery, error]);
  const replacement = routes.replacement(
    policyId,
    id,
    requestedChange.changeType,
  );
  if (unauthorized)
    return (
      <section className="request-context" role="alert">
        <h2 ref={notice} tabIndex={-1}>
          Your session ended
        </h2>
        <Link href={`${routes.signIn}?ended=1`}>Sign in again</Link>
      </section>
    );
  return (
    <>
      {recovery && (
        <section className="request-context proposal-workflow" role="alert">
          <h2 ref={notice} tabIndex={-1}>
            {stale
              ? 'Comparison changed'
              : expired
                ? 'Policy expired'
                : 'This proposal can no longer be decided'}
          </h2>
          {stale && (
            <>
              <p>Review an updated comparison before approving.</p>
              <Link href={replacement}>Review a fresh proposal</Link>
            </>
          )}
          {expired && (
            <p>This policy is expired and the proposal cannot be approved.</p>
          )}
          {replaced && conflict?.proposalId && (
            <Link href={routes.proposal(policyId, conflict.proposalId)}>
              View replacement proposal {conflict.proposalId}
            </Link>
          )}
        </section>
      )}
      {!replaced && (
        <ProposalDecision
          onDecide={decision.mutate}
          isPending={decision.isPending}
          isError={decision.isError && !recovery}
          approvalBlocked={stale || expired}
          showBoundary={!isRepeatReview(proposal)}
        />
      )}
      {!recovery && (
        <>
          {context.data?.status === 'MULTIPLE_PENDING' && (
            <RequestWorkflowOutcome
              policyId={policyId}
              kind="MULTIPLE_PENDING"
              proposalIds={context.data.proposalIds}
            />
          )}
          {context.data?.status === 'AVAILABLE' &&
            context.data.prefill &&
            !context.isError && (
              <p className="proposal-workflow">
                <Link href={replacement}>
                  Start a new request to replace this proposal
                </Link>
              </p>
            )}
        </>
      )}
    </>
  );
}

function LegacyApproval({
  proposal,
}: {
  proposal: Extract<ProposalDetail, { detailStatus: 'INCOMPLETE' }>;
}) {
  const change = proposal.requestedChange;
  return (
    <section className="request-panel proposal-workflow">
      <FocusHeading>Approved proposal {proposal.id}</FocusHeading>
      <p>Original proposal details unavailable.</p>
      <dl>
        <dt>Request ID</dt>
        <dd>{proposal.requestId}</dd>
        {proposal.decidedAt && (
          <>
            <dt>Approved on</dt>
            <dd>
              <time dateTime={proposal.decidedAt}>
                {new Intl.DateTimeFormat('en-GB', {
                  dateStyle: 'long',
                  timeZone: 'Asia/Bangkok',
                }).format(new Date(proposal.decidedAt))}
              </time>
            </dd>
          </>
        )}
        {change && (
          <>
            <dt>Requested change from the linked request</dt>
            <dd>
              {change.changeType === 'ADDRESS'
                ? change.correspondenceAddress
                : change.changeType === 'PAYMENT_FREQUENCY'
                  ? frequencyLabel(change.paymentFrequency)
                  : change.changeType === 'ACCIDENTAL_DEATH_RIDER'
                    ? `${change.riderAction === 'ADD' ? 'Add' : 'Remove'} accidental-death rider`
                    : change.beneficiaries
                        .map(
                          (item) => `${item.name} · ${item.allocationPercent}%`,
                        )
                        .join(', ')}
            </dd>
          </>
        )}
      </dl>
      <Link href={routes.history}>View change history</Link>
    </section>
  );
}
