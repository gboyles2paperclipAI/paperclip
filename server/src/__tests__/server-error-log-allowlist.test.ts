import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Db } from "@paperclipai/db";
import { DrizzleQueryError } from "drizzle-orm";
import express from "express";
import pino from "pino";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { StorageService } from "../storage/types.js";

const SYNTHETIC_CREDENTIAL = "SYNTHETIC-CRED-sk_test_0000000000000000";
const COMPANY_ID = "741e6402-6654-478b-b4e7-749fd4f0673a";
const attachment = { id: "attachment-1", companyId: COMPANY_ID, issueId: "issue-1", objectKey: "attachment" };

class UnrecognizedError extends Error {
  code = "23505";
  detail = SYNTHETIC_CREDENTIAL;
  params = [SYNTHETIC_CREDENTIAL];

  constructor() {
    super(`Database rejected a bound value: ${SYNTHETIC_CREDENTIAL}`);
  }
}

class ProviderError extends Error {
  code = 502;
  response = { body: SYNTHETIC_CREDENTIAL };

  constructor() {
    super(`Provider rejected a request: ${SYNTHETIC_CREDENTIAL}`);
  }
}

vi.mock("../services/index.js", () => ({
  accessService: () => ({}),
  agentService: () => ({}),
  companyService: () => ({}),
  companySkillService: () => ({}),
  documentService: () => ({}),
  documentAnnotationService: () => ({}),
  executionWorkspaceService: () => ({}),
  goalService: () => ({}),
  heartbeatService: () => ({}),
  issueApprovalService: () => ({}),
  issueRecoveryActionService: () => ({}),
  issueReferenceService: () => ({}),
  issueService: () => ({
    getAttachmentById: async () => attachment,
    getById: async () => ({ id: attachment.issueId, companyId: COMPANY_ID }),
    removeAttachment: async () => attachment,
  }),
  issueThreadInteractionService: () => ({}),
  logActivity: vi.fn(),
  projectService: () => ({}),
  routineService: () => ({}),
  workProductService: () => ({}),
}));

vi.mock("../adapters/index.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../adapters/index.js")>(),
  findActiveServerAdapter: () => ({
    getConfigSchema: async () => { throw new ProviderError(); },
  }),
}));

let logDir: string;
let transport: ReturnType<typeof pino.transport> | undefined;
let logger: pino.Logger;
const lines: string[] = [];

beforeAll(async () => {
  // Capture Pino's serialized line at the production transport boundary, as in
  // http-error-log-secrets.test.ts, and keep these fixtures out of log files.
  logDir = await mkdtemp(path.join(tmpdir(), "paperclip-server-error-logs-"));
  vi.stubEnv("PAPERCLIP_LOG_DIR", logDir);
  vi.resetModules();
  ({ logger } = await import("../middleware/logger.js"));
  const stream: ReturnType<typeof pino.transport> = Reflect.get(logger, pino.symbols.streamSym);
  transport = stream;
  vi.spyOn(stream, "write").mockImplementation((line) => {
    lines.push(line);
    return true;
  });
});

afterAll(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  if (transport) {
    const closed = once(transport, "close", { signal: AbortSignal.timeout(5_000) });
    transport.end();
    await closed;
  }
  if (logDir) await rm(logDir, { recursive: true, force: true });
});

function expectErrorLog(message: string, key: string, type: string, code?: string | number) {
  const line = lines.find((entry) => JSON.parse(entry).msg === message);
  if (!line) throw new Error(`Expected a log line for ${message}`);
  expect.soft(line.includes(SYNTHETIC_CREDENTIAL), "Log contains the synthetic credential").toBe(false);
  expect.soft(line.includes('"stack"'), "Log contains a stack").toBe(false);
  const error = JSON.parse(line)[key];
  expect.soft(error?.type).toBe(type);
  expect.soft(error?.code === code, "Log has the expected error code").toBe(true);
  expect(Object.keys(error ?? {}).sort()).toEqual(code === undefined ? ["type"] : ["code", "type"]);
}

