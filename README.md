# BMad workflow starter: New application setup guide

This repository preserves the delivery sequence: PRD → ticket/UX handoff → GitHub Issue → implementation plan → `bmad-build` → browser E2E → implementation PR → close the Issue after merge. The former application source has been removed. Some documents and scripts still contain project-specific settings; configure those settings before using the workflow for a new application.

This guide is for AI agents setting up a new project. Read [AGENTS.md](AGENTS.md) for working rules and [docs/TICKETING.md](docs/TICKETING.md) for the ticket/Issue workflow. If the user requests setup only, complete the setup and checks here; do not create a feature ticket or Issue.

## Start here for any coding agent

Run `git submodule update --init --recursive` from the project root to load the pinned standards. Run `node foundation/scripts/setup-bmad.mjs` to install or check the project copies of the shared UX, Product Owner, and Build overrides. Open [AGENTS.md](AGENTS.md#read-before-starting) and follow the matching route for your task. If your tool needs a prompt to load repository instructions, use: “Read `AGENTS.md` from the project root. Open the listed files for this task before making changes.”

## Current starter state

- `.agents/skills/`, `_bmad/`, `_bmad/custom/`, ticket scripts in `scripts/`, templates, and standards documents remain.
- `package.json` provides ticket commands, `plan:issues`, and `npm test` for script tests. There is no application source or workspace, and no `dev`, `build`, `typecheck`, `format:check`, or `test:e2e` command.
- [docs/PRD.md](docs/PRD.md) still describes the former insurance application. Rewrite it for the new application's scope before use.
- `_bmad/config.toml` still contains the former project name and is installer-managed. Change setup answers through BMad setup; inspect `_bmad/custom/` and the active initiative as well.
- `FR` remains the feature ID prefix in documents, skill references, scripts, tests, and Issue templates. Changing it requires a coordinated update.
- GitHub Actions under `.github/workflows/` are disabled with `if: false`. `ticket-check.yml` still references Postgres/pgvector, `apps/api`, and checks for the former application. CI and auto-merge are not ready.
- `docs/backlog/`, `docs/tickets/`, `docs/implementation-plan/`, and `design/` may not exist yet. Create them when work requires them.

Before using the workflow in a new repository, check for Node.js/npm for scripts, `gh` authenticated to the **correct target repository** for Issues and PRs, `codex` for `plan:issues`, and `uv` for BMad setup. Check `git remote -v`, `gh repo view`, and `npm run` before commands that change GitHub state. Browser E2E needs a browser and a test environment for the actual application. Record missing tools or environments as setup work instead of reporting the flow ready.

## How AI agents should start a new project

1. **Inspect before asking:** Read `AGENTS.md`, this README, `docs/TICKETING.md`, `package.json`, `_bmad/custom/`, `.agents/skills/bmad/references/do-feature.md`, and `.github/workflows/`. Inspect the relevant branch, worktree, remote, existing Issues/PRs, and file structure. Do not treat former project documents as new requirements.
2. **State what is known and undecided:** Use the questions below only when the user's instructions and repository do not supply an answer. Ask a short, prioritized set and propose defaults that preserve the existing flow. The user decides open points; the agent edits files and checks consistency.
3. **Configure from actual decisions:** Update documents, skill overrides, scripts, templates, and application setup together. Change project-specific parts while keeping ticket/UX PR merge → Issue → implementation PR unless the user requests another sequence.
4. **Verify before handoff:** Run existing checks, verify referenced paths and commands, and check the feature prefix across scripts, tests, and templates. Keep GitHub workflows disabled until tested in the new repository. Report completed setup and outstanding decisions or external systems.

### Questions to resolve with the user

Ask only when the repository or prior instructions do not answer them. Group questions around the current work. If the stack is undecided, suggest suitable options with reasons; do not default to the former stack.

| Area | Question | Used in |
| --- | --- | --- |
| Goal and users | What is the application called, what problem does it solve, who uses it, what is the first feature, and what is out of scope? | PRD, BMad project name, first ticket |
| Data and safety boundaries | What data is accepted? Is any data real or sensitive? Who may access or change it? Which actions require human approval or must not be taken by AI? | PRD, tickets, tests, architecture |
| Measurable outcomes | Which behaviors or measures define MVP acceptance? Are there accessibility, performance, audit, or regulatory requirements? | PRD, acceptance criteria, testing standard |
| Systems and integrations | Is this a web, mobile, API, or agent application? Which existing systems, databases, providers, or deployment constraints apply? | ADR, coding/API docs, app structure, CI |
| Work conventions | Keep `FR` or use another prefix? What are the default branch, naming convention, and GitHub repository? | Scripts, tests, docs, templates, workflows |
| GitHub delivery | Keep the current Issues, PRs, and labels? Who reviews, which checks are required, and should auto-merge or auto-close be enabled? | Issue/PR templates, branch rules, Actions |
| UX | Is UI needed? Which brand, design system, languages, target devices, and usability constraints apply? | Design standards, UX handoff, browser checks |
| Running and testing | Which runtime and environment must work? What are the actual install/run commands? Which external services or test environments are available? | Package scripts, testing standard, CI |

#### Questions for project standards

Read answers already present in the PRD, code, package/config files, and ADR first. Ask only about choices that affect the approach or product behavior. When technical details are unspecified, propose suitable options, choose a reasonable default, and record it in the relevant document.

| Document | Ask when undecided | Agent can inspect and define |
| --- | --- | --- |
| [CODING_STANDARDS.md](docs/CODING_STANDARDS.md) | Are any language/framework, runtime, package manager, repository structure, or dependencies required by the organization? Are there license, deployment, or AI-in-code restrictions? | Inspect the existing setup; establish formatter/linter, module boundaries, naming, and runnable `format:check`, `typecheck`, and `build` commands. Record hard-to-reverse choices in the ADR. |
| [API_DEVELOPMENT.md](docs/API_DEVELOPMENT.md) | Is an API needed, and who calls it? What authentication and authorization apply? Where is data stored, which systems are connected, and which actions have real or non-repeatable effects? Must an existing API contract or version be supported? | If there is an API, define schema, validation, error shape, logging, migrations/test data, idempotency, and environment variables from agreed requirements. Record routes and commands after implementation. Otherwise mark this not applicable. |
| [DESIGN_STANDARD.md](docs/DESIGN_STANDARD.md), [UX_THEME_FOUNDATION.md](docs/UX_THEME_FOUNDATION.md), and [VISUAL_UX_CONSTRAINTS.md](docs/VISUAL_UX_CONSTRAINTS.md) | Is UI needed? Which devices do users primarily use? Are there brand assets, a design system, languages, accessibility targets, or visual and interaction constraints? | If UI is needed, configure the project's theme before its first handoff. Define the page map, loading/empty/error/success states, responsive behavior, and browser-viewable mockups from the ticket/UX handoff; check links and previews. Otherwise mark UI guidance not applicable. |
| [TESTING_STANDARD.md](docs/TESTING_STANDARD.md) | Which test environments, test data, and external services are available? What criteria or risks need specific proof? | Choose unit/integration/API/browser checks for actual behavior, prepare safe fixtures, and add commands and reports when an application exists. |

If a decision affecting requirements, data boundaries, the target branch/repository, or automation remains unknown, record the question and continue independent work. Do not invent requirements or change GitHub state based on a guess. Do not request passwords or secrets in chat; name the required secret and where it must be configured.

The default is this repository's GitHub ticket/UX PR → Issue → implementation PR sequence and `FR` prefix. If the user will not use GitHub or wants another sequence, redesign and verify the workflow before using the existing scripts.

## Adapt the repository in order

### 1. Configure BMad and product scope

- Use BMad `setup` to change installation answers such as `project_name`. `_bmad/config.toml` is installer-managed; durable team overrides belong in `_bmad/custom/`. Check whether `_bmad/custom/config.user.toml` still points to the former active initiative.
- Rewrite [docs/PRD.md](docs/PRD.md) with the new application's goal, users, scope, cross-feature constraints, data/authorization/approval boundaries, and success criteria. Remove links to old tickets that no longer exist.
- Use the foundation bootstrap for `_bmad/custom/bmad-agent-po.toml`, `bmad-ux.toml`, and `bmad-build.toml`. If a new pin introduces differences, review the comparison commands printed by setup before adopting the updated copies. Record project paths, commands, and safety rules in the project guides and `_bmad/custom/facilitate-templates/` where applicable.
- Use [docs/ADR.md](docs/ADR.md) as the decision register. Record only chosen architecture in `docs/adr/` and link dependent tickets to it. Do not carry over the former stack or rationale by default.

**Done when:** The project name is correct; the active initiative points to new work or is cleared; the PRD has no former insurance requirements; active overrides describe the new application; and unresolved decisions are explicit.

### 2. Confirm ticket workflow and feature IDs

- Read [docs/TICKETING.md](docs/TICKETING.md) and [docs/TICKET_TEMPLATE.md](docs/TICKET_TEMPLATE.md). Set backlog, ticket, Issue, label, dependency, Definition of Done, and branch rules for the new repository.
- Keep `FR` if it still fits. If changing it, search the repository for `FR`, `fr-`, and `FR-`, especially `scripts/ticket-workflow.mjs` (`featureId`), `scripts/reset-ticket-workflow.mjs` (ID validation), script tests, `AGENTS.md`, `docs/`, `.github/ISSUE_TEMPLATE/`, `_bmad/custom/`, `.agents/skills/bmad/references/do-feature.md`, and example paths and branches such as `implement/fr-...`. Update them together and run tests; changing documentation alone is insufficient.
- Inspect the GitHub repository, default branch, labels, Issue form, PR template, and hard-coded values such as `main`, `codex/main-backup`, `test/**`, `LEGACY`, and `LAGECY` before commands that create or edit an Issue.
- For new tickets, create `docs/backlog/README.md` to record build order. Files in `docs/backlog/` and `docs/tickets/` hold requirements; GitHub Issues are synchronized copies and delivery trackers.

**Done when:** One ID resolves from ticket → Issue → plan → implementation branch; scripts, tests, and templates follow the same rules; and the target repository has been checked.

### 3. Prepare the application and runnable standards

- Create source and choose workspaces/runtime for the new application. Update `package.json` and its lockfile so `npm test` still checks ticket scripts, and add commands the application actually needs, such as `dev`, `typecheck`, `format:check`, `build`, and `test:e2e`. Do not document or gate CI on commands before they run.
- Configure [coding standards](docs/CODING_STANDARDS.md), the [project testing guide](docs/TESTING_STANDARD.md), and [API development](docs/API_DEVELOPMENT.md) for the actual stack, fixtures, and commands. Follow the [shared testing standard](foundation/docs/TESTING_STANDARD.md) for coverage and evidence.
- If the application has UI, configure its theme in [docs/UX_THEME_FOUNDATION.md](docs/UX_THEME_FOUNDATION.md). Apply the [shared design standard](foundation/docs/DESIGN_STANDARD.md) and [visual and UX constraints](foundation/docs/VISUAL_UX_CONSTRAINTS.md) to its brand and platform. Keep the `DESIGN.md`, `EXPERIENCE.md`, and browser-viewable HTML mockup handoff when using this flow. Choose theme values for the new project instead of carrying over the former theme by default.
- Check [AGENTS.md](AGENTS.md) and `.agents/skills/bmad/references/do-feature.md` for paths, commands, stack, and application-specific rules while preserving the delivery sequence.

**Done when:** Before the first implementation PR, developers can run the application and the checks named in docs and tickets, and browser E2E produces the required report. The first ticket/UX handoff can precede application source; scaffolding may be part of the first implementation.

### 4. Enable GitHub automation after checks are ready

- Inspect `.github/workflows/ticket-check.yml`, `ticket-issue-sync.yml`, `ticket-requirement-automerge.yml`, and `ticket-drift.yml`, plus `.github/ISSUE_TEMPLATE/` and `.github/pull_request_template.md`.
- Replace services, environment, migrations, workspaces, application tests, browser E2E, artifact paths, branch filters, permissions, labels, and GitHub tokens for the new repository. In particular, remove stale Postgres/pgvector and `apps/api` assumptions from `ticket-check.yml`.
- Run script tests and application checks locally. Enable `ticket-check.yml` in a controlled test branch/repository and inspect a real PR result before setting required checks and branch protection. Test Issue sync on a test ticket/Issue before general use. Enable auto-merge/auto-close only after confirming behavior and the user's decision, then update documentation describing automation status.

**Done when:** Required checks pass on a real PR; ticket/Issue links work in both directions; merge and Issue states match the agreed flow; and no job references services or commands from the former application.

## Feature delivery after setup

1. Have `bmad-agent-po` write the backlog/ticket from the PRD using [docs/TICKET_TEMPLATE.md](docs/TICKET_TEMPLATE.md), including acceptance criteria, dependencies, and data/authorization boundaries.
2. For UI work, have `bmad-ux` produce `DESIGN.md`, `EXPERIENCE.md`, and browser-viewable mockups, then link them from the ticket.
3. Open **one ticket/UX PR** with `Issue: Pending` and merge it before Issue creation. While Issue automation is disabled, run `npm run ticket:create -- docs/tickets/<file>.md` to create or reuse the Issue. The command writes the Issue number to the local ticket but does not commit or push it; return the link change to the default branch under its branch rules. When automation is enabled, wait for the workflow to create the Issue and update the ticket, or merge its link PR if it cannot edit the default branch directly. Check the reciprocal link before implementation.
4. Before coding, run `npm run ticket:preflight -- docs/tickets/<file>.md`. Read the ticket, Issue, and linked UX/ADR documents. Prepare a plan with `npm run plan:issues -- <issue-number>` or the plan template, then run `bmad-build`.
5. Run checks and browser E2E. Record verified and uncovered acceptance criteria. Open **one implementation PR** with the real Issue number. Check merge, checks, and Issue state before reporting completion. While automation is disabled, manage sync and Issue status as described in [docs/TICKETING.md](docs/TICKETING.md).

`bmad do fr-<number>` is a natural-language skill request, not a shell command. Use it when the ticket and Issue are ready. If the prefix changes, update the skill reference too. For a ticket with an active Issue, edit the local ticket first, then refresh that Issue with `npm run ticket:sync -- docs/tickets/<file>.md`.

## Readiness checks

**Before the first ticket/UX PR**

- [ ] The PRD, project name, data boundaries, and approvers describe the new application; the active initiative points to new work or is cleared.
- [ ] Prefix, ticket paths, Issue labels, branches, GitHub repository, and skill overrides agree.
- [ ] Ticket scripts run and `npm test` passes.

**Before the first implementation PR**

- [ ] The ticket/Issue link is on the default branch and `ticket:preflight` passes.
- [ ] Application scripts and documentation name commands that exist and pass.
- [ ] If the application has UI, the UX handoff and browser E2E can be viewed, run, and reported.

**Before enabling automation**

- [ ] GitHub Actions have been tested in the new repository; auto-merge/auto-close are enabled only as agreed.
- [ ] Required check names match jobs that actually run and pass on PRs.
- [ ] Remaining examples and links from the former project have been replaced or clearly marked as examples.
