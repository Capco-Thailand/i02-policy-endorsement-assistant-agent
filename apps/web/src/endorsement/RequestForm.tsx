'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { StatusBadge } from '../components/StatusBadge';
import {
  WorkflowConflict,
  type ChangeType,
  type Comparison,
  type RequestBody,
  type RequestResult,
} from '../lib/api';
import {
  queryKeys,
  useCreateRequest,
  usePolicy,
  useRequestContext,
} from '../lib/queries';
import { routes } from '../lib/routes';
import { FocusHeading } from '../policies/FocusHeading';
import { EligibilityCheck } from './EligibilityCheck';
import { CurrentContext } from './CurrentContext';
import { ComparisonSource } from './ComparisonSource';
import { RecordedRequest } from './RecordedRequest';
import { RequestWorkflowOutcome } from './RequestWorkflowOutcome';

type Replacement = { proposalId: string; changeType: ChangeType };
type PrefilledReplacement = Replacement & {
  prefill: RequestResult['request'];
  comparison: Comparison;
  refreshing: boolean;
};
type Row = { id: number; name: string; allocationPercent: string };
const validDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value
  );
};

export function RequestForm({
  policyId,
  replacement,
}: {
  policyId: string;
  replacement?: Replacement;
}) {
  return replacement ? (
    <ReplacementRequest
      key={replacement.proposalId}
      policyId={policyId}
      replacement={replacement}
    />
  ) : (
    <RequestEditor policyId={policyId} />
  );
}

function ReplacementRequest({
  policyId,
  replacement,
}: {
  policyId: string;
  replacement: Replacement;
}) {
  const { proposalId, changeType } = replacement;
  const context = useRequestContext(policyId, changeType, proposalId);
  const client = useQueryClient();
  const router = useRouter();
  const contextError = context.error?.message;
  useEffect(() => {
    if (contextError === 'UNAUTHORIZED') {
      client.clear();
      router.replace(`${routes.signIn}?ended=1`);
    }
  }, [contextError, client, router]);
  if (contextError === 'UNAUTHORIZED') return null;
  if (context.data?.status === 'AVAILABLE' && context.data.prefill) {
    return (
      <RequestEditor
        policyId={policyId}
        replacement={{
          ...replacement,
          prefill: context.data.prefill,
          comparison: context.data.comparison,
          refreshing: context.isFetching,
        }}
      />
    );
  }
  const pendingPath = routes.proposal(policyId, proposalId);
  return (
    <>
      <Link className="policy-back" href={pendingPath}>
        Back to proposal {proposalId}
      </Link>
      <FocusHeading>Start a new request to replace this proposal</FocusHeading>
      {context.isPending && <p role="status">Checking the pending proposal…</p>}
      {context.isError && (
        <section role="alert">
          <p>
            {contextError === 'POLICY_EXPIRED'
              ? 'This policy is expired. Change requests are unavailable.'
              : contextError === 'NOT_FOUND' ||
                  contextError === 'REPLACEMENT_CONFLICT'
                ? 'This proposal cannot be replaced. Open its review for the latest status.'
                : 'Could not load this replacement request.'}
          </p>
          {contextError === 'API_UNAVAILABLE' && (
            <Button
              type="button"
              variant="outline"
              onClick={() => void context.refetch()}
            >
              Try again
            </Button>
          )}
        </section>
      )}
      {context.data?.status === 'MULTIPLE_PENDING' && (
        <RequestWorkflowOutcome
          policyId={policyId}
          kind="MULTIPLE_PENDING"
          proposalIds={context.data.proposalIds}
        />
      )}
      {(context.data?.status === 'COMPARISON_UNAVAILABLE' ||
        (context.data?.status === 'AVAILABLE' && !context.data.prefill)) && (
        <RequestWorkflowOutcome
          policyId={policyId}
          kind="COMPARISON_UNAVAILABLE"
        />
      )}
    </>
  );
}

