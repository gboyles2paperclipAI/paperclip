import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Db } from "@paperclipai/db";
import { updateAgentSchema } from "@paperclipai/shared";
import express from "express";
import pino from "pino";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { validate } from "../middleware/validate.js";

const SENTINEL = "FAKEVAL-not-a-secret-7f3a";
const QUERY_SENTINEL = "FAKEVAL-query-436f";
const ERROR_SENTINEL = "FAKEVAL-error-262b";
const CLAIM_TOKEN = "FAKEVAL-claim-token-27f1";
const ID = "741e6402-6654-478b-b4e7-749fd4f0673a";
const CREATE = `/api/companies/${ID}/secrets`;
const AGENT = `/api/agents/${ID}`;

vi.mock("../services/index.js", () => ({
  accessService: vi.fn(),
  agentService: vi.fn(),
  boardAuthService: vi.fn(),
  secretService: () => ({
    create: fail,
    getById: () => ({ companyId: ID, scope: "company", status: "active" }),
    rotate: fail,
    createCurrentUserSecretValue: fail,
  }),
  logActivity: vi.fn(),
}));
vi.mock("../telemetry.js", () => ({ getTelemetryClient: () => null }));
vi.mock("../board-claim.js", () => ({
  claimBoardOwnership: fail,
  inspectBoardClaimChallenge: () => ({ status: "invalid" }),
}));

function fail(): never {
  throw Object.assign(new Error(`simulated service failure: ${ERROR_SENTINEL}`, {
    cause: new Error(ERROR_SENTINEL),
  }), { name: "DrizzleQueryError", params: [ERROR_SENTINEL] });
}

let logDir: string;
let transport: ReturnType<typeof pino.transport> | undefined;
let logger: pino.Logger;
const app = express();
const records: Array<Record<string, unknown>> = [];
let requestId = 0;

