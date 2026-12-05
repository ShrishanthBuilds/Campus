---
name: test-gap-analysis
description: Map which apps and packages have automated tests (e.g. packages strong; web, mobile, desktop weak) and document what CI infrastructure (PostgreSQL, env vars) is required for DB and E2E tests to run. Activate when assessing test coverage gaps.
---

# Test-Gap Analysis

## Activation Criteria

- Asked to analyze test coverage across the monorepo or determine what CI needs to run full tests.

## Procedure

1. **Inventory Test Suites:** Locate all `*.test.ts`, `*.db.test.ts`, `tests/*.py`, and Flutter/UI tests across `apps/*`, `packages/*`, and `services/ai`.
2. **Identify Skipped / Gated Suites:** Note tests skipped without PostgreSQL (`test:db`) or external credentials.
3. **Map Coverage Gaps:** Highlight surfaces with missing or thin coverage (e.g., `apps/web`, `apps/mobile`, `apps/desktop`, E2E auth/upload/RBAC flows).
4. **Specify CI Requirements:** State exact services (PostgreSQL, Redis/storage if any, Python venv) and commands needed to run every suite.
