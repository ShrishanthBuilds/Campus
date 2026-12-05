---
name: security-review-web-api
description: Audit web and API security across auth flows, sessions/cookies, CSRF, rate limiting, password hashing, webhook signatures, SSRF, upload handling, security headers, and secret scanning. Activate when asked for a security review of auth, upload, or API paths.
---

# Security Review (Web & API)

## Activation Criteria

- Asked to perform a security review of auth flows, upload paths, webhooks, or API middleware.

## Checklist

1. **Auth, Sessions & Hashing:** Check OAuth state/PKCE validation, scrypt/bcrypt async vs sync usage, opaque session cookie flags (`HttpOnly`, `SameSite`, `Secure`), and token expiry.
2. **CSRF & CORS:** Verify `Origin`/`Referer` and CSRF checks on cookie-authenticated state-changing endpoints; verify strict CORS allowlists.
3. **Rate Limiting & Brute-Force Protection:** Check login, password reset, OTP, WhatsApp linking, AI, and upload routes for per-IP/per-user rate limiting.
4. **Uploads & SSRF:** Verify Multer file size/MIME/extension checks, quarantine-before-accept lifecycle, path traversal prevention, and outbound URL validation.
5. **Webhooks & Headers:** Check webhook signature/secret verification, `Cache-Control: no-store` on auth endpoints, security headers, and absence of hardcoded secrets.