function RequestEditor({
  policyId,
  replacement,
}: {
  policyId: string;
  replacement?: PrefilledReplacement;
}) {
  const prefill = replacement?.prefill;
  const query = usePolicy(policyId);
  const mutation = useCreateRequest(policyId, replacement?.proposalId);
  const client = useQueryClient();
  const router = useRouter();
  const errorRef = useRef<HTMLParagraphElement>(null);
  const inFlight = useRef(false);
  const nextRowId = useRef(
    prefill?.changeType === 'BENEFICIARY' ? prefill.beneficiaries.length : 1,
  );
  const [submitting, setSubmitting] = useState(false);
  const [changeType, setChangeType] = useState<ChangeType | ''>(
    prefill?.changeType ?? '',
  );
  const [requestedEffectiveDate, setDate] = useState(
    prefill?.requestedEffectiveDate ?? '',
  );
  const [correspondenceAddress, setAddress] = useState(
    prefill?.changeType === 'ADDRESS' ? prefill.correspondenceAddress : '',
  );
  const [paymentFrequency, setFrequency] = useState<
    'MONTHLY' | 'QUARTERLY' | 'SEMI_ANNUAL' | 'ANNUAL'
  >(
    prefill?.changeType === 'PAYMENT_FREQUENCY'
      ? prefill.paymentFrequency
      : 'MONTHLY',
  );
  const [riderAction, setRiderAction] = useState<'ADD' | 'REMOVE'>(
    prefill?.changeType === 'ACCIDENTAL_DEATH_RIDER'
      ? prefill.riderAction
      : 'ADD',
  );
  const [beneficiaries, setBeneficiaries] = useState<Row[]>(() =>
    prefill?.changeType === 'BENEFICIARY'
      ? prefill.beneficiaries.map((item, id) => ({
          id,
          name: item.name,
          allocationPercent: String(item.allocationPercent),
        }))
      : [{ id: 0, name: '', allocationPercent: '' }],
  );
  const context = useRequestContext(policyId, replacement ? '' : changeType);
  const comparison =
    replacement?.comparison ??
    (context.data?.status === 'AVAILABLE'
      ? context.data.comparison
      : undefined);
  const [approvedMatch, setApprovedMatch] = useState<string>();
  const [submitConflict, setSubmitConflict] = useState<WorkflowConflict>();
  const pendingId =
    !context.isFetching &&
    !context.isError &&
    context.data?.status === 'PENDING_PROPOSAL'
      ? context.data.proposalId
      : submitConflict?.message === 'PENDING_PROPOSAL'
        ? submitConflict.proposalId
        : undefined;
  const multipleIds =
    context.data?.status === 'MULTIPLE_PENDING'
      ? context.data.proposalIds
      : submitConflict?.message === 'MULTIPLE_PENDING'
        ? submitConflict.proposalIds
        : undefined;
  const unavailable =
    context.data?.status === 'COMPARISON_UNAVAILABLE' ||
    submitConflict?.message === 'COMPARISON_UNAVAILABLE';
  const canSubmit =
    Boolean(comparison) &&
    !replacement?.refreshing &&
    !context.isFetching &&
    !context.isError &&
    !pendingId &&
    !multipleIds &&
    !unavailable;
  const [error, setError] = useState('');
  const [errorField, setErrorField] = useState('');
  const [expiredOnSubmit, setExpiredOnSubmit] = useState(false);
  const [saved, setSaved] = useState<RequestResult>();
  const editRequest = () => {
    setSaved(undefined);
    void client.invalidateQueries({
      queryKey: queryKeys.requestContexts(policyId),
    });
  };
  const allocationTotal = beneficiaries.reduce(
    (sum, item) => sum + (Number(item.allocationPercent) || 0),
    0,
  );
  const beneficiaryReady =
    beneficiaries.length > 0 &&
    beneficiaries.every(
      (row) =>
        row.name.trim() &&
        row.allocationPercent &&
        Number.isFinite(Number(row.allocationPercent)) &&
        Number(row.allocationPercent) > 0,
    ) &&
    allocationTotal === 100;
  const ready =
    validDate(requestedEffectiveDate) &&
    (changeType === 'BENEFICIARY'
      ? beneficiaryReady
      : changeType === 'ADDRESS'
        ? Boolean(correspondenceAddress.trim())
        : changeType === 'PAYMENT_FREQUENCY' ||
          changeType === 'ACCIDENTAL_DEATH_RIDER');

  useEffect(() => {
    if (
      query.error?.message === 'UNAUTHORIZED' ||
      context.error?.message === 'UNAUTHORIZED'
    ) {
      client.clear();
      router.replace(`${routes.signIn}?ended=1`);
    }
  }, [query.error, context.error, client, router]);
  useEffect(() => {
    if (pendingId) router.replace(routes.proposal(policyId, pendingId));
  }, [pendingId, policyId, router]);
  useEffect(() => {
    if (!error) return;
    if (errorField) document.getElementById(errorField)?.focus();
    else errorRef.current?.focus();
  }, [error, errorField]);
  useEffect(() => {
    if (changeType && !replacement)
      document.getElementById('change-fields-heading')?.focus();
  }, [changeType, replacement]);

  if (query.isPending)
    return (
      <>
        <FocusHeading>Loading policy…</FocusHeading>
        <p role="status">Loading policy…</p>
      </>
    );
  if (query.isError) {
    if (query.error.message === 'UNAUTHORIZED') return null;
    return (
      <>
        <FocusHeading>Policy unavailable</FocusHeading>
        <p role="alert">
          {query.error.message === 'NOT_FOUND'
            ? 'This policy is unavailable.'
            : 'Could not load policy.'}
        </p>
        {query.error.message !== 'NOT_FOUND' && (
          <Button type="button" onClick={() => void query.refetch()}>
            Try again
          </Button>
        )}
      </>
    );
  }
  const { policy } = query.data;
  if (
    policy.status !== 'ACTIVE' ||
    expiredOnSubmit ||
    context.error?.message === 'POLICY_EXPIRED'
  )
    return (
      <>
        <FocusHeading>Change request unavailable</FocusHeading>
        <p>{policy.id} · EXPIRED</p>
        <p role="alert">
          This policy is expired. Change requests are unavailable.
        </p>
        <Link href={routes.policy(policyId)}>Back to policy</Link>
      </>
    );

  const updateRow = (index: number, patch: Partial<Row>) =>
    setBeneficiaries((rows) =>
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlight.current || !canSubmit || !comparison) return;
    setError('');
    setErrorField('');
    setApprovedMatch(undefined);
    const fieldError = (field: string, message: string) => {
      setErrorField(field);
      setError(message);
    };
    if (!changeType) {
      fieldError('change-type', 'Choose a change type.');
      return;
    }
    if (!validDate(requestedEffectiveDate)) {
      fieldError('requested-date', 'Enter a valid requested effective date.');
      return;
    }
    let body: RequestBody;
    if (changeType === 'BENEFICIARY') {
      const invalidName = beneficiaries.findIndex((item) => !item.name.trim());
      if (invalidName >= 0) {
        fieldError(
          `beneficiary-name-${invalidName}`,
          'Enter a beneficiary name.',
        );
        return;
      }
      const invalidAllocation = beneficiaries.findIndex(
        (item) =>
          !item.allocationPercent ||
          !Number.isFinite(Number(item.allocationPercent)) ||
          Number(item.allocationPercent) <= 0,
      );
      if (invalidAllocation >= 0) {
        fieldError(
          `allocation-${invalidAllocation}`,
          'Enter a positive allocation percentage.',
        );
        return;
      }
      const rows = beneficiaries.map((item) => ({
        name: item.name.trim(),
        allocationPercent: Number(item.allocationPercent),
      }));
      if (rows.reduce((sum, item) => sum + item.allocationPercent, 0) !== 100) {
        fieldError(
          'allocation-0',
          'Enter beneficiaries with allocations totaling exactly 100%.',
        );
        return;
      }
      body = { changeType, requestedEffectiveDate, beneficiaries: rows };
    } else if (changeType === 'ADDRESS') {
      if (!correspondenceAddress.trim()) {
        fieldError('address', 'Enter a correspondence address.');
        return;
      }
      body = {
        changeType,
        requestedEffectiveDate,
        correspondenceAddress: correspondenceAddress.trim(),
      };
    } else if (changeType === 'PAYMENT_FREQUENCY')
      body = { changeType, requestedEffectiveDate, paymentFrequency };
    else body = { changeType, requestedEffectiveDate, riderAction };
    inFlight.current = true;
    setSubmitting(true);
    try {
      const result = await mutation.mutateAsync(body);
      setSaved(result);
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : 'API_UNAVAILABLE';
      if (
        cause instanceof WorkflowConflict &&
        cause.message === 'ALREADY_APPROVED'
      ) {
        setError('This value was already approved.');
        setApprovedMatch(cause.proposalId);
        return;
      }
      if (
        cause instanceof WorkflowConflict &&
        [
          'PENDING_PROPOSAL',
          'MULTIPLE_PENDING',
          'COMPARISON_UNAVAILABLE',
        ].includes(code)
      ) {
        setSubmitConflict(cause);
        return;
      }
      if (code === 'REPLACEMENT_CONFLICT') {
        setError(
          'This proposal cannot be replaced. Open its review for the latest status.',
        );
        return;
      }
      if (code === 'POLICY_EXPIRED') {
        setExpiredOnSubmit(true);
        return;
      }
      if (code === 'INVALID_REQUESTED_EFFECTIVE_DATE') {
        fieldError('requested-date', 'Enter a valid requested effective date.');
        return;
      }
      if (code === 'INVALID_ALLOCATION' || code === 'INVALID_BENEFICIARIES') {
        fieldError(
          'allocation-0',
          'Enter beneficiaries with allocations totaling exactly 100%.',
        );
        return;
      }
      if (code === 'INVALID_CORRESPONDENCE_ADDRESS') {
        fieldError('address', 'Enter a correspondence address.');
        return;
      }
      setError(
        code === 'API_UNAVAILABLE'
          ? 'Could not record request. Try again.'
          : code === 'UNAUTHORIZED'
            ? 'Your session ended. Sign in again.'
            : code === 'NOT_FOUND'
              ? 'This policy is unavailable.'
              : 'Check the entered fields and try again.',
      );
      if (code === 'UNAUTHORIZED') {
        client.clear();
        router.replace(`${routes.signIn}?ended=1`);
      }
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };
  const pendingPath =
    replacement && routes.proposal(policyId, replacement.proposalId);
  const backPath =
    pendingPath ?? (saved ? routes.policies : routes.policy(policyId));
  return (
    <>
      <Link className="policy-back" href={backPath}>
        <span aria-hidden="true">←</span>{' '}
        {pendingPath
          ? 'Back to pending proposal'
          : saved
            ? 'Back to policies'
            : 'Back to policy'}
      </Link>
      {!saved && (
        <div className="policy-heading">
          <div>
            <FocusHeading>
              {replacement
                ? 'Start a new request to replace this proposal'
                : 'Request a policy change'}
            </FocusHeading>
            <p className="policy-id">
              {policy.label} · {policy.id}
            </p>
          </div>
          <StatusBadge status="ACTIVE">ACTIVE</StatusBadge>
        </div>
      )}
      {saved ? (
        <div className="request-recorded-page">
          <p className="request-eyebrow">Policy {policy.id} / Request</p>
          <section className="request-panel recorded-panel">
            <RecordedRequest
              request={saved.request}
              comparison={saved.comparison}
              replacing={Boolean(replacement)}
            />
            <EligibilityCheck
              policyId={policyId}
              requestId={saved.request.id}
              replacementFor={replacement?.proposalId}
              onEditRequest={editRequest}
              compact
            />
          </section>
        </div>
      ) : (
        <form
          className="request-panel"
          onSubmit={(event) => void submit(event)}
          noValidate
        >
          {replacement && pendingPath ? (
            <p>
              Prefilled from{' '}
              <Link href={pendingPath}>
                pending proposal {replacement.proposalId}
              </Link>
              . The proposal stays available until you confirm a replacement.
            </p>
          ) : (
            <h2>What would you like to change?</h2>
          )}
          <label htmlFor="change-type">Change type</label>
          <select
            id="change-type"
            disabled={Boolean(replacement)}
            aria-describedby={
              errorField === 'change-type' ? 'change-type-error' : undefined
            }
            value={changeType}
            onChange={(event) => {
              setChangeType(event.target.value as ChangeType | '');
              setError('');
              setErrorField('');
              setApprovedMatch(undefined);
              setSubmitConflict(undefined);
            }}
            required
          >
            <option value="">Choose a change</option>
            <option value="BENEFICIARY">Beneficiary</option>
            <option value="ADDRESS">Correspondence address</option>
            <option value="PAYMENT_FREQUENCY">Payment frequency</option>
            <option value="ACCIDENTAL_DEATH_RIDER">
              Accidental-death rider
            </option>
          </select>
          {errorField === 'change-type' && (
            <p id="change-type-error" role="alert" className="request-error">
              {error}
            </p>
          )}
          {pendingId && (
            <RequestWorkflowOutcome
              policyId={policyId}
              kind="PENDING_PROPOSAL"
              proposalIds={[pendingId]}
            />
          )}
          {multipleIds && (
            <RequestWorkflowOutcome
              policyId={policyId}
              kind="MULTIPLE_PENDING"
              proposalIds={multipleIds}
            />
          )}
          {unavailable && (
            <RequestWorkflowOutcome
              policyId={policyId}
              kind="COMPARISON_UNAVAILABLE"
            />
          )}
          {changeType && !replacement && context.isPending && (
            <p role="status">Checking the comparison…</p>
          )}
          {changeType && context.isError && (
            <div role="alert">
              <p>Could not check the comparison. Try again.</p>
              <Button
                type="button"
                variant="outline"
                onClick={() => void context.refetch()}
              >
                Try again
              </Button>
            </div>
          )}
          {comparison?.source.kind === 'APPROVED_PROPOSAL' ? (
            <ComparisonSource policyId={policyId} comparison={comparison} />
          ) : (
            comparison &&
            changeType && (
              <CurrentContext
                policy={policy}
                changeType={changeType}
                comparison={comparison}
              />
            )
          )}
          {changeType && (
            <h2 className="request-change-heading">Requested change</h2>
          )}
          {changeType === 'BENEFICIARY' && (
            <fieldset>
              <legend>
                <span id="change-fields-heading" tabIndex={-1}>
                  Replacement beneficiaries
                </span>
              </legend>
              <p>Replace the full list. Allocations must total exactly 100%.</p>
              <p className="allocation-total" role="status">
                Total allocation: {allocationTotal}% ·{' '}
                <span>
                  {allocationTotal === 100
                    ? 'Exactly 100%'
                    : allocationTotal < 100
                      ? 'Under 100%'
                      : 'Over 100%'}
                </span>
              </p>
              {beneficiaries.map((row, index) => (
                <div className="beneficiary-row" key={row.id}>
                  <label>
                    Beneficiary name {index + 1}
                    <Input
                      id={`beneficiary-name-${index}`}
                      aria-describedby={
                        errorField === `beneficiary-name-${index}`
                          ? 'beneficiaries-error'
                          : undefined
                      }
                      value={row.name}
                      onChange={(event) =>
                        updateRow(index, { name: event.target.value })
                      }
                      required
                    />
                  </label>
                  <label>
                    Allocation percent {index + 1}
                    <Input
                      id={`allocation-${index}`}
                      aria-describedby={
                        errorField === `allocation-${index}`
                          ? 'beneficiaries-error'
                          : undefined
                      }
                      type="number"
                      min="0.01"
                      max="100"
                      step="any"
                      value={row.allocationPercent}
                      onChange={(event) =>
                        updateRow(index, {
                          allocationPercent: event.target.value,
                        })
                      }
                      required
                    />
                  </label>
                  <Button
                    variant="outline"
                    type="button"
                    onClick={() =>
                      setBeneficiaries((rows) =>
                        rows.filter((_, i) => i !== index),
                      )
                    }
                    disabled={beneficiaries.length === 1}
                  >
                    Remove beneficiary {index + 1}
                  </Button>
                </div>
              ))}
              <Button
                variant="outline"
                type="button"
                onClick={() =>
                  setBeneficiaries((rows) => [
                    ...rows,
                    {
                      id: nextRowId.current++,
                      name: '',
                      allocationPercent: '',
                    },
                  ])
                }
              >
                Add beneficiary
              </Button>
              {(errorField.startsWith('allocation-') ||
                errorField.startsWith('beneficiary-name-')) && (
                <p
                  id="beneficiaries-error"
                  role="alert"
                  className="request-error"
                >
                  {error}
                </p>
              )}
            </fieldset>
          )}
          {changeType === 'ADDRESS' && (
            <fieldset>
              <legend>
                <span id="change-fields-heading" tabIndex={-1}>
                  Correspondence address change
                </span>
              </legend>
              <label htmlFor="address">Correspondence address</label>
              <textarea
                id="address"
                aria-describedby={
                  errorField === 'address' ? 'address-error' : undefined
                }
                value={correspondenceAddress}
                onChange={(event) => setAddress(event.target.value)}
                required
              />
              {errorField === 'address' && (
                <p id="address-error" role="alert" className="request-error">
                  {error}
                </p>
              )}
            </fieldset>
          )}
          {changeType === 'PAYMENT_FREQUENCY' && (
            <fieldset>
              <legend>
                <span id="change-fields-heading" tabIndex={-1}>
                  Payment frequency change
                </span>
              </legend>
              <label htmlFor="frequency">New payment frequency</label>
              <select
                id="frequency"
                value={paymentFrequency}
                onChange={(event) =>
                  setFrequency(event.target.value as typeof paymentFrequency)
                }
              >
                <option value="MONTHLY">Monthly</option>
                <option value="QUARTERLY">Quarterly</option>
                <option value="SEMI_ANNUAL">Semi-annual</option>
                <option value="ANNUAL">Annual</option>
              </select>
            </fieldset>
          )}
          {changeType === 'ACCIDENTAL_DEATH_RIDER' && (
            <fieldset>
              <legend>
                <span id="change-fields-heading" tabIndex={-1}>
                  Accidental-death rider change
                </span>
              </legend>
              <label htmlFor="rider">Accidental-death rider action</label>
              <select
                id="rider"
                value={riderAction}
                onChange={(event) =>
                  setRiderAction(event.target.value as typeof riderAction)
                }
              >
                <option value="ADD">Add</option>
                <option value="REMOVE">Remove</option>
              </select>
            </fieldset>
          )}
          <label htmlFor="requested-date">Requested effective date</label>
          <Input
            id="requested-date"
            aria-describedby={
              errorField === 'requested-date'
                ? 'requested-date-error'
                : 'requested-date-help'
            }
            type="date"
            value={requestedEffectiveDate}
            onChange={(event) => setDate(event.target.value)}
            required
          />
          <small id="requested-date-help">
            Required. Use a valid calendar date. Eligibility checks the policy
            term.
          </small>
          {errorField === 'requested-date' && (
            <p id="requested-date-error" role="alert" className="request-error">
              {error}
            </p>
          )}
          {error && !errorField && (
            <p
              ref={errorRef}
              tabIndex={-1}
              role="alert"
              className="request-error"
            >
              {error}
              {approvedMatch && (
                <>
                  {' '}
                  <Link
                    className="request-alert-link"
                    href={routes.proposal(policyId, approvedMatch)}
                  >
                    View approved proposal {approvedMatch}
                  </Link>
                </>
              )}
            </p>
          )}
          {submitting && <p role="status">Recording request…</p>}
          <Button
            type="submit"
            disabled={!canSubmit || !ready || submitting || mutation.isPending}
          >
            {submitting || mutation.isPending
              ? 'Recording…'
              : replacement
                ? 'Record replacement request'
                : 'Record request'}
          </Button>
        </form>
      )}
    </>
  );
}
