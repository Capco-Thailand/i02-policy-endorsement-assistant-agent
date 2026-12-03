import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page, type TestInfo } from './fixtures';

const primaryPolicy = 'POL-NARIN-001';
const policyPath = '/policies/' + primaryPolicy;
const api = 'http://localhost:' + (process.env.E2E_API_PORT ?? 3000) + '/api';
const policyApi = api + policyPath;

async function signIn(page: Page, account = 'narin') {
  await page.goto('/');
  await page.getByLabel('Account ID').fill(account);
  await page
    .getByLabel('Password')
    .fill(account === 'narin' ? 'NarinDemo123!' : 'MaliDemo123!');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(
    page.getByRole('heading', { name: 'Your policies', exact: true }),
  ).toBeVisible();
}

async function openRequest(page: Page, type: string, policy = policyPath) {
  await page.goto(policy + '/request');
  await page.getByLabel('Change type').selectOption(type);
}

async function recordAndCheck(page: Page, replacement: boolean) {
  await page
    .getByRole('button', {
      name: replacement ? 'Record replacement request' : 'Record request',
      exact: true,
    })
    .click();
  await page.getByRole('button', { name: 'Check eligibility' }).click();
}

async function showProposal(page: Page) {
  await page
    .getByRole('button', { name: 'Prepare proposal for review' })
    .click();
  await expect(
    page.getByRole('heading', {
      name: 'Review your proposed change',
    }),
  ).toBeVisible();
  return new URL(page.url()).pathname;
}

async function prepare(page: Page, replacement = false) {
  await recordAndCheck(page, replacement);
  return showProposal(page);
}

async function capture(
  page: Page,
  info: TestInfo,
  name: string,
  mockup: string,
  snapshot: string,
) {
  const viewport = page.viewportSize()!;
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(viewport.width);
  await info.attach(name, {
    body: await page.screenshot({ fullPage: true, animations: 'disabled' }),
    contentType: 'image/png',
  });
  const reference = await page.context().newPage();
  try {
    await reference.setViewportSize(viewport);
    const [file, state] = mockup.split('?');
    const target = pathToFileURL(resolve('design/page', file));
    if (state) target.search = state;
    await reference.goto(target.toString());
    await info.attach(name + ' accepted reference', {
      body: await reference.screenshot({
        fullPage: true,
        animations: 'disabled',
      }),
      contentType: 'image/png',
    });
  } finally {
    await reference.close();
  }

  if (process.platform !== 'darwin') return;
  const baseline = info.snapshotPath(snapshot);
  if (existsSync(baseline))
    await info.attach(name + ' reviewed application baseline', {
      body: await readFile(baseline),
      contentType: 'image/png',
    });
  await expect(page).toHaveScreenshot(snapshot, {
    fullPage: true,
    animations: 'disabled',
    style: `
      nextjs-portal { display: none !important; }
      .request-context a[href*="/proposals/"] { font-family: monospace; }
    `,
    mask: [
      page.locator('.proposal-review > .request-eyebrow'),
      page.locator('.request-context a[href*="/proposals/"]'),
      page.locator('#replacement-heading + p'),
    ],
    maskColor: '#ffffff',
    maxDiffPixels: 10,
  });
}

test.afterEach(async ({ page }, info) => {
  if (!page.isClosed())
    await info.attach('Rendered application', {
      body: await page.screenshot({ fullPage: true, animations: 'disabled' }),
      contentType: 'image/png',
    });
});

