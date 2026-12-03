import { randomUUID } from 'node:crypto';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { buildApp } from './app.js';
import { loadRules } from './load-rules.js';
import { database } from './db.js';
import { loadCorpus } from './load-corpus.js';

const url = process.env.TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;

integration('FR-11 PostgreSQL decision transaction', () => {
  const db = database(url ?? 'postgresql://localhost/unused');
  const policyId = 'POL-NARIN-001';
  const customerId = 'CUS-001';
  const requestIds: string[] = [];
  const proposalIds: string[] = [];
  beforeAll(async () => {
    await db.migrate();
    await db.seed();
  });
  afterAll(async () => {
    await db.pool.query(
      "DELETE FROM audit_events WHERE action='proposal-decision' AND metadata->>'proposalId'=ANY($1::text[])",
      [proposalIds],
    );
    await db.pool.query(
      'DELETE FROM endorsement_proposals WHERE id=ANY($1::text[])',
      [proposalIds],
    );
    await db.pool.query(
      'DELETE FROM endorsement_requests WHERE id=ANY($1::uuid[])',
      [requestIds],
    );
    await db.close();
  });

  async function proposal() {
    const requestId = randomUUID();
    const proposalId = randomUUID();
    const payload = {
      id: proposalId,
      requestId,
      requesterId: customerId,
      policyId,
      status: 'PENDING_APPROVAL',
      binding: false,
      createdAt: new Date().toISOString(),
    };
    await db.pool.query(
      'INSERT INTO endorsement_requests(id,requester_id,policy_id,created_at,change_type,payload) VALUES ($1,$2,$3,now(),$4,$5)',
      [
        requestId,
        customerId,
        policyId,
        'ADDRESS',
        JSON.stringify({ id: requestId }),
      ],
    );
    requestIds.push(requestId);
    await db.pool.query(
      'INSERT INTO endorsement_proposals(id,request_id,requester_id,policy_id,status,payload,created_at) VALUES ($1,$2,$3,$4,$5,$6,now())',
      [
        proposalId,
        requestId,
        customerId,
        policyId,
        'PENDING_APPROVAL',
        JSON.stringify(payload),
      ],
    );
    proposalIds.push(proposalId);
    return { requestId, proposalId };
  }

  it('keeps one final decision and audit through concurrent attempts and demo fixture reapplication', async () => {
    const { requestId, proposalId } = await proposal();
    const before = await db.policy(customerId, policyId);
    const results = await Promise.all([
      db.decideProposal(
        customerId,
        policyId,
        proposalId,
        'APPROVED',
        () => 1000,
      ),
      db.decideProposal(
        customerId,
        policyId,
        proposalId,
        'REJECTED',
        () => 2000,
      ),
    ]);
    expect(results.map((item) => item.kind).sort()).toEqual([
      'conflict',
      'decided',
    ]);
    const stored = (await db.proposalFor(customerId, policyId, proposalId)) as {
      status: string;
      decidedAt: string;
    };
    expect(['APPROVED', 'REJECTED']).toContain(stored.status);
    const same = await db.decideProposal(
      customerId,
      policyId,
      proposalId,
      stored.status as 'APPROVED' | 'REJECTED',
      () => 3000,
    );
    expect(same).toMatchObject({
      kind: 'decided',
      proposal: { decidedAt: stored.decidedAt },
    });
    const decisionAudit = async () =>
      (
        await db.pool.query(
          "SELECT * FROM audit_events WHERE action='proposal-decision' AND metadata->>'proposalId'=$1",
          [proposalId],
        )
      ).rows;
    const audit = await decisionAudit();
    expect(audit).toHaveLength(1);
    expect(audit[0].metadata).toMatchObject({
      policyId,
      proposalId,
      decision: stored.status,
    });
    const request = await db.requestFor(customerId, policyId, requestId);
    expect(request).toMatchObject({ id: requestId });

    // Chore: Expand synthetic policy data, Reapplication.
    for (let attempt = 0; attempt < 2; attempt++) {
      await db.seed();
      await loadCorpus(db.pool);
    }

    expect(await db.requestFor(customerId, policyId, requestId)).toEqual(
      request,
    );
    expect(await db.proposalFor(customerId, policyId, proposalId)).toEqual(
      stored,
    );
    expect(await decisionAudit()).toEqual(audit);
    expect(await db.policy(customerId, policyId)).toEqual(before);
  });

  it('rolls back status when audit storage fails', async () => {
    const { proposalId } = await proposal();
    await db.pool.query(
      "CREATE OR REPLACE FUNCTION fr11_fail_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='proposal-decision' THEN RAISE EXCEPTION 'synthetic audit failure'; END IF; RETURN NEW; END $$",
    );
    await db.pool.query(
      'CREATE TRIGGER fr11_fail_audit BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION fr11_fail_audit()',
    );
    try {
      await expect(
        db.decideProposal(
          customerId,
          policyId,
          proposalId,
          'APPROVED',
          () => 1000,
        ),
      ).rejects.toThrow('synthetic audit failure');
      expect(
        (
          (await db.proposalFor(customerId, policyId, proposalId)) as {
            status: string;
          }
        ).status,
      ).toBe('PENDING_APPROVAL');
    } finally {
      await db.pool.query('DROP TRIGGER fr11_fail_audit ON audit_events');
      await db.pool.query('DROP FUNCTION fr11_fail_audit()');
    }
    expect(
      (
        await db.decideProposal(
          customerId,
          policyId,
          proposalId,
          'APPROVED',
          () => 2000,
        )
      ).kind,
    ).toBe('decided');
  });
});

