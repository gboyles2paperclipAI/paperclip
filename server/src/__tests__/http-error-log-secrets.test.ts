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
const MASK = "[REDACTED]";
const ID = "741e6402-6654-478b-b4e7-749fd4f0673a";
const CREATE = `/api/companies/${ID}/secrets`;
const AGENT = `/api/agents/${ID}`;

vi.mock("../services/index.js", () => ({
  secretService: () => ({
    create: fail,
    getById: () => ({ companyId: ID, scope: "company", status: "active" }),
    rotate: fail,
    createCurrentUserSecretValue: fail,
  }),
  logActivity: vi.fn(),
}));
vi.mock("../telemetry.js", () => ({ getTelemetryClient: () => null }));

function fail(): never {
  throw new Error("simulated service failure");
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
  app.post("/api/cli-auth/challenges/:id/approve", fail);
  app.post("/api/SeCrEt-check", (_req, res) => res.sendStatus(200));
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

async function logRequest(method: "post" | "patch", url: string, body: object, status: number) {
  const tag = `logCase=${++requestId}`;
  const taggedUrl = `${url}${url.includes("?") ? "&" : "?"}${tag}`;
  await request(app)[method](taggedUrl).send(body).expect(status);
  const messageSuffix = `${tag} ${status}`;
  const props = records.find((record) => String(record.msg).includes(messageSuffix));
  expect(props).toBeDefined();
  logger.flush();
  const line = await vi.waitFor(async () => {
    const contents = await readFile(path.join(logDir, "server.log"), "utf8");
    const match = contents.split("\n").find((entry) => entry.includes(messageSuffix));
    if (!match) throw new Error(`No log line for ${taggedUrl}`);
    return match;
  }, { timeout: 5_000 });
  expect.soft(JSON.stringify(props)).not.toContain(SENTINEL);
  expect.soft(line).not.toContain(SENTINEL);
  return props!;
}

describe("HTTP error log redaction", () => {
  it("T1 omits the failed secret create body with an error context and keeps query metadata", async () => {
    const props = await logRequest("post", `${CREATE}?q=keep&password=example-query-value`, {
      name: "test secret",
      value: SENTINEL,
    }, 500);
    expect(props).toHaveProperty("errorContext");
    expect(props).not.toHaveProperty("reqBody");
    expect(props.reqParams).toEqual({});
    expect(props.reqQuery).toMatchObject({ q: "keep", password: MASK });
  });

  it("T2 omits the failed secret create body on validation errors without an error context", async () => {
    const props = await logRequest("post", CREATE, { value: SENTINEL }, 400);
    expect(props).not.toHaveProperty("errorContext");
    expect(props).not.toHaveProperty("reqBody");
    expect(props.reqParams).toEqual({ companyId: ID });
  });

  it("T3 omits the failed secret rotation body", async () => {
    const props = await logRequest("post", `/api/secrets/${ID}/rotate`, { value: SENTINEL }, 500);
    expect(props).not.toHaveProperty("reqBody");
  });

  it("T4 masks a plain agent env binding while keeping its type", async () => {
    const props = await logRequest("patch", AGENT, {
      adapterConfig: { env: { FOO: { type: "plain", value: SENTINEL } } },
    }, 500);
    expect(props.reqBody).toMatchObject({
      adapterConfig: { env: { FOO: { type: "plain", value: MASK } } },
    });
  });

  it("T5 masks a legacy agent env binding string", async () => {
    const props = await logRequest("patch", AGENT, {
      adapterConfig: { env: { FOO: SENTINEL } },
    }, 500);
    expect(props.reqBody).toMatchObject({ adapterConfig: { env: { FOO: MASK } } });
  });

  it("T6 still masks passwords and ignores 'secret' in the query for body omission", async () => {
    const props = await logRequest("post", "/api/diagnostics/1?label=secret", { password: SENTINEL }, 500);
    expect(props.reqBody).toEqual({ password: MASK });
  });

  it("T7 leaves secret reference IDs and user secret reference keys readable", async () => {
    const env = {
      FOO: { type: "secret_ref", secretId: ID },
      BAR: { type: "user_secret_ref", key: "example" },
    };
    const props = await logRequest("post", "/api/diagnostics/1", { env }, 500);
    expect(props.reqBody).toEqual({ env });
  });

  it("omits the body for a failed user secret create", async () => {
    const props = await logRequest("post", `/api/companies/${ID}/me/user-secrets`, {
      definitionKey: "example",
      value: SENTINEL,
    }, 500);
    expect(props).not.toHaveProperty("reqBody");
  });

  it("omits CLI authorization challenge bodies containing a credential token", async () => {
    const props = await logRequest("post", `/api/cli-auth/challenges/${ID}/approve`, { token: SENTINEL }, 500);
    expect(props).not.toHaveProperty("reqBody");
  });

  it("masks accepted environment, portability, join-request and case lease credential fields", async () => {
    const props = await logRequest("post", "/api/diagnostics/1", {
      envVars: { FOO: SENTINEL },
      secretValues: { example: SENTINEL },
      claimSecret: SENTINEL,
      leaseToken: ID,
      token: "ordinary-cursor",
    }, 500);
    expect(props.reqBody).toEqual({
      envVars: { FOO: MASK },
      secretValues: MASK,
      claimSecret: MASK,
      leaseToken: MASK,
      token: "ordinary-cursor",
    });
  });

  it("masks inline credentials in sandbox provider and gateway adapter config", async () => {
    const config = {
      apiKey: SENTINEL,
      bridgeAuthToken: SENTINEL,
      kubeconfig: SENTINEL,
      sshPrivateKey: SENTINEL,
      tokenId: SENTINEL,
      tokenSecret: SENTINEL,
    };
    const gateway = {
      token: SENTINEL,
      devicePrivateKeyPem: SENTINEL,
      headers: { "x-openclaw-auth": SENTINEL, "x-openclaw-token": SENTINEL },
    };
    const props = await logRequest("post", "/api/diagnostics/1", {
      config,
      adapterConfig: gateway,
      agentDefaultsPayload: gateway,
    }, 500);
    const maskedGateway = {
      token: MASK,
      devicePrivateKeyPem: MASK,
      headers: { "x-openclaw-auth": MASK, "x-openclaw-token": MASK },
    };
    expect(props.reqBody).toEqual({
      config: Object.fromEntries(Object.keys(config).map((key) => [key, MASK])),
      adapterConfig: maskedGateway,
      agentDefaultsPayload: maskedGateway,
    });
  });

  it("omits the body for a mixed-case secret segment on an unmatched path", async () => {
    const props = await logRequest("post", "/api/missing/SeCrEt-value", { value: SENTINEL }, 404);
    expect(props).not.toHaveProperty("reqBody");
  });

  it("omits the body for a successful secret request", async () => {
    const props = await logRequest("post", "/api/SeCrEt-check", { value: SENTINEL }, 200);
    expect(props).not.toHaveProperty("reqBody");
  });

  it("masks nested plain objects and case-insensitive env maps and keeps ordinary values", async () => {
    const props = await logRequest("post", "/api/diagnostics/1", {
      nested: [{ binding: { type: "plain", value: SENTINEL }, EnV: { FOO: SENTINEL } }],
      value: "ordinary",
    }, 500);
    expect(props.reqBody).toEqual({
      nested: [{ binding: { type: "plain", value: MASK }, EnV: { FOO: MASK } }],
      value: "ordinary",
    });
  });
});
