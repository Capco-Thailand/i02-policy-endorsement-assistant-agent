import { isDeepStrictEqual } from 'node:util';
import { Type, type Static } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import {
  FrequencySchema,
  RIDER_BENEFIT_ON_ADD_BAHT,
} from '@pea/calculator/contract';
import type { Policy } from '../auth/data.js';
import {
  RequestRecordSchema,
  validAllocation,
  validDate,
  type RequestInput,
  type RequestRecord,
} from './schema.js';

export const ChangeTypeSchema = Type.Union([
  Type.Literal('BENEFICIARY'),
  Type.Literal('ADDRESS'),
  Type.Literal('PAYMENT_FREQUENCY'),
  Type.Literal('ACCIDENTAL_DEATH_RIDER'),
]);
export const ComparisonSchema = Type.Object({
  source: Type.Union([
    Type.Object({ kind: Type.Literal('ORIGINAL_POLICY') }),
    Type.Object({
      kind: Type.Literal('APPROVED_PROPOSAL'),
      proposalId: Type.String(),
    }),
  ]),
  value: Type.Union([
    Type.Object({
      changeType: Type.Literal('BENEFICIARY'),
      beneficiaries: Type.Array(
        Type.Object({ name: Type.String(), allocationPercent: Type.Number() }),
      ),
    }),
    Type.Object({
      changeType: Type.Literal('ADDRESS'),
      correspondenceAddress: Type.Union([Type.String(), Type.Null()]),
    }),
    Type.Object({
      changeType: Type.Literal('PAYMENT_FREQUENCY'),
      paymentFrequency: FrequencySchema,
    }),
    Type.Object({
      changeType: Type.Literal('ACCIDENTAL_DEATH_RIDER'),
      riderBenefitBaht: Type.Number(),
    }),
  ]),
});
export type Comparison = Static<typeof ComparisonSchema>;
type ComparisonValue = Comparison['value'];

export type LinkedProposal = {
  id: string;
  policy_id: string;
  requester_id: string;
  request_id: string;
  payload: { requestedChange?: unknown };
  decision_time: string | null;
  approval_order: string | null;
  request_change_type: string | null;
  request_created_at: Date | null;
  request_payload: unknown;
};

function checkedRequest(
  value: unknown,
  row: LinkedProposal,
): RequestRecord | undefined {
  if (!Value.Check(RequestRecordSchema, value)) return;
  const request = value as RequestRecord;
  if (
    request.id !== row.request_id ||
    request.requesterId !== row.requester_id ||
    request.policyId !== row.policy_id ||
    request.changeType !== row.request_change_type ||
    !validDate(request.requestedEffectiveDate) ||
    !validAllocation(request) ||
    (request.changeType === 'ADDRESS' &&
      !request.correspondenceAddress.trim()) ||
    (request.changeType === 'BENEFICIARY' &&
      request.beneficiaries.some((beneficiary) => !beneficiary.name.trim()))
  )
    return;
  return request;
}

const RequestCategoryDeclaration = Type.Object({
  changeType: ChangeTypeSchema,
});

function linkedCategory(
  row: LinkedProposal,
): RequestInput['changeType'] | undefined {
  const category = row.request_change_type;
  if (!Value.Check(ChangeTypeSchema, category)) return;
  const declarations = [row.payload?.requestedChange, row.request_payload];
  if (
    declarations.some(
      (declaration) =>
        Value.Check(RequestCategoryDeclaration, declaration) &&
        declaration.changeType !== category,
    )
  )
    return;
  return category;
}

export function linkedRequest(row: LinkedProposal): RequestRecord | undefined {
  if (!linkedCategory(row)) return;
  const raw = row.request_payload;
  const linked =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? {
          id: row.request_id,
          requesterId: row.requester_id,
          policyId: row.policy_id,
          createdAt: row.request_created_at?.toISOString(),
          changeType: row.request_change_type,
          ...raw,
        }
      : undefined;
  const snapshot = checkedRequest(row.payload?.requestedChange, row);
  const fallback = checkedRequest(linked, row);
  if (
    snapshot &&
    fallback &&
    !isDeepStrictEqual(requestedValue(snapshot), requestedValue(fallback))
  )
    return;
  return snapshot ?? fallback;
}