describe("server logger error allowlist", () => {
  it("retains the database error type and string code under err", () => {
    const error = Object.assign(new DrizzleQueryError("insert", [SYNTHETIC_CREDENTIAL], new UnrecognizedError()), {
      code: "23505",
    });
    logger.warn({ err: error }, "database write failed");
    expectErrorLog("database write failed", "err", "DrizzleQueryError", "23505");
  });

  it.each(["error", "providerErr", "cleanupError"])("filters provider errors under %s", (key) => {
    const message = `provider operation failed (${key})`;
    logger.warn({ [key]: new ProviderError() }, message);
    expectErrorLog(message, key, "Error");
  });

  it.each([
    ["absent", undefined],
    ["non-scalar", { message: SYNTHETIC_CREDENTIAL }],
    ["arbitrary short string", SYNTHETIC_CREDENTIAL],
    ["unknown number", 12345],
    ["oversized", "x".repeat(128)],
  ])("omits a code that is %s", (kind, code) => {
    const message = `error with ${kind} code`;
    logger.warn({ err: Object.assign(new Error(SYNTHETIC_CREDENTIAL), { code }) }, message);
    expectErrorLog(message, "err", "Error");
  });

  it("drops an unrecognized constructor name from the transport line", () => {
    const message = "operation with an unknown error type";
    const error = new (class CallerSuppliedLabel extends Error {})();
    logger.warn({ err: error }, message);
    expectErrorLog(message, "err", "Error");
  });

  it.each([
    ["a direct Error", () => new TypeError(SYNTHETIC_CREDENTIAL)],
    ["an err field", () => ({ err: new TypeError(SYNTHETIC_CREDENTIAL) })],
  ] as const)("uses a fixed message when logging %s without a message", (_kind, makeInput) => {
    const start = lines.length;
    logger.error(makeInput());
    const written = lines.slice(start);
    expect(written).toHaveLength(1);
    expect(written[0]!.includes(SYNTHETIC_CREDENTIAL)).toBe(false);
    expect(JSON.parse(written[0]!)).toMatchObject({ msg: "Error logged", err: { type: "TypeError" } });
  });

  it.each([
    ["a throwing prototype trap", () => new Proxy(new Error(), {
      getPrototypeOf() { throw new Error(SYNTHETIC_CREDENTIAL); },
    })],
    ["a throwing err accessor", () => ({
      get err() { throw new Error(SYNTHETIC_CREDENTIAL); },
    })],
    ["a throwing msg accessor", () => ({
      err: new Error(SYNTHETIC_CREDENTIAL),
      get msg() { throw new Error(SYNTHETIC_CREDENTIAL); },
    })],
    ["an error-like value with a throwing message accessor", () => ({
      err: { get message() { throw new Error(SYNTHETIC_CREDENTIAL); } },
    })],
    ["a proxy with a throwing get trap", () => new Proxy({ err: new Error() }, {
      get() { throw new Error(SYNTHETIC_CREDENTIAL); },
    })],
  ] as const)("writes a safe fallback when inspecting %s", (_kind, makeInput) => {
    const start = lines.length;
    expect(() => logger.error(makeInput())).not.toThrow();
    const written = lines.slice(start);
    expect(written).toHaveLength(1);
    const [line] = written;
    expect(line!.includes(SYNTHETIC_CREDENTIAL)).toBe(false);
    expect(JSON.parse(line!)).toMatchObject({ level: 50, msg: "Error logged", err: "[unreadable]" });
  });

  it.each(["err", "error", "providerErr", "cleanupError"])(
    "writes a safe fallback for a throwing %s accessor with an explicit message",
    (key) => {
      const record = {
        requestId: SYNTHETIC_CREDENTIAL,
        get [key]() { throw new Error(SYNTHETIC_CREDENTIAL); },
      };
      const start = lines.length;
      expect(() => logger.warn(record, "provider operation failed")).not.toThrow();
      const written = lines.slice(start);
      expect(written).toHaveLength(1);
      expect(written[0]!.includes(SYNTHETIC_CREDENTIAL)).toBe(false);
      expect(JSON.parse(written[0]!)).toMatchObject({ level: 40, msg: "Error logged", [key]: "[unreadable]" });
    },
  );

  it("guards a Pino accessor read after argument inspection", () => {
    const record = {
      get method() { throw new Error(SYNTHETIC_CREDENTIAL); },
    };
    const start = lines.length;
    expect(() => logger.error(record, "operation failed")).not.toThrow();
    const written = lines.slice(start);
    expect(written).toHaveLength(1);
    expect(written[0]!.includes(SYNTHETIC_CREDENTIAL)).toBe(false);
    expect(JSON.parse(written[0]!)).toMatchObject({ level: 50, msg: "Error logged", err: "[unreadable]" });
  });

  it("reads the err field once and retains other log fields", () => {
    const err = vi.fn()
      .mockReturnValueOnce(new TypeError(SYNTHETIC_CREDENTIAL))
      .mockImplementation(() => { throw new Error(SYNTHETIC_CREDENTIAL); });
    const start = lines.length;
    logger.warn({ requestId: "request-1", get err() { return err(); } });
    expect(err).toHaveBeenCalledTimes(1);
    const written = lines.slice(start);
    expect(written).toHaveLength(1);
    expect(written[0]!.includes(SYNTHETIC_CREDENTIAL)).toBe(false);
    expect(JSON.parse(written[0]!)).toMatchObject({
      msg: "Error logged", err: { type: "TypeError" }, requestId: "request-1",
    });
  });

  it("serializes the error logged by the issue attachment deletion route", async () => {
    const { issueRoutes } = await import("../routes/issues.js");
    const { errorHandler } = await import("../middleware/error-handler.js");
    const storage: StorageService = {
      provider: "local_disk",
      putFile: vi.fn(),
      getObject: vi.fn(),
      headObject: vi.fn(),
      deleteObject: vi.fn().mockRejectedValue(new UnrecognizedError()),
    };
    const app = express();
    app.use((req, _res, next) => {
      req.actor = { type: "board", source: "local_implicit", userId: "test-user" };
      next();
    });
    app.use("/api", issueRoutes({} as Db, storage, { taskWatchdogEnqueueWakeup: null }));
    app.use(errorHandler);

    await request(app).delete(`/api/attachments/${attachment.id}`).timeout(5_000).expect(200, { ok: true });
    expectErrorLog("storage delete failed while removing attachment", "err", "Error", "23505");
  });

  it("serializes the error logged by the secrets service during adapter config normalization", async () => {
    const { secretService } = await import("../services/secrets.js");
    const config = { enabled: true };
    await expect(secretService({} as Db).normalizeAdapterConfigForPersistence(COMPANY_ID, config, {
      adapterType: "test-adapter",
    })).resolves.toEqual(config);
    expectErrorLog("adapter config schema unavailable while normalizing secret fields", "err", "Error");
  });
});