test('FR-21 repeat comparison, duplicate recovery, policy isolation and both approved links at 320px', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await signIn(page);
  const originalResponse = await page.request.get(policyApi);
  expect(originalResponse.ok()).toBe(true);
  const originalPolicy = (await originalResponse.json()).policy;
  await openRequest(page, 'PAYMENT_FREQUENCY');
  await expect(
    page.getByText('Original policy value', { exact: true }),
  ).toBeVisible();
  await page.getByLabel('New payment frequency').selectOption('ANNUAL');
  await page.getByLabel('Requested effective date').fill('2027-01-01');
  const first = await prepare(page);
  await page.getByRole('button', { name: 'Approve proposal' }).click();
  await expect(page.getByText('Approved decision recorded')).toBeVisible();

  await openRequest(page, 'PAYMENT_FREQUENCY', '/policies/POL-NARIN-003');
  await expect(
    page.getByText('Original policy value', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: /View approved proposal/ }),
  ).toHaveCount(0);

  await openRequest(page, 'PAYMENT_FREQUENCY');
  await expect(
    page.getByRole('link', { name: /View approved proposal/ }),
  ).toHaveAttribute('href', first);
  await capture(
    page,
    info,
    'Latest approved value on the request at 320px',
    'fr-21-request.html',
    'repeat-request-320.png',
  );
  await page.getByLabel('New payment frequency').selectOption('ANNUAL');
  await page.getByLabel('Requested effective date').fill('2027-02-01');
  await page
    .getByRole('button', { name: 'Record request', exact: true })
    .click();
  const duplicate = page
    .getByRole('alert')
    .filter({ hasText: 'This value was already approved' });
  await expect(duplicate).toBeFocused();
  await expect(duplicate.getByRole('link')).toHaveAttribute('href', first);
  await expect(page.getByLabel('Requested effective date')).toHaveValue(
    '2027-02-01',
  );
  await page.getByLabel('New payment frequency').selectOption('MONTHLY');
  const second = await prepare(page);
  expect(second).not.toBe(first);
  await expect(
    page.getByRole('link', { name: /View approved proposal/ }),
  ).toHaveAttribute('href', first);
  await expect(
    page.getByRole('row', { name: /Payment frequency/ }).getByRole('cell'),
  ).toHaveText(['Annual', 'Monthly']);
  await expect(
    page.getByRole('region', { name: 'Annualized scheduled total' }),
  ).toContainText(/THB 1,080(?:\.00)? more per year/);
  await capture(
    page,
    info,
    'Annual to monthly review at 320px',
    'fr-21-proposal-review.html',
    'repeat-proposal-320.png',
  );
  await page.getByRole('button', { name: 'Approve proposal' }).click();
  await expect(page.getByText('Approved decision recorded')).toBeVisible();

  await page.goto('/history');
  const history = page.getByRole('link', {
    name: /View recorded proposal for/,
  });
  await expect(history).toHaveCount(2);
  await expect(history.nth(0)).toHaveAttribute('href', second);
  await expect(history.nth(1)).toHaveAttribute('href', first);
  await history.nth(1).click();
  await expect(
    page.getByRole('row', { name: /Payment frequency/ }).getByRole('cell'),
  ).toHaveText(['Monthly', 'Annual']);
  expect((await (await page.request.get(policyApi)).json()).policy).toEqual(
    originalPolicy,
  );
});

