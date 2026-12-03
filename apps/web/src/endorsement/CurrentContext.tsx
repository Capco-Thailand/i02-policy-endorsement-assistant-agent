import Link from 'next/link';
import type { Comparison, PolicyDetail } from '../lib/api';
import { routes } from '../lib/routes';
import { comparisonValue } from './ComparisonSource';

type ChangeType =
  | 'BENEFICIARY'
  | 'ADDRESS'
  | 'PAYMENT_FREQUENCY'
  | 'ACCIDENTAL_DEATH_RIDER';

export function CurrentContext({
  policy,
  changeType,
  comparison,
}: {
  policy: PolicyDetail;
  changeType: ChangeType;
  comparison: Comparison;
}) {
  const coverage = policy.terms?.coverages.find(
    (item) => item.id === 'coverage.accidental-death',
  );
  const beneficiaries =
    comparison.value.changeType === 'BENEFICIARY'
      ? comparison.value.beneficiaries
      : [];
  return (
    <section
      className="request-context"
      aria-labelledby="current-policy-heading"
    >
      <h2 id="current-policy-heading">Current policy</h2>
      <p>Original policy value</p>
      {changeType === 'BENEFICIARY' &&
        (beneficiaries.length ? (
          <ul className="request-current-beneficiaries">
            {beneficiaries.map((item) => (
              <li key={item.name}>
                {item.name} · {item.allocationPercent}%
              </li>
            ))}
          </ul>
        ) : (
          <p>No beneficiaries are recorded for this policy.</p>
        ))}
      {(changeType === 'ADDRESS' || changeType === 'PAYMENT_FREQUENCY') && (
        <p>{comparisonValue(comparison.value)}</p>
      )}
      {changeType === 'ACCIDENTAL_DEATH_RIDER' && (
        <>
          {coverage?.status === 'confirmed' ? (
            <>
              <p>
                {coverage.value.name} · {coverage.value.currency}{' '}
                {coverage.value.amount.toLocaleString('en-US')}
              </p>
            </>
          ) : (
            <p>
              Confirmed accidental-death coverage is not available in this
              policy record.
            </p>
          )}
          <p>Current rider on/off state is not supplied.</p>
        </>
      )}
      <Link href={routes.policy(policy.id)}>View current policy facts</Link>
    </section>
  );
}
