import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { Client } from 'pg';

const require = createRequire(import.meta.url);

const timestamp = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Bangkok',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})
  .format(new Date())
  .replace(/\D/g, '');
const eventTicketId = process.env.GITHUB_EVENT_PATH
  ? JSON.parse(
      readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'),
    ).pull_request?.body?.match(
      /^Ticket:\s*docs\/tickets\/([a-z0-9-]+)\.md\s*$/im,
    )?.[1]
  : null;
const ticketId =
  process.env.E2E_TICKET_ID ??
  eventTicketId ??
  execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' })
    .trim()
    .match(/(?:^|\/)(fr-\d{2}-[a-z0-9-]+)/)?.[1];
if (!ticketId) {
  console.error(
    'Set E2E_TICKET_ID or use a ticket branch (for example, fr-01-authenticate-customers).',
  );
  process.exit(1);
}
const reportName = `report-${timestamp}`;
const reportDir = join('test-results', ticketId, reportName);
await mkdir(reportDir, { recursive: true });
if (!process.env.CI && !process.env.E2E_SKIP_BUILD) {
  const build = spawn(
    process.execPath,
    [require.resolve('next/dist/bin/next'), 'build', 'apps/web'],
    { stdio: 'inherit' },
  );
  const buildExit = await new Promise((resolve) => {
    build.on('error', () => resolve(1));
    build.on('exit', (code) => resolve(code ?? 1));
  });
  if (buildExit !== 0) process.exit(buildExit);
}
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl)
  throw new Error('Set DATABASE_URL to a disposable synthetic database.');
const schema = 'pea_e2e_' + randomUUID().replaceAll('-', '');
const database = new Client({ connectionString: databaseUrl });
const connection = new URL(databaseUrl);
const options = connection.searchParams.get('options') ?? '';
connection.searchParams.set(
  'options',
  (options + ' -csearch_path=' + schema + ',public').trim(),
);
const testEnv = {
  ...process.env,
  DATABASE_URL: connection.toString(),
  PEA_E2E_SCHEMA: schema,
  PLAYWRIGHT_HTML_OUTPUT_DIR: reportDir,
};
let exitCode;
await database.connect();
let schemaCreated = false;
try {
  await database.query('CREATE SCHEMA ' + schema);
  schemaCreated = true;
  for (const command of [
    'db:migrate',
    'db:seed',
    'db:load-corpus',
    'db:load-rules',
  ]) {
    execFileSync('npm', ['run', command, '-w', 'apps/api'], {
      stdio: 'inherit',
      env: testEnv,
    });
  }
  const child = spawn(
    process.execPath,
    [
      join(dirname(require.resolve('@playwright/test/package.json')), 'cli.js'),
      'test',
      ...process.argv.slice(2),
    ],
    { stdio: 'inherit', env: testEnv },
  );
  exitCode = await new Promise((resolve) => {
    child.on('error', () => resolve(1));
    child.on('exit', (code) => resolve(code ?? 1));
  });
} finally {
  try {
    if (schemaCreated)
      await database.query('DROP SCHEMA ' + schema + ' CASCADE');
  } finally {
    await database.end();
  }
}
const htmlName = `e2e-${timestamp}.html`;
try {
  await rename(join(reportDir, 'index.html'), join(reportDir, htmlName));
  const commit =
    process.env.GITHUB_SHA ??
    execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const dirty = Boolean(
    execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim(),
  );
  await writeFile(
    join(reportDir, 'run.json'),
    JSON.stringify(
      {
        browser: 'Chromium',
        runAtAsiaBangkok: timestamp,
        commit,
        dirty,
        result: exitCode === 0 ? 'passed' : 'failed',
        command: ['npm', 'run', 'test:e2e', ...process.argv.slice(2)],
      },
      null,
      2,
    ) + '\n',
  );
  await writeFile(
    join('test-results', 'index.html'),
    `<!doctype html><meta http-equiv="refresh" content="0;url=${ticketId}/${reportName}/${htmlName}"><a href="${ticketId}/${reportName}/${htmlName}">Latest E2E report (${ticketId})</a>\n`,
  );
  console.log(`E2E report: test-results/${ticketId}/${reportName}/${htmlName}`);
} catch (error) {
  console.error('E2E report was not produced:', error);
  process.exitCode = 1;
}
if (exitCode !== 0) process.exitCode = exitCode;
