import { expect, test, type Page } from '@playwright/test';

const policyId = 'POL-NARIN-003';
const policyPath = `/policies/${policyId}`;
const policyLink = `View policy: Secure Future Plan, ${policyId}, Active`;

async function signIn(page: Page, accountId: string, password: string) {
  await page.goto('/');
  await page.getByLabel('Account ID').fill(accountId);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(
    page.getByRole('heading', { name: 'Your policies' }),
  ).toBeVisible();
}

test.afterEach(async ({ page }, info) => {
  if (!page.isClosed()) {
    await info.attach('Rendered application', {
      body: await page.screenshot({ fullPage: true, animations: 'disabled' }),
      contentType: 'image/png',
    });
  }
});

test('Synthetic policy data, Evidence and quote: the owner requests monthly payment on the new policy', async ({
  page,
}) => {
  await signIn(page, 'narin', 'NarinDemo123!');
  await page
    .getByRole('link', {
      name: policyLink,
    })
    .click();
  await expect(page.getByText('THB 750,000', { exact: true })).toBeVisible();
  await expect(page.getByText('Kanya R.', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Start a change request' }).click();
  await page.getByLabel('Change type').selectOption('PAYMENT_FREQUENCY');
  await page.getByLabel('New payment frequency').selectOption('MONTHLY');
  await page.getByLabel('Requested effective date').fill('2027-01-01');
  await page.getByRole('button', { name: 'Record request' }).click();

  const assessmentResponse = page.waitForResponse('**/requests/*/eligibility');
  await page.getByRole('button', { name: 'Check eligibility' }).click();
  const assessment = await assessmentResponse;
  expect(assessment.ok()).toBe(true);
  expect(await assessment.json()).toMatchObject({
    outcome: 'CAN_PROCEED',
    citations: expect.arrayContaining([
      expect.objectContaining({ sourceId: `${policyId}:v1` }),
      expect.objectContaining({
        sourceId: 'SECURE_FUTURE:PAYMENT_FREQUENCY:v1',
      }),
    ]),
  });
  await page
    .getByRole('button', { name: 'Prepare proposal for review' })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Review your proposed change' }),
  ).toBeVisible();
  const premium = page.getByRole('row', { name: /Premium per installment/ });
  await expect(premium.getByRole('cell')).toHaveText([
    /^THB 9,000\s*per annual payment$/,
    /^THB 810\s*per monthly payment$/,
  ]);
  await expect(
    page
      .getByRole('region', { name: 'Annualized scheduled total' })
      .getByText('Current THB 9,000 · proposed THB 9,720', { exact: true }),
  ).toBeVisible();
});

test('Synthetic policy data, Access: the new policy is owner-only and the expired policy cannot start a request', async ({
  page,
}) => {
  await signIn(page, 'narin', 'NarinDemo123!');
  await page.getByRole('link', { name: policyLink }).click();
  await expect(
    page.getByRole('heading', { name: 'Secure Future Plan' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Start a change request' }).click();
  await expect(
    page.getByRole('heading', { name: 'Request a policy change' }),
  ).toBeVisible();
  await page.goto('/policies');
  await page
    .getByRole('link', {
      name: /View policy: Classic Life Plan, POL-NARIN-002, Expired/,
    })
    .click();
  await expect(
    page.getByText('This policy is expired. Change requests are unavailable.'),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Start a change request' }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, 'mali', 'MaliDemo123!');
  await expect(page.getByText('POL-MALI-001')).toBeVisible();
  await expect(page.getByText(policyId)).toHaveCount(0);
  await page.goto(policyPath);
  await expect(
    page.getByRole('heading', { name: 'This policy is unavailable.' }),
  ).toBeVisible();
});
