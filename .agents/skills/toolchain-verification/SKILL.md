---
name: toolchain-verification
description: Install and run the project's own checks (prettier, eslint, tsc, node:test, pytest, ruff, mypy) instead of guessing, separating real code bugs from environment/sandbox issues. Activate when asked to run every check or verify build/test health.
---

# Toolchain Verification

## Activation Criteria

- Asked to run project checks, verify CI readiness, or separate real code bugs from environment/sandbox failures.

## Procedure

1. **JS/TS Workspace Checks:** Run `npm run format:check`, `npm run lint`, `npm run typecheck:solution`, `npm test`, and `npm run build` from the repo root.
2. **Python AI Service Checks:** Run `npm run verify:ai` (`ruff`, `mypy`, `pytest` inside `services/ai`).
3. **Database-Backed Tests (when PostgreSQL is available):** Run `npm run test:db`.
4. **Classify Findings:**
   - **Code Defect:** Syntax, type, lint, or assertion failure in repository files.
   - **Environment / Sandbox Issue:** Missing PostgreSQL daemon, blocked Prisma binary download, missing `.env` variables, or offline network errors.
5. **Report Exact Output:** Quote observed pass/fail counts and exit codes; never guess unrun checks.
