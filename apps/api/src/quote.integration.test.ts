import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { buildApp } from './app.js';
import { database } from './db.js';
import { loadCorpus } from './load-corpus.js';
import { loadRules } from './load-rules.js';
import type { QuoteContract } from '@pea/calculator/contract';

const url = process.env.TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
integration('FR-09 quote API', () => {
  const db = database(url ?? 'postgresql://localhost/unused');
  const quote: QuoteContract = {
    ratingVersion: 'synthetic-rating-v1',
    currency: 'THB',
    before: {
      frequency: 'MONTHLY',
      premiumPerInstallmentSatang: 121_500,
      installmentsPerYear: 12,
      annualizedScheduledTotalSatang: 1_458_000,
      lifeBenefitBaht: 1_000_000,
      riderBenefitBaht: 250_000,
    },
    after: {
      frequency: 'ANNUAL',
      premiumPerInstallmentSatang: 1_350_000,
      installmentsPerYear: 1,
      annualizedScheduledTotalSatang: 1_350_000,
      lifeBenefitBaht: 1_000_000,
      riderBenefitBaht: 250_000,
    },
    difference: {
      premiumPerInstallmentSatang: 1_228_500,
      annualizedScheduledTotalSatang: -108_000,
      lifeBenefitBaht: 0,
      riderBenefitBaht: 0,
    },
  };
  const calculator = vi.fn(async () => quote);
  let app: Awaited<ReturnType<typeof buildApp>>;
  let narin = '';
  let mali = '';
  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    await db.migrate();
    await db.seed();
    await loadCorpus(db.pool);
    await loadRules(db.pool);
    app = await buildApp({ calculatorClient: calculator });
    for (const [accountId, password, set] of [
      [
        'narin',
        'NarinDemo123!',
        (value: string) => {
          narin = value;
        },
      ],
      [
        'mali',
        'MaliDemo123!',
        (value: string) => {
          mali = value;
        },
      ],
    ] as const) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/auth/sign-in',
        payload: { accountId, password },
      });
      set(response.headers['set-cookie']?.toString().split(';')[0] ?? '');
    }
  });
  afterAll(async () => {
    await app?.close();
    await db.close();
  });

  const create = async (payload: Record<string, unknown>) => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/policies/POL-NARIN-001/requests',
      headers: { cookie: narin },
      payload,
    });
    expect(response.statusCode).toBe(200);
    return response.json().request.id as string;
  };
  const path = (id: string, policy = 'POL-NARIN-001') =>
    `/api/policies/${policy}/requests/${id}/quote`;
  const paymentChange = {
    changeType: 'PAYMENT_FREQUENCY',
    requestedEffectiveDate: '2027-01-01',
    paymentFrequency: 'ANNUAL',
  };
  const failedAudit = async (id: string) => {
    const result = await db.pool.query<{ metadata: { reason: string } }>(
      "SELECT metadata FROM audit_events WHERE action='quote-failed' AND metadata->>'requestId'=$1 ORDER BY at DESC LIMIT 1",
      [id],
    );
    expect(result.rows[0]?.metadata.reason).toBe('CALCULATION_UNAVAILABLE');
  };

  it('quotes an owner-only eligible payment change with exact calculator input', async () => {
    const id = await create({
      changeType: 'PAYMENT_FREQUENCY',
      requestedEffectiveDate: '2027-01-01',
      paymentFrequency: 'ANNUAL',
    });
    const before = await db.policy('CUS-001', 'POL-NARIN-001');
    const response = await app.inject({
      method: 'POST',
      url: path(id),
      headers: { cookie: narin },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'CALCULATED', quote });
    expect(calculator).toHaveBeenCalledWith(
      expect.objectContaining({
        policyId: 'POL-NARIN-001',
        productId: 'FAMILY_PROTECTION',
        requestId: id,
        current: {
          paymentFrequency: 'MONTHLY',
          lifeBenefitBaht: 1_000_000,
          riderBenefitBaht: 250_000,
        },
        change: { type: 'PAYMENT_FREQUENCY', paymentFrequency: 'ANNUAL' },
      }),
    );
    expect(await db.policy('CUS-001', 'POL-NARIN-001')).toEqual(before);
  });

  it('does not call calculator for unchanged, referred, foreign or signed-out requests', async () => {
    const address = await create({
      changeType: 'ADDRESS',
      requestedEffectiveDate: '2027-01-01',
      correspondenceAddress: '100 Synthetic Road',
    });
    calculator.mockClear();
    const unchanged = await app.inject({
      method: 'POST',
      url: path(address),
      headers: { cookie: narin },
    });
    expect(unchanged.statusCode).toBe(200);
    expect(unchanged.json()).toEqual({
      status: 'UNCHANGED',
      premiumImpact: 'UNCHANGED',
      benefitImpact: 'UNCHANGED',
    });
    expect(calculator).not.toHaveBeenCalled();
    const beneficiary = await create({
      changeType: 'BENEFICIARY',
      requestedEffectiveDate: '2027-01-01',
      beneficiaries: [{ name: 'Arisa K.', allocationPercent: 100 }],
    });
    const unchangedBeneficiary = await app.inject({
      method: 'POST',
      url: path(beneficiary),
      headers: { cookie: narin },
    });
    expect(unchangedBeneficiary.statusCode).toBe(200);
    expect(unchangedBeneficiary.json().status).toBe('UNCHANGED');
    expect(calculator).not.toHaveBeenCalled();
    expect(
      (
        await app.inject({
          method: 'POST',
          url: path(address),
          headers: { cookie: mali },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await app.inject({ method: 'POST', url: path(address) })).statusCode,
    ).toBe(401);
    const rider = await create({
      changeType: 'ACCIDENTAL_DEATH_RIDER',
      requestedEffectiveDate: '2027-01-01',
      riderAction: 'ADD',
    });
    const referred = await app.inject({
      method: 'POST',
      url: path(rider),
      headers: { cookie: narin },
    });
    expect(referred.statusCode).toBe(409);
    expect(referred.json().error).toBe('NOT_ELIGIBLE');
    expect(calculator).not.toHaveBeenCalled();
    const unsupportedFrequency = await create({
      changeType: 'PAYMENT_FREQUENCY',
      requestedEffectiveDate: '2027-01-01',
      paymentFrequency: 'QUARTERLY',
    });
    const cannotProceed = await app.inject({
      method: 'POST',
      url: path(unsupportedFrequency),
      headers: { cookie: narin },
    });
    expect(cannotProceed.statusCode).toBe(409);
    expect(cannotProceed.json().assessment.outcome).toBe('CANNOT_PROCEED');
    expect(calculator).not.toHaveBeenCalled();
  });

  it('rejects a stored request on an expired policy before calculation', async () => {
    const id = randomUUID();
    await db.saveRequest(
      {
        id,
        requesterId: 'CUS-001',
        policyId: 'POL-NARIN-002',
        createdAt: new Date().toISOString(),
        changeType: 'ADDRESS',
        requestedEffectiveDate: '2027-01-01',
        correspondenceAddress: '100 Synthetic Road',
      },
      Date.now(),
    );
    calculator.mockClear();
    const response = await app.inject({
      method: 'POST',
      url: path(id, 'POL-NARIN-002'),
      headers: { cookie: narin },
    });
    expect(response.statusCode).toBe(409);
    expect(calculator).not.toHaveBeenCalled();
  });

  it('rejects mismatched structured policy terms before calling calculator', async () => {
    const id = await create(paymentChange);
    const original = await db.pool.query<{ coverage_terms: unknown }>(
      'SELECT coverage_terms FROM policies WHERE id=$1',
      ['POL-NARIN-001'],
    );
    const terms = structuredClone(original.rows[0].coverage_terms) as {
      amount: number;
    }[];
    terms[0].amount += 1_000;
    calculator.mockClear();
    try {
      await db.pool.query('UPDATE policies SET coverage_terms=$2 WHERE id=$1', [
        'POL-NARIN-001',
        JSON.stringify(terms),
      ]);
      const response = await app.inject({
        method: 'POST',
        url: path(id),
        headers: { cookie: narin },
      });
      expect(response.statusCode).toBe(503);
      expect(response.json().error).toBe('CALCULATION_UNAVAILABLE');
      expect(calculator).not.toHaveBeenCalled();
      await failedAudit(id);
    } finally {
      await db.pool.query('UPDATE policies SET coverage_terms=$2 WHERE id=$1', [
        'POL-NARIN-001',
        JSON.stringify(original.rows[0].coverage_terms),
      ]);
    }
  });

  it.each(['invalid', 'failed'] as const)(
    'rejects %s calculator responses and audits failure',
    async (kind) => {
      const id = await create(paymentChange);
      const before = await db.policy('CUS-001', 'POL-NARIN-001');
      calculator.mockClear();
      if (kind === 'invalid')
        calculator.mockResolvedValueOnce({
          ...quote,
          after: { ...quote.after, lifeBenefitBaht: 123 },
        });
      else
        calculator.mockRejectedValueOnce(new Error('calculator unavailable'));
      const response = await app.inject({
        method: 'POST',
        url: path(id),
        headers: { cookie: narin },
      });
      expect(response.statusCode).toBe(503);
      expect(response.json().error).toBe('CALCULATION_UNAVAILABLE');
      expect(calculator).toHaveBeenCalledOnce();
      await failedAudit(id);
      expect(await db.policy('CUS-001', 'POL-NARIN-001')).toEqual(before);
    },
  );

  it('FR-10 persists the exact calculated quote once and presents the proposal without changing policy', async () => {
    const id = await create(paymentChange);
    const before = await db.policy('CUS-001', 'POL-NARIN-001');
    const endpoint = `/api/policies/POL-NARIN-001/requests/${id}/proposal`;
    calculator.mockClear();
    const first = await app.inject({
      method: 'POST',
      url: endpoint,
      headers: { cookie: narin },
    });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({
      status: 'DRAFT',
      binding: false,
      impact: { status: 'CALCULATED', quote },
    });
    expect(first.json().citations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'POLICY',
          version: expect.any(String),
        }),
        expect.objectContaining({ kind: 'RULE', version: expect.any(Number) }),
      ]),
    );
    expect(calculator).toHaveBeenCalledOnce();
    const second = await app.inject({
      method: 'POST',
      url: endpoint,
      headers: { cookie: narin },
    });
    expect(second.json()).toEqual(first.json());
    expect(calculator).toHaveBeenCalledOnce();
    const audit = await db.pool.query(
      "SELECT count(*)::int AS total FROM audit_events WHERE action='proposal-create' AND metadata->>'requestId'=$1",
      [id],
    );
    expect(audit.rows[0].total).toBe(1);
    const read = await app.inject({
      method: 'GET',
      url: `/api/policies/POL-NARIN-001/proposals/${first.json().id}`,
      headers: { cookie: narin },
    });
    try {
      expect(read.json().status).toBe('PENDING_APPROVAL');
      expect(await db.policy('CUS-001', 'POL-NARIN-001')).toEqual(before);
    } finally {
      await db.pool.query(
        'DELETE FROM endorsement_proposals WHERE request_id=$1',
        [id],
      );
    }
  });

  it('FR-21 quotes monthly from the annual approval without changing the policy', async () => {
    const region = '/api/policies/POL-NARIN-001';
    const headers = { cookie: narin };
    const id = await create(paymentChange);
    const draft = (
      await app.inject({
        method: 'POST',
        url: `${region}/requests/${id}/proposal`,
        headers,
      })
    ).json();
    const proposalUrl = `${region}/proposals/${draft.id}`;
    await app.inject({ method: 'GET', url: proposalUrl, headers });
    const approval = await app.inject({
      method: 'POST',
      url: `${proposalUrl}/decision`,
      headers,
      payload: { decision: 'APPROVED' },
    });
    expect(approval.statusCode).toBe(200);
    try {
      const repeat = await create({
        ...paymentChange,
        paymentFrequency: 'MONTHLY',
      });
      calculator.mockResolvedValueOnce({
        ...quote,
        before: quote.after,
        after: quote.before,
        difference: {
          premiumPerInstallmentSatang: -1_228_500,
          annualizedScheduledTotalSatang: 108_000,
          lifeBenefitBaht: 0,
          riderBenefitBaht: 0,
        },
      });
      const response = await app.inject({
        method: 'POST',
        url: path(repeat),
        headers,
      });
      expect(response.statusCode).toBe(200);
      expect(response.json().quote).toMatchObject({
        before: { frequency: 'ANNUAL' },
        after: { frequency: 'MONTHLY' },
      });
      expect(calculator).toHaveBeenLastCalledWith(
        expect.objectContaining({
          current: expect.objectContaining({ paymentFrequency: 'MONTHLY' }),
          comparison: expect.objectContaining({ paymentFrequency: 'ANNUAL' }),
        }),
      );
      expect(
        (await db.policy('CUS-001', 'POL-NARIN-001'))?.paymentFrequency,
      ).toBe('MONTHLY');
    } finally {
      await db.pool.query('DELETE FROM endorsement_proposals WHERE id=$1', [
        draft.id,
      ]);
    }
  });

  it('FR-21 uses verified legacy request details and links a duplicate without creating a proposal', async () => {
    const region = '/api/policies/POL-NARIN-001';
    const headers = { cookie: narin };
    const requestId = randomUUID();
    const proposalId = randomUUID();
    await db.pool.query(
      "INSERT INTO endorsement_requests(id,requester_id,policy_id,created_at,change_type,payload) VALUES ($1,'CUS-001','POL-NARIN-001',now(),'PAYMENT_FREQUENCY',$2)",
      [
        requestId,
        JSON.stringify({
          requestedEffectiveDate: '2027-01-01',
          paymentFrequency: 'ANNUAL',
        }),
      ],
    );
    await db.pool.query(
      "INSERT INTO endorsement_proposals(id,request_id,requester_id,policy_id,status,payload,created_at,decided_at) VALUES ($1,$2,'CUS-001','POL-NARIN-001','APPROVED','{}',now(),now())",
      [proposalId, requestId],
    );
    try {
      const context = await app.inject({
        method: 'GET',
        url: region + '/requests/context?changeType=PAYMENT_FREQUENCY',
        headers,
      });
      expect(context.statusCode).toBe(200);
      expect(context.json()).toMatchObject({
        status: 'AVAILABLE',
        comparison: {
          source: { kind: 'APPROVED_PROPOSAL', proposalId },
          value: {
            changeType: 'PAYMENT_FREQUENCY',
            paymentFrequency: 'ANNUAL',
          },
        },
      });
      const secondPolicy = await app.inject({
        method: 'GET',
        url: '/api/policies/POL-NARIN-003/requests/context?changeType=PAYMENT_FREQUENCY',
        headers,
      });
      expect(secondPolicy.json()).toMatchObject({
        status: 'AVAILABLE',
        comparison: { source: { kind: 'ORIGINAL_POLICY' } },
      });
      const legacyDetail = await app.inject({
        method: 'GET',
        url: region + '/proposals/' + proposalId,
        headers,
      });
      expect(legacyDetail.json()).toMatchObject({
        id: proposalId,
        status: 'APPROVED',
        detailStatus: 'INCOMPLETE',
        requestedChange: { paymentFrequency: 'ANNUAL' },
      });
      const before = await db.pool.query(
        'SELECT id FROM endorsement_proposals WHERE requester_id=$1 AND policy_id=$2',
        ['CUS-001', 'POL-NARIN-001'],
      );
      const duplicate = await app.inject({
        method: 'POST',
        url: region + '/requests',
        headers,
        payload: paymentChange,
      });
      expect(duplicate.statusCode).toBe(409);
      expect(duplicate.json()).toEqual({
        error: 'ALREADY_APPROVED',
        proposalId,
      });
      const after = await db.pool.query(
        'SELECT id FROM endorsement_proposals WHERE requester_id=$1 AND policy_id=$2',
        ['CUS-001', 'POL-NARIN-001'],
      );
      expect(after.rows).toEqual(before.rows);
    } finally {
      await db.pool.query('DELETE FROM endorsement_proposals WHERE id=$1', [
        proposalId,
      ]);
      await db.pool.query('DELETE FROM endorsement_requests WHERE id=$1', [
        requestId,
      ]);
    }
  });

  it('FR-21 blocks a newer or unorderable approval whose request linkage cannot verify its category', async () => {
    const policy = 'POL-NARIN-001';
    const region = '/api/policies/' + policy + '/requests';
    const headers = { cookie: narin };
    const linkedId = randomUUID();
    const unverifiedId = randomUUID();
    const sourceId = randomUUID();
    const unknownId = randomUUID();
    await db.pool.query(
      `INSERT INTO endorsement_requests(id,requester_id,policy_id,created_at,change_type,payload)
       VALUES ($1,'CUS-001',$3,now(),'PAYMENT_FREQUENCY',$4),
              ($2,'CUS-001','POL-NARIN-003',now(),'PAYMENT_FREQUENCY',$4)`,
      [linkedId, unverifiedId, policy, JSON.stringify(paymentChange)],
    );
    try {
      await db.pool.query(
        `INSERT INTO endorsement_proposals(id,request_id,requester_id,policy_id,status,payload,created_at,decided_at)
         VALUES ($1,$2,'CUS-001',$5,'APPROVED','{}',now(),'2026-11-10'),
                ($3,$4,'CUS-001',$5,'APPROVED','{}',now(),'2026-11-09')`,
        [sourceId, linkedId, unknownId, unverifiedId, policy],
      );
      const context = () =>
        app.inject({
          method: 'GET',
          url: region + '/context?changeType=PAYMENT_FREQUENCY',
          headers,
        });
      expect((await context()).json()).toMatchObject({
        status: 'AVAILABLE',
        comparison: { source: { proposalId: sourceId } },
      });
      for (const decisionTime of [null, '2026-11-11']) {
        await db.pool.query(
          'UPDATE endorsement_proposals SET decided_at=$2 WHERE id=$1',
          [unknownId, decisionTime],
        );
        expect((await context()).json()).toEqual({
          status: 'COMPARISON_UNAVAILABLE',
        });
        const blocked = await app.inject({
          method: 'POST',
          url: region,
          headers,
          payload: { ...paymentChange, paymentFrequency: 'MONTHLY' },
        });
        expect(blocked.statusCode).toBe(409);
        expect(blocked.json()).toEqual({ error: 'COMPARISON_UNAVAILABLE' });
      }
    } finally {
      await db.pool.query(
        'DELETE FROM endorsement_proposals WHERE id=ANY($1::text[])',
        [[sourceId, unknownId]],
      );
      await db.pool.query(
        'DELETE FROM endorsement_requests WHERE id=ANY($1::uuid[])',
        [[linkedId, unverifiedId]],
      );
    }
  });

  it('FR-21 records a request against the comparison committed while it waits for the policy lock', async () => {
    const policyId = 'POL-NARIN-001';
    const approvalRequestId = randomUUID();
    const approvalId = randomUUID();
    const client = await db.pool.connect();
    const route = '/api/policies/' + policyId + '/requests';
    let submission:
      | PromiseLike<{ json(): { request?: { id: string } } }>
      | undefined;
    try {
      await client.query('BEGIN');
      const {
        rows: [{ pid }],
      } = await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
      await client.query('SELECT id FROM policies WHERE id=$1 FOR UPDATE', [
        policyId,
      ]);
      const response = app.inject({
        method: 'POST',
        url: route,
        headers: { cookie: narin },
        payload: { ...paymentChange, paymentFrequency: 'MONTHLY' },
      });
      submission = response.then((result) => result);
      await vi.waitFor(async () => {
        const blocked = await db.pool.query(
          'SELECT 1 FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))',
          [pid],
        );
        expect(blocked.rowCount).toBe(1);
      });
      await client.query(
        "INSERT INTO endorsement_requests(id,requester_id,policy_id,created_at,change_type,payload) VALUES ($1,'CUS-001',$2,now(),'PAYMENT_FREQUENCY',$3)",
        [approvalRequestId, policyId, JSON.stringify(paymentChange)],
      );
      await client.query(
        "INSERT INTO endorsement_proposals(id,request_id,requester_id,policy_id,status,payload,created_at,decided_at) VALUES ($1,$2,'CUS-001',$3,'APPROVED','{}',now(),now())",
        [approvalId, approvalRequestId, policyId],
      );
      await client.query('COMMIT');
      const recorded = await response;
      expect(recorded.statusCode).toBe(200);
      expect(recorded.json()).toMatchObject({
        request: { paymentFrequency: 'MONTHLY' },
        comparison: {
          source: { kind: 'APPROVED_PROPOSAL', proposalId: approvalId },
          value: {
            changeType: 'PAYMENT_FREQUENCY',
            paymentFrequency: 'ANNUAL',
          },
        },
      });
    } finally {
      await client.query('ROLLBACK');
      client.release();
      const recorded = await submission;
      const recordedId = recorded?.json().request?.id;
      await db.pool.query('DELETE FROM endorsement_proposals WHERE id=$1', [
        approvalId,
      ]);
      await db.pool.query(
        'DELETE FROM endorsement_requests WHERE id=ANY($1::uuid[])',
        [[approvalRequestId, ...(recordedId ? [recordedId] : [])]],
      );
    }
  });

  it('FR-21 blocks both categories when the approved snapshot conflicts with its linked request', async () => {
    const policyId = 'POL-NARIN-001';
    const requestId = randomUUID();
    const proposalId = randomUUID();
    const headers = { cookie: narin };
    const address = {
      changeType: 'ADDRESS',
      requestedEffectiveDate: '2027-01-01',
      correspondenceAddress: '100 Example Road',
    };
    await db.pool.query(
      "INSERT INTO endorsement_requests(id,requester_id,policy_id,created_at,change_type,payload) VALUES ($1,'CUS-001',$2,now(),'ADDRESS',$3)",
      [requestId, policyId, JSON.stringify(address)],
    );
    try {
      await db.pool.query(
        "INSERT INTO endorsement_proposals(id,request_id,requester_id,policy_id,status,payload,created_at,decided_at) VALUES ($1,$2,'CUS-001',$3,'APPROVED',$4,now(),now())",
        [
          proposalId,
          requestId,
          policyId,
          JSON.stringify({
            requestedChange: {
              ...paymentChange,
              id: requestId,
              policyId,
              requesterId: 'CUS-001',
              createdAt: '2026-12-03T00:00:00Z',
            },
          }),
        ],
      );
      for (const category of ['PAYMENT_FREQUENCY', 'ADDRESS']) {
        const lookup = await app.inject({
          method: 'GET',
          url:
            '/api/policies/' +
            policyId +
            '/requests/context?changeType=' +
            category,
          headers,
        });
        expect(lookup.statusCode).toBe(200);
        expect(lookup.json(), category).toEqual({
          status: 'COMPARISON_UNAVAILABLE',
        });
      }
    } finally {
      await db.pool.query('DELETE FROM endorsement_proposals WHERE id=$1', [
        proposalId,
      ]);
      await db.pool.query('DELETE FROM endorsement_requests WHERE id=$1', [
        requestId,
      ]);
    }
  });

  it('FR-21 rejects an approval when a structured fact used for the reviewed quote changes', async () => {
    const policyId = 'POL-NARIN-001';
    const region = '/api/policies/' + policyId;
    const headers = { cookie: narin };
    const id = await create(paymentChange);
    const draft = await app.inject({
      method: 'POST',
      url: region + '/requests/' + id + '/proposal',
      headers,
    });
    expect(draft.statusCode).toBe(200);
    const proposalId = draft.json().id as string;
    const proposalUrl = region + '/proposals/' + proposalId;
    const viewed = await app.inject({
      method: 'GET',
      url: proposalUrl,
      headers,
    });
    expect(viewed.json().status).toBe('PENDING_APPROVAL');
    const source = await db.pool.query<{
      coverage_terms: { amount: number }[];
    }>('SELECT coverage_terms FROM policies WHERE id=$1', [policyId]);
    const terms = structuredClone(source.rows[0].coverage_terms);
    terms[0].amount += 1_000;
    try {
      await db.pool.query('UPDATE policies SET coverage_terms=$2 WHERE id=$1', [
        policyId,
        JSON.stringify(terms),
      ]);
      const stale = await app.inject({
        method: 'POST',
        url: proposalUrl + '/decision',
        headers,
        payload: { decision: 'APPROVED' },
      });
      expect(stale.statusCode).toBe(409);
      expect(stale.json()).toEqual({ error: 'STALE_COMPARISON', proposalId });
      expect(
        (await app.inject({ method: 'GET', url: proposalUrl, headers })).json(),
      ).toEqual(viewed.json());
    } finally {
      await db.pool.query('UPDATE policies SET coverage_terms=$2 WHERE id=$1', [
        policyId,
        JSON.stringify(source.rows[0].coverage_terms),
      ]);
      await db.pool.query('DELETE FROM endorsement_proposals WHERE id=$1', [
        proposalId,
      ]);
    }
  });

  it('FR-10 does not create a proposal when calculation fails', async () => {
    const id = await create(paymentChange);
    calculator.mockRejectedValueOnce(new Error('calculator unavailable'));
    const result = await app.inject({
      method: 'POST',
      url: `/api/policies/POL-NARIN-001/requests/${id}/proposal`,
      headers: { cookie: narin },
    });
    expect(result.statusCode).toBe(503);
    const rows = await db.pool.query(
      'SELECT id FROM endorsement_proposals WHERE request_id=$1',
      [id],
    );
    expect(rows.rowCount).toBe(0);
  });
});
