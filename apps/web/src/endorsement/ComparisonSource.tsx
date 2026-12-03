import Link from 'next/link';
import type { Comparison } from '../lib/api';
import { routes } from '../lib/routes';

export function frequencyLabel(frequency: string) {
  const value = frequency.toLowerCase().replace('_', '-');
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function comparisonValue(value: Comparison['value']) {
  switch (value.changeType) {
    case 'ADDRESS':
      return (
        value.correspondenceAddress ?? 'Not available in this policy record.'
      );
    case 'BENEFICIARY':
      return (
        value.beneficiaries
          .map(
            ({ name, allocationPercent }) => `${name} · ${allocationPercent}%`,
          )
          .join(', ') || 'No beneficiaries are recorded for this policy.'
      );
    case 'PAYMENT_FREQUENCY':
      return frequencyLabel(value.paymentFrequency);
    case 'ACCIDENTAL_DEATH_RIDER':
      return `Accidental death benefit · THB ${value.riderBenefitBaht.toLocaleString('en-US')}`;
  }
}

export function ComparisonSource({
  policyId,
  comparison,
}: {
  policyId: string;
  comparison: Comparison;
}) {
  if (comparison.source.kind === 'ORIGINAL_POLICY') {
    return (
      <section
        className="request-context"
        aria-labelledby="original-value-heading"
      >
        <h2 id="original-value-heading">Original policy value</h2>
        <p>{comparisonValue(comparison.value)}</p>
        <Link href={routes.policy(policyId)}>View current policy facts</Link>
      </section>
    );
  }

  const { proposalId } = comparison.source;
  return (
    <section
      className="request-context"
      aria-labelledby="approved-value-heading"
    >
      <h2 id="approved-value-heading">Latest approved proposal</h2>
      <p>{comparisonValue(comparison.value)}</p>
      <Link href={routes.proposal(policyId, proposalId)}>
        View approved proposal {proposalId}
      </Link>
    </section>
  );
}
