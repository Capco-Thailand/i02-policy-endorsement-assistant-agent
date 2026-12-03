import Fastify from 'fastify';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { PoolClient } from 'pg';
import {
  RequestBody,
  RequestRecordSchema,
  validAllocation,
  validDate,
  type RequestInput,
  type RequestRecord,
} from './endorsement/schema.js';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import swagger from '@fastify/swagger';
import { Type, type Static, type TSchema } from '@sinclair/typebox';
import { database } from './db.js';
import {
  ChangeTypeSchema,
  ComparisonSchema,
  linkedRequest,
  matchesApprovedValue,
  resolveComparison,
  WorkflowConflict,
  type Comparison,
} from './endorsement/comparison.js';
import { mayDecideProposal, ownsPolicy } from './auth/guards.js';
import { COOKIE_NAME, SESSION_LIFETIME_MS } from './auth/session.js';
import { encodeQuery, ENCODER_VERSION } from '../../ai/retrieval.js';
import { retrieveRules, type RuleStore } from './rules.js';
import {
  decideEligibility,
  validateEligibilityRequest,
} from './endorsement/eligibility.js';
import { retrievePolicyEvidence } from './endorsement/policy-evidence.js';
import { Value } from '@sinclair/typebox/value';
import {
  matchesPolicyFactsSnapshot,
  reconcileEvidence,
  type UnresolvedReason,
} from './evidence.js';
import { policyTerms } from './policy-terms.js';
import type { Policy } from './auth/data.js';
import {
  QuoteInputSchema,
  QuoteSchema,
  type QuoteContract,
  type QuoteInputContract,
} from '@pea/calculator/contract';
import {
  calculatorClient as defaultCalculatorClient,
  validQuote,
  type CalculatorClient,
} from './endorsement/calculator-client.js';

const ErrorSchema = Type.Object({ error: Type.String() });
const WorkflowErrorSchema = Type.Object({
  error: Type.String(),
  proposalId: Type.Optional(Type.String()),
  proposalIds: Type.Optional(Type.Array(Type.String())),
});
const ReplacementQuery = Type.Object({
  replacementFor: Type.Optional(Type.String({ minLength: 1 })),
});
const RequestContextQuery = Type.Composite([
  ReplacementQuery,
  Type.Object({ changeType: ChangeTypeSchema }),
]);
const RequestContextSchema = Type.Union([
  Type.Object({
    status: Type.Literal('AVAILABLE'),
    comparison: ComparisonSchema,
    prefill: Type.Optional(RequestRecordSchema),
  }),
  Type.Object({
    status: Type.Literal('PENDING_PROPOSAL'),
    proposalId: Type.String(),
  }),
  Type.Object({
    status: Type.Literal('MULTIPLE_PENDING'),
    proposalIds: Type.Array(Type.String()),
  }),
  Type.Object({ status: Type.Literal('COMPARISON_UNAVAILABLE') }),
]);
const ActorSchema = Type.Object({
  id: Type.String(),
  accountId: Type.String(),
  name: Type.String(),
});
const PolicySchema = Type.Object({
  id: Type.String(),
  label: Type.String(),
  status: Type.Union([Type.Literal('ACTIVE'), Type.Literal('EXPIRED')]),
});
const TermCitation = Type.Object({
  sourceId: Type.String(),
  title: Type.String(),
  version: Type.String(),
  sectionId: Type.String(),
  excerpt: Type.String(),
});
const TermReason = Type.Union([
  Type.Literal('MISSING_DOCUMENT'),
  Type.Literal('MISSING_SECTION'),
  Type.Literal('STALE_DOCUMENT'),
  Type.Literal('STALE_ENCODER'),
  Type.Literal('CONFLICTING_EVIDENCE'),
]);
const Term = <T extends TSchema>(value: T) =>
  Type.Union([
    Type.Object({
      status: Type.Literal('confirmed'),
      value,
      citation: TermCitation,
    }),
    Type.Object({
      status: Type.Literal('unresolved'),
      reason: TermReason,
      citation: Type.Optional(TermCitation),
    }),
  ]);
