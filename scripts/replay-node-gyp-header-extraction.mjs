import assert from "node:assert/strict";
import { createReadStream, realpathSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import test from "node:test";

const cyclonedxManifest = new URL(
  "../node_modules/@cyclonedx/cyclonedx-npm/package.json",
  import.meta.url,
);
const cyclonedxRequire = createRequire(realpathSync(cyclonedxManifest));
const libxmlRequire = createRequire(cyclonedxRequire.resolve("libxmljs2/package.json"));
const nodeGypRequire = createRequire(libxmlRequire.resolve("node-gyp/package.json"));
const tar = nodeGypRequire("tar");

test("node-gyp's tar extracts Node headers from a file and a download stream", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "node-gyp-header-replay-"));
  t.after(() => rm(temp, { recursive: true, force: true }));

  const source = join(temp, "source");
  const headers = "node-fixture/include/node";
  const archive = join(temp, "headers.tar.gz");
  const header = "#define SYNTHETIC_NODE_HEADER 1\n";
  await mkdir(join(source, headers), { recursive: true });
  await writeFile(join(source, headers, "node.h"), header);
  await writeFile(join(source, "node-fixture", "README"), "Ignored by node-gyp\n");
  await tar.create({ cwd: source, file: archive, gzip: true }, ["node-fixture"]);

  for (const mode of ["file", "stream"]) {
    await t.test(mode, async () => {
      const cwd = join(temp, mode);
      await mkdir(cwd);
      const options = {
        cwd,
        strip: 1,
        filter: (path) => path.endsWith(".h") || path.endsWith(".gypi"),
        onwarn: (code, message) => assert.fail(`${code}: ${message}`),
      };

      if (mode === "file") {
        await tar.extract({ ...options, file: archive });
      } else {
        const destination = await tar.extract(options);
        await pipeline(createReadStream(archive), destination);
      }

      assert.equal(await readFile(join(cwd, "include", "node", "node.h"), "utf8"), header);
      await assert.rejects(readFile(join(cwd, "README")), { code: "ENOENT" });
    });
  }
});
