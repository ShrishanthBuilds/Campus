---
name: static-analysis-triage
description: Triage mypy, ruff, eslint, and tsc findings to separate true runtime risks (such as nullable attribute dereferences causing 500s) from low-impact style noise. Activate when analyzing static analysis or typecheck output.
---

# Type & Static Analysis Triage

## Activation Criteria

- Asked to triage `mypy`, `ruff`, `eslint`, or `tsc` diagnostics and prioritize real runtime bugs.

## Procedure

1. **Run & Collect Diagnostics:** Capture full output from `tsc`, `eslint`, `mypy`, and `ruff`.
2. **Classify by Runtime Impact:**
   - **High (True Runtime Risk):** Nullable/Optional dereferences (e.g., `total_pages` being `None` causing `500`), unhandled exceptions, unvalidated external JSON, or incorrect async awaits.
   - **Medium (Maintainability / Correctness Drift):** Broad `except Exception`, implicit `any`, missing exhaustive switch guards.
   - **Low (Style / Noise):** Import ordering, formatting, unused local variables in non-critical scripts.
3. **Output:** List High-priority findings first with exact file path, line number, failure scenario, and minimal fix.
