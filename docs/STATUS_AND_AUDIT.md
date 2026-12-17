# SmartCampus AI — Status, Security & Audit Summary

> Historical point-in-time reports (`REMEDIATION_REPORT.md`, `LOGIC_AUDIT.md`,
> `SECURITY_AUDIT.md`, `PRODUCTION_READINESS.md`, `MANUAL_ACTIONS_REQUIRED.md`,
> and `INTEGRATION_STATUS.md`) have been archived under `docs/archive/`.

## Living Documentation Map

- **Architecture & Invariants:** `AGENTS.md`
- **Environment Variables:** `docs/ENVIRONMENT_VARIABLES.md`
- **Known Limitations:** `docs/KNOWN_LIMITATIONS.md`
- **Production Deployment:** `docs/PRODUCTION_DEPLOYMENT.md`
- **Owner Setup Guide:** `docs/OWNER_SETUP_GUIDE.md`
- **Test Coverage Matrix:** `docs/TEST_COVERAGE_MATRIX.md`
- **Archived Historical Reports & Context Notes:** `docs/archive/` (`PROJECT_REPORT.txt`, `PROJECT_CONTEXT_FOR_AI.txt`, `project.txt`, `skills.txt`)

## Recent Security & Reliability Hardening (2026-12-05)

- Postgres-backed rate limiting (`RateLimitBucket`, `429 RateLimitedError`) on `/auth/*` and `/auth/google/*`.
- Async `crypto.scrypt` password hashing in `packages/database/src/password-auth.ts` (preserving `scrypt$salt$hash` compatibility).
- Shared-secret `X-Internal-Token` authentication, HTTPS/SSRF validation, 25 MB payload cap, and threadpool execution on `services/ai`.
- JSON API and Next.js production security headers (`CSP`, `Permissions-Policy`, `Strict-Transport-Security`).
- Constant-time `timingSafeEqual` verification and non-dev fail-closed secret enforcement on `/webhooks/whatsapp`.
- Generic `202` registration response on existing email collisions.
