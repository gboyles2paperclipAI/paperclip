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

## After

Route (b) for the standalone Daytona package. The fetched base moved its SDK range to `^0.197.0`. The updated range `^0.234.3` resolves to SDK 0.234.3, `tar` 8.2.1, and `@opentelemetry/instrumentation-http` 0.301.2. The server pins `better-auth` 1.7.16. The workspace also needs its own `tar@<8.2.1` override because its SQLite peer and SBOM toolchain carry independent tar dependencies. Both lockfiles resolve only tar 8.2.1. That release requires Node 22 or newer, and the verification used Node 22.22.3.

### Install and advisory checks

`$RESOLUTION` is the detached resolution worktree at the fetched base with the final manifest and regenerated lockfile changes. Both lockfiles started at the fetched base. Install and dependency resolution checks use the local pnpm store described above.

| Command | Exit | Result |
| --- | ---: | --- |
| `pnpm --dir "$RESOLUTION" install --lockfile-only --no-frozen-lockfile --ignore-scripts` | 0 | Regenerated the workspace lockfile with pnpm 9.15.9. |
| `pnpm --dir "$RESOLUTION/packages/plugins/sandbox-providers/daytona" --ignore-workspace install --lockfile-only --no-frozen-lockfile --ignore-scripts` | 0 | Regenerated the standalone lockfile with pnpm 9.15.9. |
| `pnpm --dir "$RESOLUTION" install --frozen-lockfile --ignore-scripts` | 0 | Workspace frozen install passed. |
| `pnpm --dir "$RESOLUTION/packages/plugins/sandbox-providers/daytona" --ignore-workspace install --frozen-lockfile --ignore-scripts` | 0 | Standalone frozen install passed. |
| `pnpm install --frozen-lockfile` from `$RESOLUTION` | 0 | Workspace install with lifecycle scripts passed. |
| `pnpm --ignore-workspace install --frozen-lockfile` from the candidate Daytona directory | 0 | Standalone install with lifecycle scripts passed. |
| `pnpm --dir "$RESOLUTION" audit --prod --audit-level high` | 1 | 75 high and 3 critical findings. Every reported advisory appeared on the base. |
| `pnpm --dir "$RESOLUTION" audit --prod --audit-level high --json` | 1 | 209 findings across 40 packages. |
| `osv-scanner scan --lockfile "$RESOLUTION/pnpm-lock.yaml" --format json` | 1 | 231 findings across 44 packages. Everything reported appeared on the base. |
| `pnpm --dir "$RESOLUTION/packages/plugins/sandbox-providers/daytona" --ignore-workspace audit --prod --audit-level high` | 0 | Zero high or critical findings. |
| `pnpm --dir "$RESOLUTION/packages/plugins/sandbox-providers/daytona" --ignore-workspace audit --prod --audit-level high --json` | 1 | Two `protobufjs` findings (one low, one moderate). In pnpm 9.15.9, JSON output exits 1 on any reported finding. |
| `osv-scanner scan --lockfile "$RESOLUTION/packages/plugins/sandbox-providers/daytona/pnpm-lock.yaml" --format json` | 1 | Two findings on `protobufjs` 7.6.5. Both appeared on the base. |

All four candidate reports have zero findings for `tar`, `better-auth`, and `@opentelemetry/instrumentation-http`. Both remaining Daytona findings are on `protobufjs` 7.6.5 (GHSA-85hq-9rm8-3w8q and GHSA-vr58-973w-rrxh). The tables compare pnpm advisory IDs and OSV advisory IDs at the scanned versions.

### Workspace findings by package

