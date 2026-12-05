---
name: refactor-upgrade-planning
description: Turn audit, security, and test findings into a prioritized, phased or week-by-week roadmap with concrete fixes and verification gates. Activate when asked to plan remediation or upgrades.
---

# Refactor & Upgrade Planning

## Activation Criteria

- Asked to turn audit findings into a prioritized, actionable implementation roadmap.

## Procedure

1. **Group by Severity & Blast Radius:**
   - **P0 (Critical Security / Runtime Crash):** Missing internal service auth, missing rate limiting, nullable 500s, RBAC bypasses.
   - **P1 (Reliability & Performance):** Sync hashing on event loop, blocking calls in FastAPI async handlers, missing DB test CI.
   - **P2 (Hygiene & Coverage):** Dead code removal, web/mobile/desktop tests, doc reconciliation.
2. **Sequence Phased Plan:** Order fixes so foundational security and contracts land before downstream refactors, with explicit verification commands per phase.
