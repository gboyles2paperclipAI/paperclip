# Dependency advisory evidence, 2026-12-25

Revision 3 compares the checked-in lockfiles with PR base
`c2b6db1e554eca9a9a6d8513fca34bc74f21de3e` (`help2day/main`).

| Lockfile | Base tar findings | Revision 3 tar findings | Base total | Revision 3 total |
| --- | ---: | ---: | ---: | ---: |
| Workspace | 19 | 0 | 239 | 219 |
| Standalone Daytona | 23 | 0 | 47 | 3 |

OSV-Scanner 2.5.1 ran `osv-scanner scan --lockfile <lockfile> --format json`
on each lockfile at base and at revision 3. All four runs exited 1 due to
residual advisories. Counts are distinct package/version/advisory triples.
Every candidate package/advisory pair also appears in its matching base scan.
Daytona's three findings are on protobufjs 7.6.5 (GHSA-85hq-9rm8-3w8q
and GHSA-vr58-973w-rrxh) and ws 8.21.3 (GHSA-37g9-w4hg-h9qr).

| Dependency | Base | Revision 3 | OSV result |
| --- | --- | --- | --- |
| Workspace Better Auth | 1.7.15 | 1.7.16 | GHSA-q747-mqgr-4gh7 cleared |
| Workspace tar | 7.5.21 | 8.2.1 | No tar findings |
| Standalone Daytona SDK | 0.205.1 | 0.234.3 | Moves the AWS and OpenTelemetry stacks |
| Standalone Daytona tar | 7.5.22 | 8.2.1 | No tar findings |
| Standalone Daytona HTTP instrumentation | 0.221.0 | 0.301.2 | GHSA-3v2p-hm54-8qcq cleared |

| Lockfile SHA-256 | Base | Revision 3 |
| --- | --- | --- |
| Workspace | `dd4d4157598fa4345a50f0ba4858f0de6fcd004a47df0f238422248fe0697d52` | `73236bb236c78db2978743addc054bd9ef9ff5ba8a962cbdc46c16fb4afd9272` |
| Standalone Daytona | `4bfb1ec2e30ce55a60d46a8b04c3e2c3f331e35520a7b8a916fbc0a3700adce7` | `e79c86de10ee23da3b8780f86b32f7830cbde0ade6a417903f38a6751922f68f` |

## Native SBOM build

Removing the node-gyp exception takes tar 7.5.24 out of the workspace lockfile.
The optional CycloneDX 6.0.0 dependency still builds libxmljs2 0.37.0 through
node-gyp 11.5.0, which now uses the workspace's tar 8.2.1 override. This clears
GHSA-98v3-7xjr-fg83 from that edge. The pnpm patch backports
[node-gyp 13.2.0's tar 8 download adapter](https://www.npmjs.com/package/node-gyp/v/13.2.0)
to keep the existing Node 22.15.0 minimum. The adapter feeds tar's async input
and drains the download so the checksum still covers the entire archive.

On Linux x64 in `node:22.15.0-bookworm`, the lockfile-resolved node-gyp ran
`rebuild --devdir=<empty-directory> --jobs=2 --verbose` in libxmljs2 with no
existing binary or cached headers. It downloaded the official headers and
SHASUMS256.txt (both HTTP 200), verified the archive checksum, compiled the
addon, and loaded it to parse `<bom/>`. The extraction replay passed for
both file and stream input.

## Validation

- Frozen installs with `--ignore-scripts` passed for the workspace and
  standalone Daytona with pnpm 9.15.4. The native build above exercised
  libxmljs2's source build separately.
- `pnpm run test:release-registry` passed 117 tests.
- `pnpm run test:package-integrity` passed 6 tests.
- [Help2day PR Verify run 52009203737](https://github.com/gboyles2paperclipAI/paperclip/actions/runs/52009203737)
  passed at preceding head `056eaa04e57481c221ac0479b040ce9945250124`.
  Revision 3 receives its own run on publication.