beforeAll(async () => {
  logDir = await mkdtemp(path.join(tmpdir(), "paperclip-http-redaction-"));
  vi.stubEnv("PAPERCLIP_LOG_DIR", logDir);
  vi.resetModules();
  const logging = await import("../middleware/logger.js");
  const { errorHandler } = await import("../middleware/error-handler.js");
  const { accessRoutes } = await import("../routes/access.js");
  const { secretRoutes } = await import("../routes/secrets.js");
  logger = logging.logger;
  const stream: ReturnType<typeof pino.transport> = Reflect.get(logger, pino.symbols.streamSym);
  transport = stream;
  const write = stream.write.bind(stream);
  vi.spyOn(stream, "write").mockImplementation((line) => {
    records.push(JSON.parse(line));
    return write(line);
  });

  app.use(logging.httpLogger);
  app.use(express.json());
  app.use((req, _res, next) => {
    req.actor = {
      type: "board",
      source: "session",
      userId: "test-user",
      companyIds: [ID],
      memberships: [{ companyId: ID, status: "active", membershipRole: "admin" }],
    } as typeof req.actor;
    next();
  });
  app.use("/api", secretRoutes({} as Db));
  app.patch("/api/agents/:id", validate(updateAgentSchema), fail);
  app.post("/api/diagnostics/:id", fail);
  app.post("/api/new-route/:id", (_req, res) => res.sendStatus(400));
  app.patch("/api/new-route/:id", fail);
  app.post("/api/cli-auth/challenges/:id/approve", fail);
  app.post("/api/SeCrEt-check", (_req, res) => res.sendStatus(200));
  app.use("/api", (req, _res, next) => {
    if (!req.get("x-test-board-session")) req.actor = { type: "none", source: "none" };
    next();
  }, accessRoutes({} as Db, {
    deploymentMode: "authenticated",
    deploymentExposure: "private",
    bindHost: "127.0.0.1",
    allowedHostnames: [],
  }));
  app.use((_req, res) => res.sendStatus(404));
  app.use(errorHandler);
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

async function logRequest(
  method: "get" | "post" | "patch", url: string, body: object | null, status: number, boardSession = false,
) {
  const id = ++requestId;
  const response = request(app)[method](url).set("x-test-header", SENTINEL);
  if (body) response.send(body);
  if (boardSession) response.set("x-test-board-session", "yes");
  await response.expect(status);
  const props = records.find((record) => (record.req as { id?: number })?.id === id);
  expect(props).toBeDefined();
  logger.flush();
  const line = await vi.waitFor(async () => {
    const contents = await readFile(path.join(logDir, "server.log"), "utf8");
    const match = contents.split("\n").find((entry) => entry.includes(`"id":${id},`));
    if (!match) throw new Error(`No log line for request ${id}`);
    return match;
  }, { timeout: 5_000 });
  const forbidden = [
    SENTINEL, SENTINEL.slice(0, 7), SENTINEL.slice(-8),
    createHash("sha256").update(SENTINEL).digest("hex"),
    QUERY_SENTINEL, ERROR_SENTINEL, CLAIM_TOKEN,
  ];
  const record = JSON.stringify(props);
  expect(forbidden.some((value) => record.includes(value) || line.includes(value)),
    "request log contains synthetic sensitive data").toBe(false);
  return props!;
}

function expectErrorRecord(
  record: Record<string, unknown>, method: string, route: string, status: number, type = "Error",
) {
  const { level, time, pid, hostname, ...fields } = record;
  expect(fields).toEqual({
    req: { id: requestId, method, url: route },
    res: { statusCode: status },
    errorContext: { type },
    msg: `${method} ${route} ${status}`,
  });
}

describe("HTTP error log redaction", () => {
  it("T1 logs only safe diagnostics when secret creation throws", async () => {
    const props = await logRequest("post", `${CREATE}?password=${QUERY_SENTINEL}`, {
      name: "test secret",
      value: SENTINEL,
    }, 500);
    expectErrorRecord(props, "POST", "/companies/:companyId/secrets", 500, "DrizzleQueryError");
  });

  it("T2 logs only safe diagnostics when secret creation fails validation", async () => {
    const props = await logRequest("post", CREATE, { value: SENTINEL }, 400);
    expectErrorRecord(props, "POST", "/companies/:companyId/secrets", 400);
  });

  it.each(["value", "clientSeCrEt", "renewalToKeN", "dbPaSsWoRd", "signingKeY"])(
    "keeps nested %s fields out of logs for rejected secret-create requests",
    async (key) => {
      const fixture = { [key]: SENTINEL };
      const props = await logRequest("post", CREATE, {
        ...fixture,
        nested: { entries: [fixture] },
      }, 400);
      expectErrorRecord(props, "POST", "/companies/:companyId/secrets", 400);
    },
  );

  it("T3 drops the body when secret rotation fails", async () => {
    const props = await logRequest("post", `/api/secrets/${ID}/rotate`, { value: SENTINEL }, 500);
    expect(props).not.toHaveProperty("reqBody");
  });

  it("T4 drops a plain agent env binding when its write fails", async () => {
    const props = await logRequest("patch", AGENT, {
      adapterConfig: { env: { FOO: { type: "plain", value: SENTINEL } } },
    }, 500);
    expectErrorRecord(props, "PATCH", "/api/agents/:id", 500, "DrizzleQueryError");
  });

  it("T5 drops a legacy agent env binding string when its write fails", async () => {
    const props = await logRequest("patch", AGENT, {
      adapterConfig: { env: { FOO: SENTINEL } },
    }, 500);
    expect(props).not.toHaveProperty("reqBody");
  });

  it("T6 drops password fields", async () => {
    const props = await logRequest("post", "/api/diagnostics/1", { password: SENTINEL }, 500);
    expect(props).not.toHaveProperty("reqBody");
  });

  it("T7 drops the body even when env bindings contain only secret references", async () => {
    const env = {
      FOO: { type: "secret_ref", secretId: ID },
      BAR: { type: "user_secret_ref", key: "example" },
    };
    const props = await logRequest("post", "/api/diagnostics/1", { env }, 500);
    expect(props).not.toHaveProperty("reqBody");
  });

  it("omits an invalid agent binding from validation error logs", async () => {
    const props = await logRequest("patch", AGENT, {
      adapterConfig: { env: { FOO: { type: "invalid-binding", value: SENTINEL } } },
    }, 400);
    expectErrorRecord(props, "PATCH", "/api/agents/:id", 400);
  });

  it("omits both credentials when an unauthenticated board claim is rejected", async () => {
    const props = await logRequest("post", `/api/board-claim/${CLAIM_TOKEN}/claim`, { code: SENTINEL }, 401);
    expectErrorRecord(props, "POST", "/board-claim/:token/claim", 401);
  });

  it("omits the board claim token and query code when a challenge is rejected", async () => {
    const props = await logRequest("get", `/api/board-claim/${CLAIM_TOKEN}?code=${QUERY_SENTINEL}`, null, 404);
    expectErrorRecord(props, "GET", "/board-claim/:token", 404);
  });

  it("omits both credentials when board-claim processing throws", async () => {
    const props = await logRequest("post", `/api/board-claim/${CLAIM_TOKEN}/claim`, { code: SENTINEL }, 500, true);
    expectErrorRecord(props, "POST", "/board-claim/:token/claim", 500, "DrizzleQueryError");
  });

  it.each([
    ["post", 400, "Error"],
    ["patch", 500, "DrizzleQueryError"],
  ] as const)("logs only allowlisted fields for a new route on %s %i", async (method, status, type) => {
    const props = await logRequest(method, `/api/new-route/${CLAIM_TOKEN}?value=${QUERY_SENTINEL}`, {
      opaque: SENTINEL,
    }, status);
    expectErrorRecord(props, method.toUpperCase(), "/api/new-route/:id", status, type);
  });

  it("uses a safe label for an unmatched path", async () => {
    const props = await logRequest("post", `/api/missing/${SENTINEL}?value=${QUERY_SENTINEL}`, { value: SENTINEL }, 404);
    expectErrorRecord(props, "POST", "(unmatched route)", 404);
  });

  it("preserves the success log without adding request data", async () => {
    const props = await logRequest("post", `/api/SeCrEt-check?password=${QUERY_SENTINEL}`, { value: SENTINEL }, 200);
    expect(props).not.toHaveProperty("reqBody");
    expect(props).toHaveProperty("responseTime");
    expect(props.msg).toBe("POST /api/SeCrEt-check 200");
  });
});
