# Project testing guide

Before planning, writing, or running tests, read the [shared testing standard](../foundation/docs/TESTING_STANDARD.md) for test design, acceptance criteria traceability, and evidence. Use this guide for project commands, fixtures, and report paths. Record any project exception to a shared rule here and identify the rule it changes.

## BMad build planning

For behavior changes, use the plan approval to confirm the public test seams before writing tests. Name what each seam proves, order the tests before the corresponding implementation tasks, and record red and green evidence in Verification. Use the shared standard to determine which changes need test-first evidence.

## Commands and fixtures

- Run `npm test` from the project root to test the ticket tools. Application checks still need to be set up for the selected stack.
- For browser E2E, use Playwright with Chromium. Once the application exists, configure startup, permitted fixtures, and `npm run test:e2e`. Install the browser with `npx playwright install chromium`. A request to run E2E includes configuring and running the necessary suite where the application supports it.
- When no ticket is named, use the active ticket evident from the checkout and recent test evidence. If none is identifiable, cover the implemented user-facing flows. Record the chosen scope.
- Store dated HTML reports under `test-results/<ticket-id>/` using the project's timezone. Keep images and traces beside the report and update `test-results/index.html` to link to the latest run. Use the ticket ID and evidence rules from the shared standard.

## Evaluation protocol

Use the thresholds and product scope in the [PRD](PRD.md) and the [shared evaluation protocol](../foundation/docs/TESTING_STANDARD.md#evaluation-protocol). Record project dataset versions and minimum sample counts with the evaluation plan when the product targets are configured.
