# Dependency advisory evidence, 2026-12-25

Compared the live PR merge base `c2b6db1e554eca9a9a6d8513fca34bc74f21de3e`
(`help2day/main`) with the dependency lockfiles on reviewed head
`15f33d482237ce856487484ac2bcc113f84fdf4d`. Revision 2 keeps those exact
lockfiles and fixes the release test and Node engine declarations.

| Dependency | Live base | Candidate | Focused OSV result |
| --- | --- | --- | --- |
| Workspace Better Auth | 1.7.15 | 1.7.16 | GHSA-q747-mqgr-4gh7 cleared |
| Workspace tar | 7.5.21 | 8.2.1 | 19 findings to zero |
| Standalone Daytona SDK | 0.205.1 | 0.234.3 | The SDK upgrade moves the AWS and OpenTelemetry dependency stacks |
| Standalone Daytona tar | 7.5.22 | 8.2.1 | 23 findings to zero |
| Standalone Daytona HTTP instrumentation | 0.221.0 | 0.301.2 | GHSA-3v2p-hm54-8qcq cleared |

OSV-Scanner 2.5.1 ran `osv-scanner scan --lockfile <lockfile> --format json`
on the root lockfile and the standalone Daytona lockfile at both revisions.
All four scans returned 1 because residual advisories remain. Distinct
package/version/advisory findings fell from 239 to 219 in the workspace and
from 47 to 3 in Daytona. Every candidate package/advisory ID pair appeared in
the corresponding base scan. Daytona's remaining findings are on protobufjs
7.6.5 (GHSA-85hq-9rm8-3w8q and GHSA-vr58-973w-rrxh) and ws 8.21.3
(GHSA-37g9-w4hg-h9qr). Standalone `pnpm --ignore-workspace audit --prod
--audit-level high --json` also reported 47 to 3 findings and zero new
package/advisory ID pairs. Its candidate report includes one remaining high
finding.

## Compatibility and release validation

The workspace declares Node.js 22.15+ on 22.x or Node.js 24+. tar 8.2.1
requires Node 22+, and workspace development dependencies include ranges that
skip odd Node majors. Daytona's standalone package declares Node.js 22.15.0+
to match the locked OpenTelemetry packages. The generated publish manifest
preserves that requirement for npm consumers.

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` from the workspace root | Passed on base and candidate with Node 22.22.3 and pnpm 9.15.9 |
| `pnpm --ignore-workspace install --frozen-lockfile` from the Daytona directory | Passed on both under the same runtime |
| `pnpm run test:release-registry` | 117 passed. The focused override test failed on the old expectation and passed after updating the expected tar pin. The test compares the full override map and checks each entry in the lockfile. |
| `pnpm run test:package-integrity` | 6 passed |
| Pack manifest generation for Daytona | Preserved `engines.node` as `>=22.15.0` |
| Focused Better Auth, Better Auth integration, and auth session route tests | 28 passed on each revision at Node 22.15.0 |
| Standalone Daytona tests with the workspace-locked Vitest | 42 passed on each revision at Node 22.15.0 |
| `pnpm --dir packages/plugins/sandbox-providers/daytona typecheck` | Passed on the candidate |
| Server typecheck | Passed on the candidate at Node 22.22.3 |
| Installed Daytona tar API | Created and extracted a sample archive and verified its contents |

The previous required [Help2day PR Verify run](https://github.com/gboyles2paperclipAI/paperclip/actions/runs/51849600377)
stopped at the release-registry and immutable-package guard. The full build,
workspace typecheck, general tests, and serialized server tests must complete
in required CI after publication of revision 2.
