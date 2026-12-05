---
name: dead-code-repo-hygiene
description: Find unused code (such as unreferenced error classes), committed caches/build artifacts, personal machine files, oversized skill folders, and overlapping docs. Activate when asked what in the repo should not be there or to clean up repo hygiene.
---

# Dead Code & Repo Hygiene

## Activation Criteria

- Asked to audit repository cleanliness, unused symbols, committed build/cache artifacts, or overlapping documentation.

## Procedure

1. **Unused Code Scan:** Search for exported classes/functions/types (e.g., `RateLimitedError` or orphaned helpers) with zero call sites across workspaces.
2. **Artifact & Machine-File Audit:** Check for committed `.next`, `dist`, `build`, `.dart_tool`, `.venv`, `.tsbuildinfo`, OS/IDE files, or local export archives.
3. **Skill & Doc Bloat Check:** Inspect `.agents/skills` and `docs/` for redundant, overlapping, or oversized entries that dilute agent focus.
4. **Report:** Separate safe-to-delete/gitignore items from code removals that require test verification.
