'use client';

import { Button } from '@/components/ui/button';
import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useEligibilityCheck } from '../lib/queries';
import { routes } from '../lib/routes';
import { ProposalPrepare } from './ProposalPrepare';

export function EligibilityCheck({
  policyId,
  requestId,
  compact = false,
  replacementFor,
  onEditRequest,
}: {
  policyId: string;
  requestId: string;
  compact?: boolean;
  replacementFor?: string;
  onEditRequest?: () => void;
}) {
  const check = useEligibilityCheck(policyId, requestId);
  const router = useRouter();
  const client = useQueryClient();
  const outcomeHeading = useRef<HTMLHeadingElement>(null);
  const decision = check.isError ? undefined : check.data;
  useEffect(() => {
    if (decision) outcomeHeading.current?.focus();
  }, [decision]);
  useEffect(() => {
    if (check.error?.message === 'UNAUTHORIZED') {
      client.clear();
      router.replace(`${routes.signIn}?ended=1`);
    }
  }, [check.error, client, router]);
  if (check.error?.message === 'UNAUTHORIZED') return null;
  if (check.error?.message === 'NOT_FOUND')
    return <p role="alert">This request is unavailable.</p>;
  if (
    check.error?.message === 'POLICY_EXPIRED' ||
    check.error?.message === 'INVALID_REQUEST'
  )
    return (
      <p role="alert">
        This request cannot be checked because its policy or recorded details
        are no longer valid.
      </p>
    );
  return (
    <section
      aria-label={compact ? 'Eligibility' : undefined}
      aria-labelledby={compact ? undefined : 'eligibility-heading'}
    >
      {!compact && <h3 id="eligibility-heading">Eligibility</h3>}
      {!compact && (
        <p>Check this recorded request, your policy, and cited rules.</p>
      )}
      <Button
        type="button"
        disabled={check.isPending}
        onClick={() => check.mutate()}
      >
        {check.isPending ? 'Checking this request…' : 'Check eligibility'}{' '}
        <span aria-hidden="true">→</span>
      </Button>
      {check.isError && (
        <p role="alert">Could not complete the check. Try again.</p>
      )}
      <div aria-live="polite">
        {check.isPending ? (
          <p>Checking this request…</p>
        ) : decision ? (
          <div
            className={`eligibility-result ${decision.outcome.toLowerCase()}`}
          >
            <h4 ref={outcomeHeading} tabIndex={-1}>
              {decision.outcome === 'CAN_PROCEED'
                ? 'Can proceed to a proposal'
                : decision.outcome === 'NEEDS_REVIEW'
                  ? 'Needs review'
                  : 'Cannot proceed'}
            </h4>
            <h5>Reason</h5>
            {decision.reasons.length > 0 && (
              <ul>
                {decision.reasons.map((reason, index) => (
                  <li key={`${decision.reasonCodes[index]}:${reason}`}>
                    {reason}
                  </li>
                ))}
              </ul>
            )}
            {decision.reasons.length === 0 && (
              <p>
                {decision.outcome === 'CAN_PROCEED'
                  ? 'No blocking reasons were returned for this request.'
                  : 'The eligibility service did not provide a reason for this result.'}
              </p>
            )}
            <h5>Next action</h5>
            <p className="eligibility-next-step">{decision.nextStep}</p>
            <p>No policy coverage has changed.</p>
            {decision.outcome === 'CAN_PROCEED' && (
              <ProposalPrepare
                policyId={policyId}
                requestId={requestId}
                replacementFor={replacementFor}
                onEditRequest={onEditRequest}
              />
            )}
          </div>
        ) : !compact ? (
          <p>
            Not checked yet. Select Check eligibility to see whether this
            request can continue.
          </p>
        ) : null}
      </div>
    </section>
  );
}
