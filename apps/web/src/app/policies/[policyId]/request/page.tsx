import { SessionGate } from '../../../../auth/SessionGate';
import { SignOutButton } from '../../../../auth/SignOutButton';
import { RequestForm } from '../../../../endorsement/RequestForm';
import { Brand } from '../../../../components/Brand';
import type { ChangeType } from '../../../../lib/api';
import { notFound } from 'next/navigation';

const changeTypes: readonly ChangeType[] = [
  'BENEFICIARY',
  'ADDRESS',
  'PAYMENT_FREQUENCY',
  'ACCIDENTAL_DEATH_RIDER',
];

export default async function RequestPage({
  params,
  searchParams,
}: {
  params: Promise<{ policyId: string }>;
  searchParams: Promise<{
    replacementFor?: string | string[];
    changeType?: string | string[];
  }>;
}) {
  const [{ policyId }, query] = await Promise.all([params, searchParams]);
  const changeType = changeTypes.find((type) => type === query.changeType);
  const replacementFor = query.replacementFor;
  if (
    replacementFor !== undefined &&
    (typeof replacementFor !== 'string' || !replacementFor || !changeType)
  )
    notFound();
  const replacement =
    replacementFor && changeType
      ? { proposalId: replacementFor, changeType }
      : undefined;
  return (
    <SessionGate>
      <header className="site-header">
        <Brand />
        <SignOutButton />
      </header>
      <main className="policy-shell">
        <RequestForm policyId={policyId} replacement={replacement} />
      </main>
    </SessionGate>
  );
}
