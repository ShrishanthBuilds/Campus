---
name: docs-vs-code-reconciliation
description: Compare claims in project.txt, READMEs, AGENTS.md, and docs against actual code (model counts, implemented routes, rate limiters, known limitations). Activate when auditing documentation accuracy against implementation.
---

# Docs-vs-Code Reconciliation

## Activation Criteria

- Asked to verify whether `project.txt`, `README.md`, `AGENTS.md`, or `docs/` match the actual codebase.

## Procedure

1. **Count & Verify Entities:** Compare documented counts (Prisma models, API routes, Next.js pages, roles, AI providers) against `schema.prisma`, `apps/api/src/routes/`, and `apps/web/src/app/`.
2. **Verify Security & Feature Claims:** Cross-check claims (e.g., rate limiting, encryption, RBAC guards, WhatsApp webhook verification) against actual middleware and `KNOWN_LIMITATIONS`.
3. **Report Drift:** List every discrepancy with the exact doc location, what it claims, and what the code actually does.
