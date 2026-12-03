import { test as playwright } from '@playwright/test';
import { Pool } from 'pg';

export { expect } from '@playwright/test';
export type { Locator, Page, TestInfo } from '@playwright/test';

export const test = playwright.extend<
  { cleanWorkflow: void },
  { testDatabase: Pool }
>({
  testDatabase: [
    async ({}, use) => {
      const pool = new Pool({ connectionString: process.env.DATABASE_URL });
      try {
        await use(pool);
      } finally {
        await pool.end();
      }
    },
    { scope: 'worker' },
  ],
  cleanWorkflow: [
    async ({ testDatabase }, use) => {
      const schema = process.env.PEA_E2E_SCHEMA;
      if (!schema || !/^pea_e2e_[0-9a-f]{32}$/.test(schema))
        throw new Error('Run browser tests with npm run test:e2e.');
      await testDatabase.query(
        'TRUNCATE ' +
          schema +
          '.endorsement_proposals, ' +
          schema +
          '.endorsement_requests, ' +
          schema +
          '.audit_events',
      );
      await use();
    },
    { auto: true },
  ],
});
