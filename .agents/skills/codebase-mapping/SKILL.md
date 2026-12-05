---
name: codebase-mapping
description: Read manifests, workspaces, file sizes, and directory layout to map a monorepo (Express API, Next.js web, FastAPI service, Prisma, Flutter, Electron) and identify the largest or riskiest files. Activate when asked to map the repo or locate key/oversized files.
---

# Codebase Mapping

## Activation Criteria

- Asked to map this repository, inventory workspaces/packages/apps, or list the largest or riskiest files.

## Procedure

1. **Read Root & Workspace Manifests:** Inspect `package.json`, `tsconfig.json`, `services/ai/pyproject.toml`, `apps/desktop/package.json`, and `apps/mobile/pubspec.yaml`.
2. **Inventory Entry Points & Routes:** List `apps/api/src/routes/*.ts`, `apps/web/src/app/**/page.tsx`, `packages/*/src/index.ts`, and `packages/database/prisma/schema.prisma`.
3. **Measure File & Directory Sizes:** Identify oversized source files, large asset/cache directories (`node_modules`, `.next`, `build`, `.dart_tool`, `.venv`), and dense hubs.
4. **Report Concisely:** Summarize workspaces, runtime ports, dependency boundaries, and the top largest/highest-risk files with exact paths.