test('FR-21 pending navigation, replacement prefill, keep, save retry, and two-session recovery', async ({
  page,
  browser,
}, info) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page);
  await openRequest(page, 'PAYMENT_FREQUENCY');
  await page.getByLabel('New payment frequency').selectOption('ANNUAL');
  await page.getByLabel('Requested effective date').fill('2027-01-01');
  await prepare(page);
  await page.getByRole('button', { name: 'Approve proposal' }).click();
  await expect(page.getByText('Approved decision recorded')).toBeVisible();
  await openRequest(page, 'PAYMENT_FREQUENCY');
  await page.getByLabel('New payment frequency').selectOption('MONTHLY');
  await page.getByLabel('Requested effective date').fill('2027-02-01');
  const original = await prepare(page);
  await openRequest(page, 'PAYMENT_FREQUENCY');
  await expect(page).toHaveURL(original);

  const other = await browser.newPage({ baseURL: new URL(page.url()).origin });
  try {
    await signIn(other);
    await other.goto(original);
    await expect(
      other.getByRole('button', { name: 'Approve proposal' }),
    ).toBeEnabled();
    const prefillReplacement = async () => {
      await page
        .getByRole('link', {
          name: 'Start a new request to replace this proposal',
        })
        .click();
      await expect(page.getByLabel('Change type')).toBeDisabled();
      await expect(page.getByLabel('New payment frequency')).toHaveValue(
        'MONTHLY',
      );
      await expect(page.getByLabel('Requested effective date')).toHaveValue(
        '2027-02-01',
      );
    };
    const previewReplacement = async () => {
      await prefillReplacement();
      await page.getByLabel('Requested effective date').fill('2027-03-01');
      const preview = await prepare(page, true);
      await expect(
        page.getByText('Replacement preview', { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Approve proposal' }),
      ).toHaveCount(0);
      return preview;
    };
    await prefillReplacement();
    await page.getByLabel('Requested effective date').fill('2036-02-01');
    await recordAndCheck(page, true);
    await expect(
      page
        .getByRole('alert')
        .filter({ hasText: 'This request cannot be checked' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Prepare proposal for review' }),
    ).toHaveCount(0);
    await page.getByRole('link', { name: 'Back to pending proposal' }).click();
    await expect(page).toHaveURL(original);

    await prefillReplacement();
    await page.getByLabel('Requested effective date').fill('2027-03-01');
    await recordAndCheck(page, true);
    await page.route(
      '**/requests/*/proposal',
      (route) =>
        route.fulfill({
          status: 503,
          headers: {
            'access-control-allow-origin': new URL(page.url()).origin,
            'access-control-allow-credentials': 'true',
          },
          json: { error: 'CALCULATION_UNAVAILABLE' },
        }),
      { times: 1 },
    );
    await page
      .getByRole('button', { name: 'Prepare proposal for review' })
      .click();
    await expect(
      page.getByRole('alert').filter({ hasText: /calculat/i }),
    ).toBeVisible();
    const retained = await other.request.get(api + original);
    expect(retained.ok()).toBe(true);
    expect((await retained.json()).status).toBe('PENDING_APPROVAL');
    await showProposal(page);
    await capture(
      page,
      info,
      'Replacement preview at desktop',
      'fr-21-proposal-review.html?state=preview&date=2027-03-01',
      'replacement-preview-1280.png',
    );
    await page.getByRole('link', { name: 'Keep pending proposal' }).click();
    await expect(page).toHaveURL(original);
    await expect(page.getByText('Pending your decision')).toBeVisible();

    const replacement = await previewReplacement();
    await page.route(
      '**/proposals/*/replacement',
      (route) =>
        route.fulfill({ status: 503, json: { error: 'PROPOSAL_UNAVAILABLE' } }),
      { times: 1 },
    );
    const confirm = page.getByRole('button', {
      name: 'Replace pending proposal',
    });
    await confirm.click();
    await expect(
      page.getByRole('heading', { name: 'Could not save the replacement' }),
    ).toBeFocused();
    await expect(
      other.getByRole('button', { name: 'Approve proposal' }),
    ).toBeEnabled();
    await confirm.click();
    await expect(page.getByText('Pending your decision')).toBeVisible();
    await expect(
      page.getByRole('link', { name: /View replaced proposal/ }),
    ).toHaveAttribute('href', original);

    await other.getByRole('button', { name: 'Approve proposal' }).click();
    const recovery = other.getByRole('link', {
      name: /View replacement proposal/,
    });
    await expect(recovery).toHaveAttribute('href', replacement);
    await expect(
      other.getByRole('button', { name: 'Approve proposal' }),
    ).toHaveCount(0);
    await page.getByRole('link', { name: /View replaced proposal/ }).click();
    await expect(
      page.getByRole('heading', { name: 'This proposal was replaced' }),
    ).toBeVisible();
    await expect(
      page.getByText(/requested effective date 1 February 2027/),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Approve proposal' }),
    ).toHaveCount(0);
    await page.getByRole('link', { name: /View replacement proposal/ }).click();
    await expect(
      page.getByText(/requested effective date 1 March 2027/),
    ).toBeVisible();
  } finally {
    await other.close();
  }
});

test('FR-21 unavailable legacy comparison keeps history and a verified linked request opens readable approval', async ({
  page,
  testDatabase,
}) => {
  const requestId = randomUUID();
  const proposalId = randomUUID();
  await testDatabase.query(
    "INSERT INTO endorsement_requests(id,requester_id,policy_id,created_at,change_type,payload) VALUES ($1,'CUS-001',$2,now(),'PAYMENT_FREQUENCY','{}')",
    [requestId, primaryPolicy],
  );
  await testDatabase.query(
    "INSERT INTO endorsement_proposals(id,request_id,requester_id,policy_id,status,payload,created_at,decided_at) VALUES ($1,$2,'CUS-001',$3,'APPROVED','{}',now(),now())",
    [proposalId, requestId, primaryPolicy],
  );
  await signIn(page);
  await openRequest(page, 'PAYMENT_FREQUENCY');
  await expect(
    page.getByRole('heading', { name: 'Comparison unavailable' }),
  ).toBeFocused();
  await expect(
    page.getByRole('button', { name: 'Record request', exact: true }),
  ).toBeDisabled();
  await page.getByRole('link', { name: 'View change history' }).click();
  await expect(page.getByText(/Change details unavailable/)).toBeVisible();

  await testDatabase.query(
    'UPDATE endorsement_requests SET payload=$2 WHERE id=$1',
    [
      requestId,
      JSON.stringify({
        requestedEffectiveDate: '2027-01-01',
        paymentFrequency: 'ANNUAL',
      }),
    ],
  );
  await openRequest(page, 'PAYMENT_FREQUENCY');
  await page
    .getByRole('link', { name: 'View approved proposal ' + proposalId })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Approved proposal ' + proposalId }),
  ).toBeVisible();
  await expect(
    page.getByText('Original proposal details unavailable.'),
  ).toBeVisible();
  await expect(page.getByText('Annual', { exact: true })).toBeVisible();
});

test('FR-21 legacy multiple pending remain individually decidable and stale approval requires refresh', async ({
  page,
  testDatabase,
}) => {
  await signIn(page);
  const createAddress = async (address: string) => {
    const request = await page.request.post(policyApi + '/requests', {
      data: {
        changeType: 'ADDRESS',
        correspondenceAddress: address,
        requestedEffectiveDate: '2027-01-01',
      },
    });
    expect(request.ok()).toBe(true);
    const {
      request: { id: requestId },
    } = await request.json();
    const proposal = await page.request.post(
      policyApi + '/requests/' + requestId + '/proposal',
    );
    expect(proposal.ok()).toBe(true);
    return (await proposal.json()).id;
  };
  const firstId = await createAddress('100 Synthetic Street');
  const secondId = await createAddress('200 Synthetic Street');
  await testDatabase.query(
    "UPDATE endorsement_proposals SET status='PENDING_APPROVAL',payload=jsonb_set(payload,'{status}','\"PENDING_APPROVAL\"') WHERE id=ANY($1::text[])",
    [[firstId, secondId]],
  );
  await openRequest(page, 'ADDRESS');
  await expect(
    page.getByRole('heading', {
      name: 'Several proposals await your decision',
    }),
  ).toBeFocused();
  await expect(
    page.getByRole('button', { name: 'Record request', exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole('link', { name: /View pending proposal/ }),
  ).toHaveCount(2);
  await page
    .getByRole('link', { name: 'View pending proposal ' + firstId })
    .click();
  await expect(
    page.getByRole('button', { name: 'Reject proposal' }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', {
      name: 'Start a new request to replace this proposal',
    }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Approve proposal' }).click();
  await expect(page.getByText('Approved decision recorded')).toBeVisible();

  await page.goto(policyPath + '/proposals/' + secondId);
  await page.getByRole('button', { name: 'Approve proposal' }).click();
  await expect(
    page.getByRole('heading', { name: 'Comparison changed' }),
  ).toBeFocused();
  await expect(
    page.getByRole('button', { name: 'Approve proposal' }),
  ).toBeDisabled();
  await page.getByRole('link', { name: 'Review a fresh proposal' }).click();
  await expect(
    page.getByRole('region', { name: 'Latest approved proposal' }),
  ).toContainText('100 Synthetic Street');
  await expect(
    page.getByLabel('Correspondence address', { exact: true }),
  ).toHaveValue('200 Synthetic Street');
  await prepare(page, true);
  await expect(
    page.getByText('Replacement preview', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Replace pending proposal' }).click();
  await expect(page.getByText('Pending your decision')).toBeVisible();
});