function requestedValue(request: RequestInput): ComparisonValue {
  switch (request.changeType) {
    case 'ADDRESS':
      return {
        changeType: request.changeType,
        correspondenceAddress: request.correspondenceAddress.trim(),
      };
    case 'BENEFICIARY':
      return {
        changeType: request.changeType,
        beneficiaries: request.beneficiaries,
      };
    case 'PAYMENT_FREQUENCY':
      return {
        changeType: request.changeType,
        paymentFrequency: request.paymentFrequency,
      };
    case 'ACCIDENTAL_DEATH_RIDER':
      return {
        changeType: request.changeType,
        riderBenefitBaht:
          request.riderAction === 'ADD' ? RIDER_BENEFIT_ON_ADD_BAHT : 0,
      };
  }
}

export function matchesApprovedValue(
  comparison: Comparison,
  request: RequestInput,
): boolean {
  if (comparison.source.kind !== 'APPROVED_PROPOSAL') return false;
  const value = requestedValue(request);
  if (
    value.changeType === 'BENEFICIARY' &&
    comparison.value.changeType === 'BENEFICIARY'
  ) {
    const items = (beneficiaries: typeof value.beneficiaries) =>
      beneficiaries
        .map(({ name, allocationPercent }) =>
          JSON.stringify([name.trim(), allocationPercent]),
        )
        .sort();
    return isDeepStrictEqual(
      items(value.beneficiaries),
      items(comparison.value.beneficiaries),
    );
  }
  return isDeepStrictEqual(value, comparison.value);
}

function originalValue(
  policy: Policy,
  changeType: RequestInput['changeType'],
): ComparisonValue {
  switch (changeType) {
    case 'ADDRESS':
      return { changeType, correspondenceAddress: null };
    case 'BENEFICIARY':
      return { changeType, beneficiaries: policy.beneficiaries };
    case 'PAYMENT_FREQUENCY':
      return { changeType, paymentFrequency: policy.paymentFrequency };
    case 'ACCIDENTAL_DEATH_RIDER':
      return {
        changeType,
        riderBenefitBaht:
          policy.coverageTerms?.find(
            (term) => term.id === 'coverage.accidental-death',
          )?.amount ?? 0,
      };
  }
}

function knownEarlier(row: LinkedProposal, latest: LinkedProposal): boolean {
  if (!row.decision_time || !latest.decision_time) return false;
  const time = BigInt(row.decision_time);
  const latestTime = BigInt(latest.decision_time);
  if (time !== latestTime) return time < latestTime;
  return Boolean(
    row.approval_order &&
      latest.approval_order &&
      BigInt(row.approval_order) < BigInt(latest.approval_order),
  );
}

export function resolveComparison(
  policy: Policy,
  changeType: RequestInput['changeType'],
  approvals: LinkedProposal[],
): Comparison | undefined {
  const relevant = approvals
    .map((row) => ({ row, category: linkedCategory(row) }))
    .filter(
      ({ category }) => category === changeType || category === undefined,
    );
  const latest = relevant.find(({ category }) => category === changeType)?.row;
  if (!latest)
    return relevant.length === 0
      ? {
          source: { kind: 'ORIGINAL_POLICY' },
          value: originalValue(policy, changeType),
        }
      : undefined;
  if (relevant.some(({ row }) => row !== latest && !knownEarlier(row, latest)))
    return;
  const requested = linkedRequest(latest);
  if (requested && latest.decision_time)
    return {
      source: { kind: 'APPROVED_PROPOSAL', proposalId: latest.id },
      value: requestedValue(requested),
    };
}

export class WorkflowConflict extends Error {
  constructor(
    readonly error: string,
    readonly links: { proposalId?: string; proposalIds?: string[] } = {},
  ) {
    super(error);
  }

  response() {
    return { error: this.error, ...this.links };
  }
}
