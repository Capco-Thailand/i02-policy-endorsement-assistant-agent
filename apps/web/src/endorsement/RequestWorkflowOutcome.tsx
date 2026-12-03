import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { routes } from '../lib/routes';

export function RequestWorkflowOutcome({
  policyId,
  kind,
  proposalIds,
}: {
  policyId: string;
  kind: 'PENDING_PROPOSAL' | 'MULTIPLE_PENDING' | 'COMPARISON_UNAVAILABLE';
  proposalIds?: string[];
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [kind]);

  if (kind === 'COMPARISON_UNAVAILABLE')
    return (
      <section className="request-context" role="alert">
        <h2 ref={heading} tabIndex={-1}>
          Comparison unavailable
        </h2>
        <p>
          Details of a prior approval could not be verified. You can still open
          change history.
        </p>
        <Link href={routes.history}>View change history</Link>
      </section>
    );
  const isSingle = kind === 'PENDING_PROPOSAL';
  return (
    <section className="request-context" role={isSingle ? 'status' : 'alert'}>
      <h2 ref={heading} tabIndex={-1}>
        {isSingle
          ? 'Opening pending proposal…'
          : 'Several proposals await your decision'}
      </h2>
      {!isSingle && (
        <p>
          Review the pending proposals before starting a new request or
          replacement.
        </p>
      )}
      <ul>
        {proposalIds?.map((proposalId) => (
          <li key={proposalId}>
            <Link href={routes.proposal(policyId, proposalId)}>
              View pending proposal {proposalId}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
