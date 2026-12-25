# Dependency advisory evidence, 2026-12-25

## Before

Fetched base `6d52fe2455c89ba2b07c7dec96b5d7206ba05c1e` from `origin/help2day/main`. It resolves Better Auth 1.6.23 in the workspace and Daytona SDK 0.197.0 in the standalone plugin. The commands below ran from the repository root with Node 22.22.3, pnpm 9.15.9 via `corepack pnpm@9.15.9`, and OSV-Scanner 2.5.1. Installs used `CI=true` and a workspace-local pnpm store.

| Command | Exit | Result |
| --- | ---: | --- |
| `git fetch origin help2day/main` | 0 | Fetched the baseline SHA above. |
| `pnpm install --frozen-lockfile --ignore-scripts` | 0 | Installed all 33 workspace projects. |
| `pnpm --dir packages/plugins/sandbox-providers/daytona --ignore-workspace install --frozen-lockfile --ignore-scripts` | 0 | Installed from the standalone lockfile. |
| `pnpm audit --prod --audit-level high` | 1 | Workspace severity-filtered audit reported high and critical findings. |
| `pnpm audit --prod --audit-level high --json` | 1 | 234 findings across 44 packages, including 95 high and 5 critical. Includes 25 advisories for `tar` and 5 for `better-auth`. |
| `osv-scanner scan --lockfile pnpm-lock.yaml --format json` | 1 | 283 findings across 48 packages. Includes 25 on `tar` 6.2.1, 20 on `tar` 7.5.20, and 5 on `better-auth` 1.6.23. |
| `pnpm --dir packages/plugins/sandbox-providers/daytona --ignore-workspace audit --prod --audit-level high` | 1 | Standalone severity-filtered audit reported high and critical findings. |
| `pnpm --dir packages/plugins/sandbox-providers/daytona --ignore-workspace audit --prod --audit-level high --json` | 1 | 45 findings across 9 packages, including 33 high and 1 critical. Includes 20 advisories for `tar` and 1 for HTTP instrumentation. |
| `osv-scanner scan --lockfile packages/plugins/sandbox-providers/daytona/pnpm-lock.yaml --format json` | 1 | 45 findings across 9 packages. Includes 20 on `tar` 7.5.20 and GHSA-3v2p-hm54-8qcq on `@opentelemetry/instrumentation-http` 0.219.0. |
| `pnpm why tar --prod -r` | 0 | Production `tar` 6.2.1 via the SQLite peer of Drizzle. |
| `pnpm why tar -r` | 0 | Also finds development `tar` 7.5.20 via the CycloneDX SBOM toolchain. |
| `pnpm --dir packages/plugins/sandbox-providers/daytona run test` | 0 | 42 passed in 1 file. |
| `pnpm run preflight:workspace-links` | 0 | Prepared links before server tests. |

The five baseline Better Auth findings were GHSA-44jh-23m7-hpcf, GHSA-965c-763c-88jm, GHSA-q747-mqgr-4gh7, GHSA-q84f-53jg-9ppm, and GHSA-r4xp-prcw-77qf. Baseline tar findings included npm advisories 1251100 and 1251101.