const ProductTerm = Term(
  Type.Object({
    insurer: Type.String(),
    type: Type.String(),
    name: Type.String(),
    version: Type.String(),
  }),
);
const CoverageTerm = Term(
  Type.Object({
    name: Type.String(),
    amount: Type.Number(),
    currency: Type.String(),
  }),
);
const ExclusionTerm = Term(Type.String());
const PolicyDetailSchema = Type.Object({
  ...PolicySchema.properties,
  effectiveDate: Type.String({ format: 'date' }),
  expiryDate: Type.String({ format: 'date' }),
  paymentFrequency: Type.Union([
    Type.Literal('MONTHLY'),
    Type.Literal('ANNUAL'),
  ]),
  beneficiaries: Type.Array(
    Type.Object({ name: Type.String(), allocationPercent: Type.Number() }),
  ),
  terms: Type.Object({
    product: ProductTerm,
    coverages: Type.Array(
      Type.Intersect([Type.Object({ id: Type.String() }), CoverageTerm]),
    ),
    exclusions: Type.Array(
      Type.Intersect([Type.Object({ id: Type.String() }), ExclusionTerm]),
    ),
  }),
});
const SignInBody = Type.Object(
  {
    accountId: Type.String({ minLength: 1 }),
    password: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);
const PolicyParams = Type.Object({ policyId: Type.String() });
const EligibilityParams = Type.Object({
  policyId: Type.String(),
  requestId: Type.String(),
});
const EligibilityResultSchema = Type.Object({
  outcome: Type.Union([
    Type.Literal('CAN_PROCEED'),
    Type.Literal('CANNOT_PROCEED'),
    Type.Literal('NEEDS_REVIEW'),
  ]),
  reasonCodes: Type.Array(Type.String()),
  reasons: Type.Array(Type.String()),
  nextStep: Type.String(),
  sourceIds: Type.Array(Type.String()),
  citations: Type.Array(
    Type.Union([
      Type.Object({
        kind: Type.Literal('POLICY'),
        sourceId: Type.String(),
        version: Type.String(),
        sectionId: Type.String(),
        excerpt: Type.String(),
      }),
      Type.Object({
        kind: Type.Literal('RULE'),
        sourceId: Type.String(),
        ruleId: Type.String(),
        version: Type.Integer(),
        sectionId: Type.String(),
      }),
    ]),
  ),
});
const QuoteResultSchema = Type.Union([
  Type.Object({
    status: Type.Literal('UNCHANGED'),
    premiumImpact: Type.Literal('UNCHANGED'),
    benefitImpact: Type.Literal('UNCHANGED'),
  }),
  Type.Object({ status: Type.Literal('CALCULATED'), quote: QuoteSchema }),
]);
const ProposalSchema = Type.Object({
  id: Type.String(),
  requestId: Type.String(),
  requesterId: Type.String(),
  policyId: Type.String(),
  status: Type.Union([
    Type.Literal('DRAFT'),
    Type.Literal('PENDING_APPROVAL'),
    Type.Literal('APPROVED'),
    Type.Literal('REJECTED'),
    Type.Literal('REPLACEMENT_PREVIEW'),
    Type.Literal('REPLACED'),
  ]),
  replacesProposalId: Type.Optional(Type.String()),
  replacementProposalId: Type.Optional(Type.String()),
  replacedAt: Type.Optional(Type.String()),
  decidedAt: Type.Optional(Type.String()),
  binding: Type.Literal(false),
  createdAt: Type.String(),
  requestedChange: RequestRecordSchema,
  current: Type.Object({
    label: Type.String(),
    status: Type.Union([Type.Literal('ACTIVE'), Type.Literal('EXPIRED')]),
    effectiveDate: Type.String(),
    expiryDate: Type.String(),
    paymentFrequency: Type.Union([
      Type.Literal('MONTHLY'),
      Type.Literal('ANNUAL'),
    ]),
    beneficiaries: Type.Array(
      Type.Object({ name: Type.String(), allocationPercent: Type.Number() }),
    ),
    coverages: Type.Array(
      Type.Object({
        id: Type.String(),
        name: Type.String(),
        amount: Type.Number(),
        currency: Type.String(),
      }),
    ),
  }),
  comparison: Type.Optional(ComparisonSchema),
  citations: EligibilityResultSchema.properties.citations,
  impact: QuoteResultSchema,
});
const LegacyProposalSchema = Type.Object({
  id: Type.String(),
  requestId: Type.String(),
  requesterId: Type.String(),
  policyId: Type.String(),
  status: Type.Literal('APPROVED'),
  detailStatus: Type.Literal('INCOMPLETE'),
  decidedAt: Type.Optional(Type.String()),
  requestedChange: Type.Optional(RequestRecordSchema),
  binding: Type.Literal(false),
});
const ProposalDetailSchema = Type.Union([ProposalSchema, LegacyProposalSchema]);
const ProposalParams = Type.Object({
  policyId: Type.String(),
  proposalId: Type.String(),
});
const HistoryEntrySchema = Type.Object({
  proposalId: Type.String(),
  policyId: Type.String(),
  policyLabel: Type.String(),
  requestId: Type.String(),
  requestedChange: Type.Optional(RequestRecordSchema),
  status: Type.Literal('APPROVED'),
  decidedAt: Type.String(),
});
const DecisionBody = Type.Object(
  {
    decision: Type.Union([Type.Literal('APPROVED'), Type.Literal('REJECTED')]),
  },
  { additionalProperties: false },
);
const EvidenceQuery = Type.Object({
  query: Type.String({ minLength: 1, maxLength: 200 }),
});
const RuleChange = Type.Union([
  Type.Literal('BENEFICIARY'),
  Type.Literal('ADDRESS'),
  Type.Literal('PAYMENT_FREQUENCY'),
  Type.Literal('ACCIDENTAL_DEATH_RIDER'),
]);
const RulesQuery = Type.Object(
  {
    changeType: RuleChange,
    requestedEffectiveDate: Type.String({ format: 'date' }),
  },
  { additionalProperties: false },
);
const RuleCitationBase = {
  sourceId: Type.String(),
  ruleId: Type.String(),
  version: Type.Integer(),
  productId: Type.String(),
  changeType: RuleChange,
  effectiveFrom: Type.String(),
  effectiveTo: Type.String(),
  sectionId: Type.String(),
  text: Type.String(),
};
const RuleValue = Type.Union([
  Type.Object({
    kind: Type.Literal('CHECK'),
    field: Type.Literal('beneficiaries'),
    requirement: Type.String(),
  }),
  Type.Object({
    kind: Type.Literal('CHECK'),
    field: Type.Literal('address'),
    requirement: Type.String(),
  }),
  Type.Object({
    kind: Type.Literal('CHECK'),
    field: Type.Literal('paymentFrequency'),
    allowedValues: Type.Array(
      Type.Union([Type.Literal('MONTHLY'), Type.Literal('ANNUAL')]),
    ),
  }),
  Type.Object({ kind: Type.Literal('REFERRAL'), reason: Type.String() }),
]);
const GuidanceValue = Type.Union([
  Type.Object({ kind: Type.Literal('NONE') }),
  Type.Object({
    kind: Type.Literal('DOCUMENT'),
    documentType: Type.String(),
    handling: Type.Union([
      Type.Literal('mock receipt only'),
      Type.Literal('real-world follow-up only'),
    ]),
  }),
]);
const RuleCitation = Type.Union([
  Type.Object({
    ...RuleCitationBase,
    role: Type.Literal('RULE'),
    value: RuleValue,
  }),
  Type.Object({
    ...RuleCitationBase,
    role: Type.Literal('GUIDANCE'),
    value: GuidanceValue,
  }),
]);
const RulesResult = Type.Object({
  status: Type.Union([
    Type.Literal('AVAILABLE'),
    Type.Literal('MISSING'),
    Type.Literal('CONFLICTING'),
  ]),
  requiresHumanReferral: Type.Boolean(),
  sourceIds: Type.Array(Type.String()),
  citations: Type.Array(RuleCitation),
});
const RuleUnavailable = Type.Object({
  status: Type.Literal('UNAVAILABLE'),
  requiresHumanReferral: Type.Literal(true),
  sourceIds: Type.Array(Type.String(), { maxItems: 0 }),
  citations: Type.Array(RuleCitation, { maxItems: 0 }),
});
const EvidenceCitation = Type.Object({
  sourceId: Type.String(),
  title: Type.String(),
  version: Type.String(),
  sectionId: Type.String(),
  excerpt: Type.String(),
});
const EvidenceResult = Type.Union([
  Type.Object({
    status: Type.Literal('available'),
    match: Type.Literal('Matches policy facts'),
    citations: Type.Array(EvidenceCitation),
  }),
  Type.Object({
    status: Type.Literal('unresolved'),
    reason: Type.Union([
      Type.Literal('UNKNOWN_QUERY'),
      Type.Literal('MISSING_DOCUMENT'),
      Type.Literal('MISSING_SECTION'),
      Type.Literal('STALE_DOCUMENT'),
      Type.Literal('STALE_ENCODER'),
      Type.Literal('CONFLICTING_EVIDENCE'),
    ]),
    citations: Type.Array(EvidenceCitation, { maxItems: 0 }),
  }),
]);
type Credentials = Static<typeof SignInBody>;
type Params = Static<typeof PolicyParams>;
type EvidenceQueryInput = Static<typeof EvidenceQuery>;
type RulesQueryInput = Static<typeof RulesQuery>;
export interface AuditRecord {
  actorId: string;
  action: string;
  at: number;
}
export interface AppOptions {
  now?: () => number;
  schemaOnly?: boolean;
  evidenceStore?: Pick<
    ReturnType<typeof database>,
    'evidenceDocument' | 'rankedEvidence'
  >;
  ruleStore?: RuleStore;
  calculatorClient?: CalculatorClient;
}
export async function buildApp(options: AppOptions = {}) {
  if (!options.schemaOnly && !process.env.DATABASE_URL)
    throw new Error('DATABASE_URL is required');
  const app = Fastify({ logger: process.env.NODE_ENV !== 'test' });
  const now = options.now ?? Date.now;
  const db = database(
    options.schemaOnly ? 'postgresql://localhost/schema-only' : undefined,
  );
  const evidenceStore = options.evidenceStore ?? db;
  const ruleStore = options.ruleStore ?? db;
  const calculateQuote = options.calculatorClient ?? defaultCalculatorClient;
  try {
    if (!options.schemaOnly) await db.ready();
  } catch (error) {
    await db.close();
    throw new Error('Database connection failed', { cause: error });
  }
  app.addHook('onClose', async () => {
    await db.close();
  });
  await app.register(cookie);
  await app.register(cors, {
    origin: process.env.WEB_ORIGIN ?? 'http://localhost:3001',
    credentials: true,
  });
  await app.register(swagger, {
    openapi: {
      info: { title: 'Policy Endorsement Assistant API', version: '0.1.0' },
    },
  });
  const unauthorized = { error: 'UNAUTHORIZED' };
  const actorFor = (request: { cookies: Record<string, string | undefined> }) =>
    db.session(request.cookies[COOKIE_NAME], now());
  const record = async (
    actorId: string,
    action: string,
    metadata: Record<string, unknown> = {},
  ) => {
    await db.audit(actorId, action, now(), metadata);
  };
  const assess = async (policy: Policy, saved: RequestRecord) => {
    const [policyResult, ruleResult] = await Promise.allSettled([
      retrievePolicyEvidence(evidenceStore, policy, saved.changeType),
      retrieveRules(
        ruleStore,
        policy.id,
        saved.changeType,
        saved.requestedEffectiveDate,
      ),
    ]);
    if (policyResult.status === 'rejected')
      app.log.error(
        { err: policyResult.reason },
        'Policy evidence retrieval failed',
      );
    if (ruleResult.status === 'rejected')
      app.log.error({ err: ruleResult.reason }, 'Rule retrieval failed');
    const policyEvidence =
      policyResult.status === 'fulfilled'
        ? policyResult.value
        : { status: 'UNAVAILABLE' as const, citations: [] };
    const rules =
      ruleResult.status === 'fulfilled'
        ? ruleResult.value
        : { status: 'UNAVAILABLE' as const, sourceIds: [], citations: [] };
    return {
      decision: decideEligibility(policy, saved, rules, policyEvidence),
      policyEvidence,
      sourceVersions: 'sourceVersions' in rules ? rules.sourceVersions : [],
    };
  };
  const ratingInput = async (
    policy: Policy,
    checked: RequestRecord,
    comparison: Comparison,
    client?: PoolClient,
  ): Promise<QuoteInputContract> => {
    if (
      checked.changeType === 'ADDRESS' ||
      checked.changeType === 'BENEFICIARY'
    )
      throw new Error('CALCULATION_NOT_REQUIRED');
    const document =
      evidenceStore === db
        ? await db.evidenceDocument(policy.id, client)
        : await evidenceStore.evidenceDocument(policy.id);
    const terms = policyTerms(policy, document);
    const life = terms.coverages.find((item) => item.id === 'coverage.life');
    const rider = terms.coverages.find(
      (item) => item.id === 'coverage.accidental-death',
    );
    if (
      !document ||
      terms.product.status !== 'confirmed' ||
      !terms.coverages.every((item) => item.status === 'confirmed') ||
      !life ||
      life.status !== 'confirmed' ||
      !life.value ||
      (rider && (rider.status !== 'confirmed' || !rider.value)) ||
      life.value.currency !== 'THB' ||
      (rider?.status === 'confirmed' && rider.value?.currency !== 'THB')
    )
      throw new Error('POLICY_RATING_MISMATCH');
    const input: QuoteInputContract = {
      contractVersion: 'v1',
      ratingVersion: 'synthetic-rating-v1',
      requestId: checked.id,
      policyId: policy.id,
      productId: document.product_id,
      requestedEffectiveDate: checked.requestedEffectiveDate,
      change:
        checked.changeType === 'PAYMENT_FREQUENCY'
          ? {
              type: 'PAYMENT_FREQUENCY',
              paymentFrequency: checked.paymentFrequency,
            }
          : {
              type: 'ACCIDENTAL_DEATH_RIDER',
              riderAction: checked.riderAction,
            },
      current: {
        paymentFrequency: policy.paymentFrequency,
        lifeBenefitBaht: life.value.amount,
        riderBenefitBaht:
          rider?.status === 'confirmed' && rider.value ? rider.value.amount : 0,
      },
    };
    if (comparison.source.kind === 'APPROVED_PROPOSAL') {
      const value = comparison.value;
      input.comparison = {
        ...input.current,
        ...(value.changeType === 'PAYMENT_FREQUENCY'
          ? { paymentFrequency: value.paymentFrequency }
          : {}),
        ...(value.changeType === 'ACCIDENTAL_DEATH_RIDER'
          ? { riderBenefitBaht: value.riderBenefitBaht }
          : {}),
      };
    }
    return input;
  };
  const calculateImpact = async (
    input: QuoteInputContract,
  ): Promise<QuoteContract> => {
    const quote = await calculateQuote(input);
    if (!validQuote(input, quote))
      throw new Error('INVALID_CALCULATOR_RESPONSE');
    return quote;
  };
  const activeForRequest = (policy: Policy, at = now()) =>
    policy.status === 'ACTIVE' &&
    policy.expiryDate >= new Date(at).toISOString().slice(0, 10);
  const pendingFor = async (
    policy: Policy,
    changeType: RequestInput['changeType'],
    client?: PoolClient,
  ) =>
    (
      await db.linkedProposals(
        policy.customerId,
        policy.id,
        'PENDING_APPROVAL',
        client,
      )
    ).filter((row) => row.request_change_type === changeType);
  const checkPending = async (
    policy: Policy,
    changeType: RequestInput['changeType'],
    target?: string,
    client?: PoolClient,
  ) => {
    const pending = await pendingFor(policy, changeType, client);
    if (pending.length > 1)
      throw new WorkflowConflict('MULTIPLE_PENDING', {
        proposalIds: pending.map(({ id }) => id),
      });
    if (target && pending[0]?.id !== target)
      throw new WorkflowConflict('REPLACEMENT_CONFLICT');
    if (!target && pending[0])
      throw new WorkflowConflict('PENDING_PROPOSAL', {
        proposalId: pending[0].id,
      });
    if (target) {
      const prefill = linkedRequest(pending[0]);
      if (!prefill) throw new WorkflowConflict('COMPARISON_UNAVAILABLE');
      return prefill;
    }
  };
  const comparisonFor = async (
    policy: Policy,
    changeType: RequestInput['changeType'],
    client?: PoolClient,
  ) =>
    resolveComparison(
      policy,
      changeType,
      await db.linkedProposals(
        policy.customerId,
        policy.id,
        'APPROVED',
        client,
      ),
    );
  const approveSnapshot = async (
    policy: Policy,
    raw: unknown,
    client: PoolClient,
  ) => {
    if (!Value.Check(ProposalSchema, raw))
      throw new WorkflowConflict('STALE_COMPARISON');
    if (!activeForRequest(policy)) throw new WorkflowConflict('POLICY_EXPIRED');
    const request = raw.requestedChange as RequestRecord;
    const stale = new WorkflowConflict('STALE_COMPARISON', {
      proposalId: raw.id,
    });
    if (validateEligibilityRequest(policy, request)) throw stale;
    const comparison = await comparisonFor(policy, request.changeType, client);
    if (!comparison) throw stale;
    if (raw.comparison) {
      if (!isDeepStrictEqual(raw.comparison, comparison)) throw stale;
    } else {
      const value = comparison.value;
      if (
        comparison.source.kind !== 'ORIGINAL_POLICY' ||
        (value.changeType === 'BENEFICIARY' &&
          !isDeepStrictEqual(value.beneficiaries, raw.current.beneficiaries)) ||
        (value.changeType === 'PAYMENT_FREQUENCY' &&
          value.paymentFrequency !== raw.current.paymentFrequency)
      )
        throw stale;
    }
    if (
      request.changeType === 'ADDRESS' ||
      request.changeType === 'BENEFICIARY'
    )
      return;
    if (raw.impact.status !== 'CALCULATED') throw stale;
    let input: QuoteInputContract;
    try {
      input = await ratingInput(policy, request, comparison, client);
    } catch {
      throw stale;
    }
    if (!validQuote(input, raw.impact.quote)) throw stale;
    if (
      'quoteInput' in raw &&
      (!Value.Check(QuoteInputSchema, raw.quoteInput) ||
        !isDeepStrictEqual(raw.quoteInput, input))
    )
      throw stale;
    if (raw.comparison && !('quoteInput' in raw)) throw stale;
  };
  const checkPreview = async (
    actorId: string,
    policyId: string,
    raw: unknown,
    client: PoolClient,
  ) => {
    const policy = await db.policy(actorId, policyId, client);
    if (!policy || !Value.Check(ProposalSchema, raw))
      throw new WorkflowConflict('REPLACEMENT_CONFLICT');
    if (!activeForRequest(policy)) throw new WorkflowConflict('POLICY_EXPIRED');
    await checkPending(
      policy,
      raw.requestedChange.changeType,
      raw.replacesProposalId,
      client,
    );
    await approveSnapshot(policy, raw, client);
  };
  const cookieOptions = {
    path: '/api',
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
  };

  app.post<{ Body: Credentials }>(
    '/api/auth/sign-in',
    {
      schema: {
        body: SignInBody,
        response: {
          200: Type.Object({ actor: ActorSchema, expiresAt: Type.Number() }),
          401: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const customer = await db.authenticate(
        request.body.accountId,
        request.body.password,
      );
      if (!customer) return reply.code(401).send(unauthorized);
      const { token, expiresAt } = await db.createSession(customer, now());
      reply.setCookie(COOKIE_NAME, token, {
        ...cookieOptions,
        maxAge: SESSION_LIFETIME_MS / 1000,
      });
      return {
        actor: {
          id: customer.id,
          accountId: customer.accountId,
          name: customer.name,
        },
        expiresAt,
      };
    },
  );
  app.get(
    '/api/auth/session',
    {
      schema: {
        response: {
          200: Type.Object({ actor: ActorSchema, expiresAt: Type.Number() }),
          401: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const session = await actorFor(request);
      if (!session) return reply.code(401).send(unauthorized);
      const actor = session.actor;
      await record(actor.id, 'session-read');
      return {
        actor: { id: actor.id, accountId: actor.accountId, name: actor.name },
        expiresAt: session.expiresAt,
      };
    },
  );
  app.post(
    '/api/auth/sign-out',
    { schema: { response: { 204: Type.Null(), 401: ErrorSchema } } },
    async (request, reply) => {
      const session = await actorFor(request);
      const actor = session?.actor;
      const token = request.cookies[COOKIE_NAME];
      if (!actor || !token) return reply.code(401).send(unauthorized);
      await db.revoke(token, actor.id, now());
      reply.clearCookie(COOKIE_NAME, cookieOptions);
      return reply.code(204).send();
    },
  );
  app.get(
    '/api/policies',
    {
      schema: {
        response: {
          200: Type.Object({ policies: Type.Array(PolicySchema) }),
          401: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const session = await actorFor(request);
      const actor = session?.actor;
      if (!actor) return reply.code(401).send(unauthorized);
      await record(actor.id, 'policies-list');
      return {
        policies: (await db.policies(actor.id)).map(
          ({ id, label, status }) => ({ id, label, status }),
        ),
      };
    },
  );
  app.get(
    '/api/history',
    {
      schema: {
        response: {
          200: Type.Object({ history: Type.Array(HistoryEntrySchema) }),
          401: ErrorSchema,
          503: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      try {
        const actor = (await actorFor(request))?.actor;
        if (!actor) return reply.code(401).send(unauthorized);
        return { history: await db.approvedHistory(actor.id) };
      } catch (error) {
        app.log.error({ err: error }, 'History storage failed');
        return reply.code(503).send({ error: 'HISTORY_UNAVAILABLE' });
      }
    },
  );
  app.get<{ Params: Params }>(
    '/api/policies/:policyId',
    {
      schema: {
        params: PolicyParams,
        response: {
          200: Type.Object({ policy: PolicyDetailSchema }),
          401: ErrorSchema,
          404: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const session = await actorFor(request);
      const actor = session?.actor;
      if (!actor) return reply.code(401).send(unauthorized);
      const policy = await db.policy(actor.id, request.params.policyId);
      if (!ownsPolicy(actor, policy))
        return reply.code(404).send({ error: 'NOT_FOUND' });
      await record(actor.id, 'policy-read', { policyId: policy.id });
      const document = await evidenceStore.evidenceDocument(policy.id);
      return {
        policy: {
          id: policy.id,
          label: policy.label,
          status: policy.status,
          effectiveDate: policy.effectiveDate,
          expiryDate: policy.expiryDate,
          paymentFrequency: policy.paymentFrequency,
          beneficiaries: policy.beneficiaries,
          terms: policyTerms(policy, document),
        },
      };
    },
  );
  app.get<{ Params: Params; Querystring: EvidenceQueryInput }>(
    '/api/policies/:policyId/evidence',
    {
      schema: {
        params: PolicyParams,
        querystring: EvidenceQuery,
        response: {
          200: EvidenceResult,
          400: ErrorSchema,
          401: ErrorSchema,
          404: ErrorSchema,
          503: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = (await actorFor(request))?.actor;
      if (!actor) return reply.code(401).send(unauthorized);
      const policy = await db.policy(actor.id, request.params.policyId);
      if (!ownsPolicy(actor, policy))
        return reply.code(404).send({ error: 'NOT_FOUND' });
      const unresolved = (reason: UnresolvedReason) => ({
        status: 'unresolved' as const,
        reason,
        citations: [],
      });
      const embedding = encodeQuery(request.query.query);
      if (!embedding) return unresolved('UNKNOWN_QUERY');
      try {
        const document = await evidenceStore.evidenceDocument(policy.id);
        if (!document) return unresolved('MISSING_DOCUMENT');
        if (
          document.encoder_version !== ENCODER_VERSION ||
          document.sections.some(
            (section) => section.encoderVersion !== ENCODER_VERSION,
          )
        )
          return unresolved('STALE_ENCODER');
        if (!matchesPolicyFactsSnapshot(policy, document.facts_snapshot))
          return unresolved('STALE_DOCUMENT');
        const reason = reconcileEvidence(policy, document.sections);
        if (reason) return unresolved(reason);
        const ranked = await evidenceStore.rankedEvidence(
          policy.id,
          document.id,
          embedding,
          1,
        );
        if (ranked.length === 0) return unresolved('STALE_DOCUMENT');
        return {
          status: 'available',
          match: 'Matches policy facts',
          citations: ranked.map((section) => ({
            sourceId: section.document_id,
            title: section.title,
            version: section.version,
            sectionId: section.section_id,
            excerpt: section.excerpt,
          })),
        };
      } catch (error) {
        app.log.error({ err: error }, 'Evidence storage failed');
        return reply.code(503).send({ error: 'EVIDENCE_UNAVAILABLE' });
      }
    },
  );
  app.get<{ Params: Params; Querystring: RulesQueryInput }>(
    '/api/policies/:policyId/rules',
    {
      schema: {
        params: PolicyParams,
        querystring: RulesQuery,
        response: {
          200: RulesResult,
          400: ErrorSchema,
          401: ErrorSchema,
          404: ErrorSchema,
          503: RuleUnavailable,
        },
      },
    },
    async (request, reply) => {
      const actor = (await actorFor(request))?.actor;
      if (!actor) return reply.code(401).send(unauthorized);
      const policy = await db.policy(actor.id, request.params.policyId);
      if (!ownsPolicy(actor, policy))
        return reply.code(404).send({ error: 'NOT_FOUND' });
      if (!validDate(request.query.requestedEffectiveDate))
        return reply.code(400).send({ error: 'BAD_REQUEST' });
      try {
        return await retrieveRules(
          ruleStore,
          policy.id,
          request.query.changeType,
          request.query.requestedEffectiveDate,
        );
      } catch (error) {
        app.log.error({ err: error }, 'Rule retrieval failed');
        return reply.code(503).send({
          status: 'UNAVAILABLE',
          requiresHumanReferral: true,
          sourceIds: [],
          citations: [],
        });
      }
    },
  );
  app.get<{ Params: Params; Querystring: Static<typeof RequestContextQuery> }>(
    '/api/policies/:policyId/requests/context',
    {
      schema: {
        params: PolicyParams,
        querystring: RequestContextQuery,
        response: {
          200: RequestContextSchema,
          401: ErrorSchema,
          404: ErrorSchema,
          409: WorkflowErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = (await actorFor(request))?.actor;
      if (!actor) return reply.code(401).send(unauthorized);
      const policy = await db.policy(actor.id, request.params.policyId);
      if (!ownsPolicy(actor, policy))
        return reply.code(404).send({ error: 'NOT_FOUND' });
      if (!activeForRequest(policy))
        return reply.code(409).send({ error: 'POLICY_EXPIRED' });
      const { changeType, replacementFor } = request.query;
      try {
        const prefill = await checkPending(policy, changeType, replacementFor);
        const comparison = await comparisonFor(policy, changeType);
        if (!comparison) return { status: 'COMPARISON_UNAVAILABLE' };
        return { status: 'AVAILABLE', comparison, prefill };
      } catch (error) {
        if (!(error instanceof WorkflowConflict)) throw error;
        if (error.error === 'PENDING_PROPOSAL')
          return {
            status: 'PENDING_PROPOSAL',
            proposalId: error.links.proposalId,
          };
        if (error.error === 'MULTIPLE_PENDING')
          return {
            status: 'MULTIPLE_PENDING',
            proposalIds: error.links.proposalIds,
          };
        if (error.error === 'COMPARISON_UNAVAILABLE')
          return { status: 'COMPARISON_UNAVAILABLE' };
        return reply.code(409).send(error.response());
      }
    },
  );
  app.post<{
    Params: Params;
    Body: RequestInput;
    Querystring: Static<typeof ReplacementQuery>;
  }>(
    '/api/policies/:policyId/requests',
    {
      schema: {
        params: PolicyParams,
        body: RequestBody,
        querystring: ReplacementQuery,
        response: {
          200: Type.Object({
            request: RequestRecordSchema,
            comparison: ComparisonSchema,
          }),
          400: ErrorSchema,
          401: ErrorSchema,
          404: ErrorSchema,
          409: WorkflowErrorSchema,
        },
      },
      preValidation: async (request, reply) => {
        const session = await actorFor(request);
        const actor = session?.actor;
        if (!actor) {
          reply.code(401).send(unauthorized);
          return;
        }
        const policy = await db.policy(actor.id, request.params.policyId);
        if (!ownsPolicy(actor, policy)) {
          reply.code(404).send({ error: 'NOT_FOUND' });
          return;
        }
        if (!activeForRequest(policy)) {
          reply.code(409).send({ error: 'POLICY_EXPIRED' });
          return;
        }
        const body = request.body;
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          reply.code(400).send({ error: 'INVALID_REQUEST' });
          return;
        }
        const allowed: Record<string, string[]> = {
          BENEFICIARY: [
            'changeType',
            'requestedEffectiveDate',
            'beneficiaries',
          ],
          ADDRESS: [
            'changeType',
            'requestedEffectiveDate',
            'correspondenceAddress',
          ],
          PAYMENT_FREQUENCY: [
            'changeType',
            'requestedEffectiveDate',
            'paymentFrequency',
          ],
          ACCIDENTAL_DEATH_RIDER: [
            'changeType',
            'requestedEffectiveDate',
            'riderAction',
          ],
        };
        const selected =
          typeof body.changeType === 'string' &&
          Object.hasOwn(allowed, body.changeType)
            ? allowed[body.changeType]
            : undefined;
        if (
          !selected ||
          Object.keys(body).some((key) => !selected.includes(key))
        ) {
          reply.code(400).send({ error: 'INVALID_REQUEST_FIELDS' });
          return;
        }
        return;
      },
    },
    async (request, reply) => {
      const body = request.body;
      if (body.changeType === 'ADDRESS' && !body.correspondenceAddress.trim())
        return reply
          .code(400)
          .send({ error: 'INVALID_CORRESPONDENCE_ADDRESS' });
      if (
        body.changeType === 'BENEFICIARY' &&
        body.beneficiaries.some((item) => !item.name.trim())
      )
        return reply.code(400).send({ error: 'INVALID_BENEFICIARIES' });
      if (!validDate(body.requestedEffectiveDate))
        return reply
          .code(400)
          .send({ error: 'INVALID_REQUESTED_EFFECTIVE_DATE' });
      if (!validAllocation(body))
        return reply.code(400).send({ error: 'INVALID_ALLOCATION' });
      const session = await actorFor(request);
      const actor = session?.actor;
      if (!actor) return reply.code(401).send(unauthorized);
      const policyId = request.params.policyId;
      const { replacementFor } = request.query;
      try {
        const result = await db.policyTransaction(
          actor.id,
          policyId,
          async (client) => {
            const policy = await db.policy(actor.id, policyId, client);
            if (!ownsPolicy(actor, policy)) return;
            const at = now();
            if (!activeForRequest(policy, at))
              throw new WorkflowConflict('POLICY_EXPIRED');
            await checkPending(policy, body.changeType, replacementFor, client);
            const comparison = await comparisonFor(
              policy,
              body.changeType,
              client,
            );
            if (!comparison)
              throw new WorkflowConflict('COMPARISON_UNAVAILABLE');
            if (
              comparison.source.kind === 'APPROVED_PROPOSAL' &&
              matchesApprovedValue(comparison, body)
            )
              throw new WorkflowConflict('ALREADY_APPROVED', {
                proposalId: comparison.source.proposalId,
              });
            const saved: RequestRecord = {
              ...body,
              id: randomUUID(),
              requesterId: actor.id,
              policyId,
              createdAt: new Date(at).toISOString(),
            };
            await db.saveRequest(saved, at, replacementFor, client);
            return { request: saved, comparison };
          },
        );
        return result ?? reply.code(404).send({ error: 'NOT_FOUND' });
      } catch (error) {
        if (error instanceof WorkflowConflict)
          return reply.code(409).send(error.response());
        throw error;
      }
    },
  );
  app.post<{ Params: Static<typeof EligibilityParams> }>(
    '/api/policies/:policyId/requests/:requestId/eligibility',
    {
      schema: {
        params: EligibilityParams,
        response: {
          200: EligibilityResultSchema,
          401: ErrorSchema,
          404: ErrorSchema,
          409: ErrorSchema,
          503: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = (await actorFor(request))?.actor;
      if (!actor) return reply.code(401).send(unauthorized);
      try {
        const policy = await db.policy(actor.id, request.params.policyId);
        if (!ownsPolicy(actor, policy))
          return reply.code(404).send({ error: 'NOT_FOUND' });
        const saved = await db.requestFor(
          actor.id,
          policy.id,
          request.params.requestId,
        );
        if (!saved) return reply.code(404).send({ error: 'NOT_FOUND' });
        const checked = Value.Check(RequestRecordSchema, saved)
          ? (saved as RequestRecord)
          : undefined;
        const rejected = validateEligibilityRequest(policy, saved);
        if (rejected || !checked)
          return reply.code(409).send({
            error: rejected?.reasonCodes.includes('POLICY_EXPIRED')
              ? 'POLICY_EXPIRED'
              : 'INVALID_REQUEST',
          });
        const { decision, policyEvidence, sourceVersions } = await assess(
          policy,
          checked,
        );
        const ruleVersions = sourceVersions.map(({ ruleId, version }) => ({
          ruleId,
          version,
        }));
        await db.audit(actor.id, 'eligibility-check', now(), {
          policyId: policy.id,
          requestId: request.params.requestId,
          outcome: decision.outcome,
          reasonCodes: decision.reasonCodes,
          citations: decision.citations,
          policySources: policyEvidence.source ? [policyEvidence.source] : [],
          ruleSources: sourceVersions,
          ruleVersions,
        });
        return decision;
      } catch (error) {
        app.log.error({ err: error }, 'Eligibility storage failed');
        return reply.code(503).send({ error: 'ELIGIBILITY_UNAVAILABLE' });
      }
    },
  );
  app.post<{ Params: Static<typeof EligibilityParams> }>(
    '/api/policies/:policyId/requests/:requestId/proposal',
    {
      schema: {
        params: EligibilityParams,
        response: {
          200: ProposalSchema,
          401: ErrorSchema,
          404: ErrorSchema,
          409: WorkflowErrorSchema,
          503: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = (await actorFor(request))?.actor;
      if (!actor) return reply.code(401).send(unauthorized);
      try {
        const policy = await db.policy(actor.id, request.params.policyId);
        if (!ownsPolicy(actor, policy))
          return reply.code(404).send({ error: 'NOT_FOUND' });
        const saved = await db.requestFor(
          actor.id,
          policy.id,
          request.params.requestId,
        );
        if (!saved) return reply.code(404).send({ error: 'NOT_FOUND' });
        if (!Value.Check(RequestRecordSchema, saved)) {
          await db.audit(actor.id, 'proposal-blocked', now(), {
            policyId: policy.id,
            requestId: request.params.requestId,
            outcome: 'INVALID_REQUEST',
          });
          return reply.code(409).send({ error: 'INVALID_REQUEST' });
        }
        const checked = saved as RequestRecord;
        if (!activeForRequest(policy))
          return reply.code(409).send({ error: 'POLICY_EXPIRED' });
        if (validateEligibilityRequest(policy, checked)) {
          await db.audit(actor.id, 'proposal-blocked', now(), {
            policyId: policy.id,
            requestId: checked.id,
            outcome: 'INVALID_REQUEST',
          });
          return reply.code(409).send({ error: 'INVALID_REQUEST' });
        }
        const { decision } = await assess(policy, checked);
        if (decision.outcome !== 'CAN_PROCEED') {
          await db.audit(actor.id, 'proposal-blocked', now(), {
            policyId: policy.id,
            requestId: checked.id,
            outcome: decision.outcome,
            reasonCodes: decision.reasonCodes,
            citations: decision.citations,
          });
          return reply.code(409).send({ error: 'NOT_ELIGIBLE' });
        }
        const existing = await db.proposalForRequest(
          actor.id,
          policy.id,
          checked.id,
        );
        if (existing) return existing;
        const replacementFor = await db.requestReplacement(
          actor.id,
          policy.id,
          checked.id,
        );
        await checkPending(policy, checked.changeType, replacementFor);
        const comparison = await comparisonFor(policy, checked.changeType);
        if (!comparison)
          return reply.code(409).send({ error: 'COMPARISON_UNAVAILABLE' });
        if (
          comparison.source.kind === 'APPROVED_PROPOSAL' &&
          matchesApprovedValue(comparison, checked)
        )
          return reply.code(409).send({
            error: 'ALREADY_APPROVED',
            proposalId: comparison.source.proposalId,
          });
        let impact: Static<typeof QuoteResultSchema>;
        let quoteInput: QuoteInputContract | undefined;
        if (
          checked.changeType === 'ADDRESS' ||
          checked.changeType === 'BENEFICIARY'
        ) {
          impact = {
            status: 'UNCHANGED',
            premiumImpact: 'UNCHANGED',
            benefitImpact: 'UNCHANGED',
          };
        } else {
          try {
            quoteInput = await ratingInput(policy, checked, comparison);
            impact = {
              status: 'CALCULATED',
              quote: await calculateImpact(quoteInput),
            };
          } catch (error) {
            app.log.error({ err: error }, 'Proposal calculation failed');
            await db.audit(actor.id, 'proposal-calculation-failed', now(), {
              policyId: policy.id,
              requestId: checked.id,
              outcome: decision.outcome,
              reasonCodes: decision.reasonCodes,
              citations: decision.citations,
              calculationStatus: 'FAILED',
              reason: 'CALCULATION_UNAVAILABLE',
            });
            return reply.code(503).send({ error: 'CALCULATION_UNAVAILABLE' });
          }
        }
        if (impact.status === 'CALCULATED')
          await db.audit(actor.id, 'proposal-calculated', now(), {
            policyId: policy.id,
            requestId: checked.id,
            calculationStatus: 'CALCULATED',
            ratingVersion: impact.quote.ratingVersion,
          });
        const proposal = {
          id: randomUUID(),
          requestId: checked.id,
          requesterId: actor.id,
          policyId: policy.id,
          status: replacementFor
            ? ('REPLACEMENT_PREVIEW' as const)
            : ('DRAFT' as const),
          replacesProposalId: replacementFor,
          binding: false as const,
          createdAt: new Date(now()).toISOString(),
          requestedChange: checked,
          comparison,
          quoteInput,
          current: {
            label: policy.label,
            status: policy.status,
            effectiveDate: policy.effectiveDate,
            expiryDate: policy.expiryDate,
            paymentFrequency: policy.paymentFrequency,
            beneficiaries: policy.beneficiaries,
            coverages: policy.coverageTerms ?? [],
          },
          citations: decision.citations,
          impact,
        };
        return await db.saveProposal(proposal, now(), (raw, client) =>
          checkPreview(actor.id, policy.id, raw, client),
        );
      } catch (error) {
        if (error instanceof WorkflowConflict)
          return reply.code(409).send(error.response());
        app.log.error({ err: error }, 'Proposal preparation failed');
        return reply.code(503).send({ error: 'PROPOSAL_UNAVAILABLE' });
      }
    },
  );
  app.get<{ Params: Static<typeof ProposalParams> }>(
    '/api/policies/:policyId/proposals/:proposalId',
    {
      schema: {
        params: ProposalParams,
        response: {
          200: ProposalDetailSchema,
          401: ErrorSchema,
          404: ErrorSchema,
          409: WorkflowErrorSchema,
          503: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = (await actorFor(request))?.actor;
      if (!actor) return reply.code(401).send(unauthorized);
      try {
        const policy = await db.policy(actor.id, request.params.policyId);
        if (!ownsPolicy(actor, policy))
          return reply.code(404).send({ error: 'NOT_FOUND' });
        const proposal = await db.presentProposal(
          actor.id,
          policy.id,
          request.params.proposalId,
          now,
          (raw, client) => checkPreview(actor.id, policy.id, raw, client),
        );
        if (Value.Check(ProposalSchema, proposal)) return proposal;
        if (proposal) {
          const legacy = (
            await db.linkedProposals(actor.id, policy.id, 'APPROVED')
          ).find((row) => row.id === request.params.proposalId);
          if (legacy)
            return {
              id: legacy.id,
              requestId: legacy.request_id,
              requesterId: legacy.requester_id,
              policyId: legacy.policy_id,
              status: 'APPROVED',
              detailStatus: 'INCOMPLETE',
              binding: false,
              decidedAt: legacy.decision_time
                ? new Date(
                    Number(BigInt(legacy.decision_time) / 1000n),
                  ).toISOString()
                : undefined,
              requestedChange: linkedRequest(legacy),
            };
        }
        return reply.code(404).send({ error: 'NOT_FOUND' });
      } catch (error) {
        if (error instanceof WorkflowConflict)
          return reply.code(409).send(error.response());
        app.log.error({ err: error }, 'Proposal presentation failed');
        return reply.code(503).send({ error: 'PROPOSAL_UNAVAILABLE' });
      }
    },
  );
  app.post<{ Params: Static<typeof ProposalParams> }>(
    '/api/policies/:policyId/proposals/:proposalId/replacement',
    {
      schema: {
        params: ProposalParams,
        response: {
          200: ProposalSchema,
          401: ErrorSchema,
          404: ErrorSchema,
          409: WorkflowErrorSchema,
          503: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = (await actorFor(request))?.actor;
      if (!actor) return reply.code(401).send(unauthorized);
      const { policyId, proposalId } = request.params;
      try {
        const result = await db.replaceProposal(
          actor.id,
          policyId,
          proposalId,
          now,
          (raw, client) => checkPreview(actor.id, policyId, raw, client),
        );
        return result ?? reply.code(404).send({ error: 'NOT_FOUND' });
      } catch (error) {
        if (error instanceof WorkflowConflict)
          return reply.code(409).send(error.response());
        app.log.error({ err: error }, 'Proposal replacement failed');
        return reply.code(503).send({ error: 'REPLACEMENT_UNAVAILABLE' });
      }
    },
  );
  app.post<{
    Params: Static<typeof ProposalParams>;
    Body: Static<typeof DecisionBody>;
  }>(
    '/api/policies/:policyId/proposals/:proposalId/decision',
    {
      schema: {
        params: ProposalParams,
        body: DecisionBody,
        response: {
          200: ProposalSchema,
          401: ErrorSchema,
          404: ErrorSchema,
          409: WorkflowErrorSchema,
          503: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = (await actorFor(request))?.actor;
      if (!actor) return reply.code(401).send(unauthorized);
      try {
        const policy = await db.policy(actor.id, request.params.policyId);
        if (!ownsPolicy(actor, policy))
          return reply.code(404).send({ error: 'NOT_FOUND' });
        const proposal = await db.proposalFor(
          actor.id,
          policy.id,
          request.params.proposalId,
        );
        if (
          !Value.Check(ProposalSchema, proposal) ||
          !mayDecideProposal(actor, proposal, policy)
        )
          return reply.code(404).send({ error: 'NOT_FOUND' });
        const result = await db.decideProposal(
          actor.id,
          policy.id,
          proposal.id,
          request.body.decision,
          now,
          request.body.decision === 'APPROVED'
            ? async (raw, client) => {
                const locked = await db.policy(actor.id, policy.id, client);
                if (!locked) throw new WorkflowConflict('STALE_COMPARISON');
                await approveSnapshot(locked, raw, client);
              }
            : undefined,
        );
        if (result.kind === 'not-found')
          return reply.code(404).send({ error: 'NOT_FOUND' });
        if (result.kind === 'not-presented')
          return reply.code(409).send({ error: 'PROPOSAL_NOT_PRESENTED' });
        if (result.kind === 'conflict')
          return reply.code(409).send({
            error: 'DECISION_CONFLICT',
            proposalId: result.replacementProposalId,
          });
        return result.proposal;
      } catch (error) {
        if (error instanceof WorkflowConflict)
          return reply.code(409).send(error.response());
        app.log.error({ err: error }, 'Proposal decision failed');
        return reply.code(503).send({ error: 'DECISION_UNAVAILABLE' });
      }
    },
  );
  app.post<{ Params: Static<typeof EligibilityParams> }>(
    '/api/policies/:policyId/requests/:requestId/quote',
    {
      schema: {
        params: EligibilityParams,
        response: {
          200: QuoteResultSchema,
          401: ErrorSchema,
          404: ErrorSchema,
          409: Type.Object({
            error: Type.String(),
            assessment: Type.Optional(EligibilityResultSchema),
            proposalId: Type.Optional(Type.String()),
          }),
          503: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = (await actorFor(request))?.actor;
      if (!actor) return reply.code(401).send(unauthorized);
      const policy = await db.policy(actor.id, request.params.policyId);
      if (!ownsPolicy(actor, policy))
        return reply.code(404).send({ error: 'NOT_FOUND' });
      const saved = await db.requestFor(
        actor.id,
        policy.id,
        request.params.requestId,
      );
      if (!saved) return reply.code(404).send({ error: 'NOT_FOUND' });
      if (!Value.Check(RequestRecordSchema, saved))
        return reply.code(409).send({ error: 'INVALID_REQUEST' });
      const checked = saved as RequestRecord;
      const rejected = validateEligibilityRequest(policy, checked);
      if (rejected)
        return reply
          .code(409)
          .send({ error: 'INVALID_REQUEST', assessment: rejected });
      const { decision, policyEvidence, sourceVersions } = await assess(
        policy,
        checked,
      );
      if (decision.outcome !== 'CAN_PROCEED') {
        await db.audit(actor.id, 'quote-blocked', now(), {
          policyId: policy.id,
          requestId: checked.id,
          outcome: decision.outcome,
          reasonCodes: decision.reasonCodes,
        });
        return reply
          .code(409)
          .send({ error: 'NOT_ELIGIBLE', assessment: decision });
      }
      const comparison = resolveComparison(
        policy,
        checked.changeType,
        await db.linkedProposals(actor.id, policy.id, 'APPROVED'),
      );
      if (!comparison)
        return reply.code(409).send({ error: 'COMPARISON_UNAVAILABLE' });
      if (
        comparison.source.kind === 'APPROVED_PROPOSAL' &&
        matchesApprovedValue(comparison, checked)
      )
        return reply.code(409).send({
          error: 'ALREADY_APPROVED',
          proposalId: comparison.source.proposalId,
        });
      if (
        checked.changeType === 'ADDRESS' ||
        checked.changeType === 'BENEFICIARY'
      ) {
        await db.audit(actor.id, 'quote-unchanged', now(), {
          policyId: policy.id,
          requestId: checked.id,
          outcome: decision.outcome,
          policySources: policyEvidence.source ? [policyEvidence.source] : [],
          ruleSources: sourceVersions,
        });
        return {
          status: 'UNCHANGED',
          premiumImpact: 'UNCHANGED',
          benefitImpact: 'UNCHANGED',
        };
      }
      try {
        const quote = await calculateImpact(
          await ratingInput(policy, checked, comparison),
        );
        await db.audit(actor.id, 'quote-calculated', now(), {
          policyId: policy.id,
          requestId: checked.id,
          outcome: decision.outcome,
          ratingVersion: quote.ratingVersion,
          policySources: policyEvidence.source ? [policyEvidence.source] : [],
          ruleSources: sourceVersions,
          quote,
        });
        return { status: 'CALCULATED', quote };
      } catch (error) {
        app.log.error({ err: error }, 'Calculation failed');
        await db.audit(actor.id, 'quote-failed', now(), {
          policyId: policy.id,
          requestId: checked.id,
          outcome: decision.outcome,
          reason: 'CALCULATION_UNAVAILABLE',
        });
        return reply.code(503).send({ error: 'CALCULATION_UNAVAILABLE' });
      }
    },
  );
  app.get('/openapi.json', { schema: { hide: true } }, async () =>
    app.swagger(),
  );
  await app.ready();
  return app;
}
