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

## node-gyp compatibility exception

The revision after `55007771` keeps tar 8.2.1 on all other workspace
dependency edges and keeps Daytona's standalone lockfile. The override for
`node-gyp@11.5.0>tar` restores node-gyp's declared `^7.4.3` range, which
pnpm 9.15.4 resolves to tar 7.5.24. This optional edge is under
`@cyclonedx/cyclonedx-npm` to `libxmljs2`.

The OSV npm query reports 22 advisories for tar 7.5.24 and zero for
8.2.1. 18 findings from the previous workspace tar 7.5.21 baseline
still apply:

- GHSA-343g-5v7x-x325
- GHSA-3wwj-8j6r-q339
- GHSA-4pf9-5fpx-xmr6
- GHSA-5qxq-cgm8-6j7r
- GHSA-7c32-79xj-j3jp
- GHSA-9239-v992-p74f
- GHSA-9hmx-4f52-v64x
- GHSA-ffhw-4r4q-5cwv
- GHSA-gvrf-jx37-rjv5
- GHSA-hqgx-p3r3-2cfg
- GHSA-jmj2-9c5q-vw73
- GHSA-mhqm-9wj8-w7r4
- GHSA-mpg7-vg3p-wc3m
- GHSA-p96f-8xj2-g85p
- GHSA-qv2w-fc3h-pm27
- GHSA-rgjp-p5j7-w36x
- GHSA-wpwg-r92p-fjjh
- GHSA-xm6h-2993-3ch9

OSV reports 4 additional IDs for 7.5.24 compared with 7.5.21:

- GHSA-25mm-r35j-6hgm
- GHSA-6wwr-g865-f46r
- GHSA-72fp-85cc-g945
- GHSA-98v3-7xjr-fg83

On a source build with uncached headers, node-gyp uses tar's asynchronous
extraction for its downloaded header archive and for an explicitly supplied
local archive. The download is extracted before the checksum comparison.
Archive parsing and asynchronous extraction code covered by the findings is
therefore reachable if an untrusted archive reaches those inputs. The
header-path filter limits which entries are extracted and still leaves
tar's parser exposed to archive metadata. The sync-only finding
(GHSA-25mm-r35j-6hgm) does not apply to node-gyp's async calls. The
synthetic-header replay checks API compatibility in both extraction modes.