| Package | pnpm audit findings | OSV findings and versions | Also on base |
| --- | ---: | --- | --- |
| `@anthropic-ai/sdk` | 1 | 1 (`0.81.0`) | Yes, all rows |
| `@babel/core` | 0 | 1 (`7.29.0`) | Yes, all rows |
| `@hono/node-server` | 3 | 3 (`1.19.13`) | Yes, all rows |
| `@modelcontextprotocol/sdk` | 6 | 6 (`1.29.0`) | Yes, all rows |
| `@tootallnate/once` | 1 | 1 (`1.1.2`) | Yes, all rows |
| `@vitest/mocker` | 2 | 2 (`4.1.8`) | Yes, all rows |
| `baseline-browser-mapping` | 0 | 2 (`2.10.43`, `2.9.19`) | Yes, all rows |
| `body-parser` | 2 | 2 (`2.2.2`) | Yes, all rows |
| `brace-expansion` | 10 | 15 (`1.1.16`, `2.1.2`, `5.0.7`) | Yes, all rows |
| `browserslist` | 0 | 4 (`4.28.1`, `4.28.6`) | Yes, all rows |
| `cli` | 1 | 0 | Yes, all rows |
| `cross-spawn` | 3 | 3 (`7.0.6`) | Yes, all rows |
| `dompurify` | 7 | 7 (`3.4.12`) | Yes, all rows |
| `es-toolkit` | 1 | 1 (`1.49.0`) | Yes, all rows |
| `esbuild` | 1 | 2 (`0.18.20`, `0.27.7`) | Yes, all rows |
| `fast-copy` | 1 | 1 (`4.0.2`) | Yes, all rows |
| `fast-uri` | 11 | 11 (`3.1.2`) | Yes, all rows |
| `form-data` | 0 | 1 (`4.0.5`) | Yes, all rows |
| `glob` | 1 | 3 (`10.5.0`, `13.0.6`) | Yes, all rows |
| `hono` | 33 | 33 (`4.12.12`) | Yes, all rows |
| `http-cache-semantics` | 1 | 1 (`4.2.0`) | Yes, all rows |
| `i18next` | 1 | 1 (`26.3.1`) | Yes, all rows |
| `ip-address` | 9 | 14 (`10.1.0`, `10.2.0`) | Yes, all rows |
| `js-yaml` | 4 | 4 (`4.1.1`) | Yes, all rows |
| `katex` | 1 | 1 (`0.16.47`) | Yes, all rows |
| `mermaid` | 5 | 5 (`11.16.0`) | Yes, all rows |
| `minimatch` | 2 | 4 (`10.2.5`, `9.0.9`) | Yes, all rows |
| `multer` | 6 | 6 (`2.2.0`) | Yes, all rows |
| `nanoid` | 4 | 5 (`3.3.11`, `3.3.16`, `5.1.11`) | Yes, all rows |
| `parse5` | 1 | 2 (`7.3.0`, `8.0.0`) | Yes, all rows |
| `path-to-regexp` | 2 | 2 (`8.3.0`) | Yes, all rows |
| `postcss` | 4 | 5 (`8.5.19`, `8.5.6`) | Yes, all rows |
| `postcss-selector-parser` | 2 | 2 (`6.0.10`) | Yes, all rows |
| `proxy-addr` | 1 | 1 (`2.0.7`) | Yes, all rows |
| `qs` | 4 | 4 (`6.15.0`) | Yes, all rows |
| `react-router` | 11 | 11 (`7.16.0`) | Yes, all rows |
| `semver` | 1 | 2 (`6.3.1`, `7.8.5`) | Yes, all rows |
| `sharp` | 2 | 2 (`0.35.3`) | Yes, all rows |
| `source-map-js` | 1 | 1 (`1.2.1`) | Yes, all rows |
| `storybook` | 0 | 2 (`10.4.6`) | Yes, all rows |
| `undici` | 29 | 29 (`7.24.4`) | Yes, all rows |
| `vite` | 10 | 21 (`6.4.1`, `7.3.1`) | Yes, all rows |
| `vitest` | 1 | 1 (`4.1.8`) | Yes, all rows |
| `ws` | 3 | 4 (`8.19.0`, `8.21.0`) | Yes, all rows |
| `zod` | 1 | 2 (`3.25.76`, `4.4.3`) | Yes, all rows |

### Daytona findings by package

| Package | pnpm audit findings | OSV findings and versions | Also on base |
| --- | ---: | --- | --- |
| `protobufjs` | 2 | 2 (`7.6.5`) | Yes, all rows |

### Dependency resolution

Workspace commands ran from `$RESOLUTION`. Standalone commands ran from its Daytona directory.

