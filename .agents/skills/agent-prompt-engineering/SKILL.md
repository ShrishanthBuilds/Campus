---
name: agent-prompt-engineering
description: Write a precise, phased, checkable prompt so another AI agent can execute fixes safely with clear scope, constraints, and verification commands. Activate when asked to produce an agent prompt or handoff specification.
---

# Agent Prompt Engineering

## Activation Criteria

- Asked to write a structured, checkable prompt for an AI coding agent to implement fixes or upgrades safely.

## Guidelines

1. **Explicit Scope & Target Files:** Name exact file paths, routes, and symbols to modify; state what must not be touched.
2. **Phased, Checkable Steps:** Break work into numbered phases with concrete acceptance criteria per phase.
3. **Verification Gates:** Require running exact checks (`npm run verify:ci`, `npm run verify:ai`, `npm run build`) after edits and reporting observed results.
4. **Safety & Rollback Guardrails:** Forbid silent test skipping, hardcoded secrets, or bypassing RBAC/CSRF checks.