integration('FR-21 replacement API', () => {
  const db = database(url ?? 'postgresql://localhost/unused');
  const owner = 'CUS-001';
  const policy = 'POL-NARIN-003';
  const base = '/api/policies/' + policy;
  const requests: string[] = [];
  let time = Date.now();
  let app: Awaited<ReturnType<typeof buildApp>>;
  let headers: { cookie: string };
  let second: { cookie: string };
  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    await db.migrate();
    await db.seed();
    await loadCorpus(db.pool);
    await loadRules(db.pool);
    app = await buildApp({ now: () => time });
    const signIn = async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/auth/sign-in',
        payload: { accountId: 'narin', password: 'NarinDemo123!' },
      });
      return {
        cookie: response.headers['set-cookie']?.toString().split(';')[0] ?? '',
      };
    };
    headers = await signIn();
    second = await signIn();
  });
  afterEach(async () => {
    const ids = requests.splice(0);
    await db.pool.query(
      'DELETE FROM endorsement_proposals WHERE request_id=ANY($1::uuid[])',
      [ids],
    );
    await db.pool.query(
      'DELETE FROM endorsement_requests WHERE id=ANY($1::uuid[])',
      [ids],
    );
  });
  afterAll(async () => {
    await app?.close();
    await db.close();
  });
  async function prepare(address: string, replacementFor?: string) {
    const request = await app.inject({
      method: 'POST',
      url:
        base +
        '/requests' +
        (replacementFor ? '?replacementFor=' + replacementFor : ''),
      headers,
      payload: {
        changeType: 'ADDRESS',
        correspondenceAddress: address,
        requestedEffectiveDate: '2027-01-01',
      },
    });
    expect(request.statusCode).toBe(200);
    const requestId = request.json().request.id as string;
    requests.push(requestId);
    const response = await app.inject({
      method: 'POST',
      url: base + '/requests/' + requestId + '/proposal',
      headers,
    });
    expect(response.statusCode).toBe(200);
    return response.json();
  }
  async function read(id: string) {
    return app.inject({
      method: 'GET',
      url: base + '/proposals/' + id,
      headers,
    });
  }

  it('lets approval and confirmation race with one winner and a retryable replacement', async () => {
    const old = await prepare('100 Example Road');
    expect((await read(old.id)).json().status).toBe('PENDING_APPROVAL');
    const newProposal = await prepare('200 Example Road', old.id);
    expect((await read(newProposal.id)).json()).toMatchObject({
      status: 'REPLACEMENT_PREVIEW',
      replacesProposalId: old.id,
      comparison: { source: { kind: 'ORIGINAL_POLICY' } },
    });
    const confirm = () =>
      app.inject({
        method: 'POST',
        url: base + '/proposals/' + newProposal.id + '/replacement',
        headers,
      });
    const [replacement, approval] = await Promise.all([
      confirm(),
      app.inject({
        method: 'POST',
        url: base + '/proposals/' + old.id + '/decision',
        headers: second,
        payload: { decision: 'APPROVED' },
      }),
    ]);
    expect([replacement.statusCode, approval.statusCode].sort()).toEqual([
      200, 409,
    ]);
    const stored = await read(old.id);
    if (replacement.statusCode === 200) {
      expect(stored.json()).toMatchObject({
        status: 'REPLACED',
        replacementProposalId: newProposal.id,
      });
      expect((await confirm()).json()).toEqual(replacement.json());
      expect((await read(newProposal.id)).json().status).toBe(
        'PENDING_APPROVAL',
      );
      const audits = await db.pool.query(
        "SELECT actor_id, at, metadata FROM audit_events WHERE action='proposal-replacement' AND metadata->>'replacementProposalId'=$1",
        [newProposal.id],
      );
      expect(audits.rows).toEqual([
        {
          actor_id: owner,
          at: expect.any(Date),
          metadata: expect.objectContaining({
            policyId: policy,
            proposalId: old.id,
            replacementProposalId: newProposal.id,
          }),
        },
      ]);
    } else {
      expect(stored.json().status).toBe('APPROVED');
      expect((await read(newProposal.id)).json().status).toBe(
        'REPLACEMENT_PREVIEW',
      );
    }
  });

  it('rolls back both statuses on an audit failure and confirms an idempotent retry', async () => {
    const original = await prepare('100 Example Road');
    await read(original.id);
    const preview = await prepare('200 Example Road', original.id);
    const url = base + '/proposals/' + preview.id + '/replacement';
    const confirm = () => app.inject({ method: 'POST', url, headers });
    expect((await app.inject({ method: 'POST', url })).statusCode).toBe(401);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: url.replace(policy, 'POL-MALI-001'),
          headers,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/policies/POL-NARIN-002/requests/context?changeType=ADDRESS',
          headers,
        })
      ).json(),
    ).toEqual({ error: 'POLICY_EXPIRED' });
    await db.pool.query(
      "CREATE FUNCTION fr21_fail_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='proposal-replacement' THEN RAISE EXCEPTION 'synthetic audit failure'; END IF; RETURN NEW; END $$",
    );
    await db.pool.query(
      'CREATE TRIGGER fr21_fail_audit BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION fr21_fail_audit()',
    );
    try {
      expect((await confirm()).statusCode).toBe(503);
      expect((await read(original.id)).json().status).toBe('PENDING_APPROVAL');
      expect((await read(preview.id)).json().status).toBe(
        'REPLACEMENT_PREVIEW',
      );
    } finally {
      await db.pool.query('DROP TRIGGER fr21_fail_audit ON audit_events');
      await db.pool.query('DROP FUNCTION fr21_fail_audit()');
    }
    const replaced = await confirm();
    expect(replaced.json()).toMatchObject({
      id: preview.id,
      status: 'PENDING_APPROVAL',
    });
    expect((await confirm()).json()).toEqual(replaced.json());
    expect((await read(original.id)).json()).toMatchObject({
      status: 'REPLACED',
      replacementProposalId: preview.id,
      requestedChange: { correspondenceAddress: '100 Example Road' },
    });
  });

  it('records confirmation and approval times after acquiring the policy lock', async () => {
    const original = await prepare('100 Example Road');
    await read(original.id);
    const preview = await prepare('200 Example Road', original.id);
    const previewUrl = base + '/proposals/' + preview.id;
    const whileWaiting = async <T>(send: () => PromiseLike<T>) => {
      const client = await db.pool.connect();
      try {
        await client.query('BEGIN');
        const {
          rows: [{ pid }],
        } = await client.query<{ pid: number }>(
          'SELECT pg_backend_pid() AS pid',
        );
        await client.query('SELECT id FROM policies WHERE id=$1 FOR UPDATE', [
          policy,
        ]);
        const response = send().then((result) => result);
        await vi.waitFor(async () => {
          const blocked = await db.pool.query(
            'SELECT 1 FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))',
            [pid],
          );
          expect(blocked.rowCount).toBe(1);
        });
        time += 1000;
        await client.query('COMMIT');
        return await response;
      } finally {
        await client.query('ROLLBACK');
        client.release();
      }
    };

    const replaced = await whileWaiting(() =>
      app.inject({ method: 'POST', url: previewUrl + '/replacement', headers }),
    );
    expect(replaced.statusCode).toBe(200);
    expect
      .soft((await read(original.id)).json().replacedAt)
      .toBe(new Date(time).toISOString());
    const approved = await whileWaiting(() =>
      app.inject({
        method: 'POST',
        url: previewUrl + '/decision',
        headers: second,
        payload: { decision: 'APPROVED' },
      }),
    );
    expect(approved.statusCode).toBe(200);
    expect(approved.json().decidedAt).toBe(new Date(time).toISOString());
  });

  it('replays the confirmed result after another session decides and after the policy expires', async () => {
    const original = await prepare('100 Example Road');
    await read(original.id);
    const preview = await prepare('200 Example Road', original.id);
    const confirm = (id: string) =>
      app.inject({
        method: 'POST',
        url: base + '/proposals/' + id + '/replacement',
        headers,
      });
    const confirmed = await confirm(preview.id);
    expect(confirmed.statusCode).toBe(200);
    const decision = await app.inject({
      method: 'POST',
      url: base + '/proposals/' + preview.id + '/decision',
      headers: second,
      payload: { decision: 'APPROVED' },
    });
    expect(decision.json().status).toBe('APPROVED');
    expect.soft((await confirm(preview.id)).json()).toEqual(confirmed.json());

    const pending = await prepare('300 Example Road');
    await read(pending.id);
    const next = await prepare('400 Example Road', pending.id);
    const {
      rows: [record],
    } = await db.pool.query<{ expiry_date: string }>(
      'SELECT expiry_date::text FROM policies WHERE id=$1',
      [policy],
    );
    try {
      await db.pool.query(
        'UPDATE policies SET expiry_date=GREATEST(effective_date+1, CURRENT_DATE-1) WHERE id=$1',
        [policy],
      );
      const retry = await confirm(preview.id);
      expect.soft(retry.statusCode).toBe(200);
      expect.soft(retry.json()).toEqual(confirmed.json());
      const blocked = await confirm(next.id);
      expect(blocked.statusCode).toBe(409);
      expect(blocked.json()).toEqual({ error: 'POLICY_EXPIRED' });
      expect((await read(pending.id)).json().status).toBe('PENDING_APPROVAL');
    } finally {
      await db.pool.query('UPDATE policies SET expiry_date=$2 WHERE id=$1', [
        policy,
        record.expiry_date,
      ]);
    }
  });

  it('lists legacy pending proposals and blocks a stale approval after a related approval', async () => {
    const original = await prepare('100 Example Road');
    const legacy = await prepare('200 Example Road');
    await read(original.id);
    await db.pool.query(
      "UPDATE endorsement_proposals SET status='PENDING_APPROVAL',payload=payload || $2::jsonb WHERE id=$1",
      [legacy.id, JSON.stringify({ status: 'PENDING_APPROVAL' })],
    );
    const lookup = (replacementId?: string) =>
      app.inject({
        method: 'GET',
        url:
          base +
          '/requests/context?changeType=ADDRESS' +
          (replacementId ? '&replacementFor=' + replacementId : ''),
        headers,
      });
    for (const target of [undefined, original.id]) {
      expect((await lookup(target)).json()).toEqual({
        status: 'MULTIPLE_PENDING',
        proposalIds: expect.arrayContaining([original.id, legacy.id]),
      });
    }
    const decide = (id: string, decision: 'APPROVED' | 'REJECTED') =>
      app.inject({
        method: 'POST',
        url: base + '/proposals/' + id + '/decision',
        headers,
        payload: { decision },
      });
    expect((await decide(legacy.id, 'APPROVED')).statusCode).toBe(200);
    const stale = await decide(original.id, 'APPROVED');
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toEqual({
      error: 'STALE_COMPARISON',
      proposalId: original.id,
    });
    expect((await decide(original.id, 'REJECTED')).statusCode).toBe(200);
  });
});
