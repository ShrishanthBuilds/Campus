---
name: service-to-service-review
description: Audit trust boundaries between the Node Express API (apps/api) and the Python FastAPI AI service (services/ai), including internal auth tokens, payload limits, timeouts, and blocking I/O inside async handlers. Activate when reviewing internal service calls.
---

# Service-to-Service Review

## Activation Criteria

- Asked to check what happens if an internal service (`services/ai`) is called directly, or reviewing `apps/api` ↔ `services/ai` communication.

## Checklist

1. **Authentication & Network Boundary:** Verify whether `services/ai` requires a shared internal bearer/API secret (`X-Internal-Token` or similar) and rejects unauthenticated requests.
2. **Payload & Resource Limits:** Check max upload/document size, decompression/page limits, and request timeouts on both caller (`apps/api`) and callee (`services/ai`).
3. **Async Handler Safety:** Check FastAPI `async def` endpoints for blocking CPU/file/network calls (e.g. synchronous `pypdf`/`python-docx` parsing or blocking HTTP calls without threadpool offloading).
4. **Error Propagation & Redaction:** Ensure internal stack traces or provider keys never leak across the service boundary.