| Command | Exit | Result |
| --- | ---: | --- |
| `pnpm why tar --prod -r` | 0 | Only `tar` 8.2.1 in the workspace production graph. |
| `pnpm why better-auth -r` | 0 | Only `better-auth` 1.7.16. |
| `pnpm why @opentelemetry/instrumentation-http -r` | 0 | No HTTP instrumentation dependency in the workspace. |
| `pnpm --ignore-workspace why tar --prod -r` | 0 | Only `tar` 8.2.1 via SDK 0.234.3. |
| `pnpm --ignore-workspace why better-auth -r` | 0 | No `better-auth` dependency in Daytona. |
| `pnpm --ignore-workspace why @opentelemetry/instrumentation-http -r` | 0 | Only HTTP instrumentation 0.301.2 via SDK 0.234.3. |
| `node .tmp/pc-deps-rev1-verify/tar-smoke.cjs .tmp/pc-deps-rev1-verify/resolution` | 0 | Created and extracted a sample archive using the installed CommonJS tar API. |

The resolver reported a Better Call Zod peer warning against the server's Zod 3 declaration. The Better Auth and Better Call dependency snapshots both use Zod 4.6.7.

### Typecheck and tests

| Command | Base exit | Candidate exit | Result |
| --- | ---: | ---: | --- |
| `pnpm --dir packages/plugins/sandbox-providers/daytona run typecheck` | — | 0 | Standalone typecheck passed. |
| `pnpm typecheck` | — | 0 | Workspace preflight and recursive typecheck passed. |
| `pnpm --dir packages/plugins/sandbox-providers/daytona run test` | 0 | 0 | 42 tests passed in 1 file on each revision. |
| `pnpm run preflight:workspace-links` | 0 | 0 | Prepared workspace links before each server run. |

The same command ran from the repository root of each revision, with a fresh short temporary directory and a separate JSON report. `$VERIFY` is the local verification directory, `$TMP_TEST` is the temporary directory, and `$REPORT` is the path for that revision's result.

```bash
"$VERIFY/host-gate" env -u DATABASE_URL -u PGPASSWORD -u PAPERCLIP_HOME -u CODEX_HOME \
  TMPDIR="$TMP_TEST" pnpm --filter @paperclipai/server exec vitest run \
  --reporter=json --outputFile="$REPORT"
```

The initial direct invocation of `/home/paperclipadmin/ai-collab/scripts/run-host-heavy-gate.sh` exited 1 when the sandbox blocked writes to the host lock directory. The fallback held the existing host lock through a read-only file descriptor with `flock -w 7200 -E 75 8` and invoked the same host gate with workspace-local logging. The baseline command's exit came from the gate log. A separate log-capture wrapper reported a shell error after that command completed.

| Server run | Exit | Files passed | Files failed | Tests passed | Tests failed | Tests skipped |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Base | 1 | 367 | 2 | 3,850 | 5 | 1 |
| Candidate | 1 | 367 | 2 | 3,850 | 5 | 1 |

| File | Test | Base | Candidate | Error on both |
| --- | --- | --- | --- | --- |
| `paperclip-skill-utils.test.ts` | paperclip skill utils documents artifact uploads in the installed Paperclip skill | Failed | Failed | `ENOENT` |
| `paperclip-skill-utils.test.ts` | paperclip skill utils keeps the create-issue-interaction-ui guide as a maintainer-only skill | Failed | Failed | `ENOENT` |
| `pi-local-execute.test.ts` | pi_local execute does not expose bin/ dirs from skills that are not injected | Failed | Failed | `EROFS` |
| `pi-local-execute.test.ts` | pi_local execute fails the run when Pi exhausts automatic retries despite exiting 0 | Failed | Failed | `EROFS` |
| `pi-local-execute.test.ts` | pi_local execute prepends installed skill bin/ dirs to the spawned Pi child PATH | Failed | Failed | `EROFS` |

The two skill tests look for files relative to the server test directory. The three Pi tests try to write session files in the sandbox’s read-only user directory. The candidate added zero failures.

The packaged release scanner and runtime smoke were outside this branch verification.
