import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Request } from "express";
import fs from "node:fs";
import { types } from "node:util";
import { DrizzleQueryError } from "drizzle-orm";
import pino from "pino";
import { pinoHttp } from "pino-http";
import { readConfigFile } from "../config-file.js";
import { resolveDefaultLogsDir, resolveHomeAwarePath } from "../home-paths.js";
import { shouldSilenceHttpSuccessLog } from "./http-log-policy.js";
import type { ErrorContext } from "./error-handler.js";
import { HttpError } from "../errors.js";

function resolveServerLogDir(): string {
  const envOverride = process.env.PAPERCLIP_LOG_DIR?.trim();
  if (envOverride) return resolveHomeAwarePath(envOverride);

  const fileLogDir = readConfigFile()?.logging.logDir?.trim();
  if (fileLogDir) return resolveHomeAwarePath(fileLogDir);

  return resolveDefaultLogsDir();
}

const logDir = resolveServerLogDir();
fs.mkdirSync(logDir, { recursive: true });

const logFile = path.join(logDir, "server.log");

const sharedOpts = {
  translateTime: "SYS:HH:MM:ss",
  ignore: "pid,hostname",
  singleLine: true,
};

const ERROR_TYPES: ReadonlyMap<object, string> = new Map([
  [AggregateError.prototype, "AggregateError"],
  [DrizzleQueryError.prototype, "DrizzleQueryError"],
  [HttpError.prototype, "HttpError"],
  [RangeError.prototype, "RangeError"],
  [ReferenceError.prototype, "ReferenceError"],
  [SyntaxError.prototype, "SyntaxError"],
  [TypeError.prototype, "TypeError"],
]);

const ERROR_CODES = [
  "23505", // PostgreSQL unique_violation
  "EACCES",
  "ECONNREFUSED",
  "ECONNRESET",
  "EEXIST",
  "ENOENT",
  "ETIMEDOUT",
] as const;

function serializeError(value: unknown): { type: string; code?: string } {
  const fallback = { type: "Error" };
  if (value === null || typeof value !== "object") return fallback;

  // Thrown values can have accessors or be proxies. Logging them must not throw.
  try {
    const type = ERROR_TYPES.get(Object.getPrototypeOf(value)) ?? fallback.type;
    const rawCode: unknown = Reflect.get(value, "code");
    const code = ERROR_CODES.find((knownCode) => knownCode === rawCode);
    return code === undefined ? { type } : { type, code };
  } catch {
    return fallback;
  }
}

export const logger = pino({
  level: "debug",
  redact: ["req.headers.authorization"],
  hooks: {
    logMethod(args, method) {
      const [value, message] = args;
      try {
        // Pino normally derives msg from the original error before serialization.
        if (value instanceof Error || types.isNativeError(value)) {
          args[0] = { err: value };
          if (message === undefined) args[1] = "Error logged";
        } else if (message === undefined && value !== null && typeof value === "object" && "err" in value) {
          // Pass a snapshot so Pino does not re-read the record's accessors.
          const record = { ...value };
          args[0] = record;
          if (record.err && (!("msg" in record) || record.msg === undefined)) args[1] = "Error logged";
        }
      } catch {
        // The original value and the inspection error may both contain sensitive data.
        args = [{ err: null }, "Error logged"];
      }
      method.apply(this, args);
    },
  },
  serializers: {
    err: serializeError,
    error: serializeError,
    providerErr: serializeError,
    cleanupError: serializeError,
  },
}, pino.transport({
  targets: [
    {
      target: "pino-pretty",
      options: { ...sharedOpts, ignore: "pid,hostname,req,res,responseTime", colorize: true, destination: 1 },
      level: "info",
    },
    {
      target: "pino-pretty",
      options: { ...sharedOpts, colorize: false, destination: logFile, mkdir: true },
      level: "debug",
    },
  ],
}));

type HttpLogRequest = IncomingMessage &
  Partial<Pick<Request, "route">>;

const HTTP_ERROR_TYPES: ReadonlySet<string> = new Set([
  "DrizzleQueryError",
  "HttpError",
  "RangeError",
  "SyntaxError",
  "TypeError",
]);

function httpRouteLabel(req: HttpLogRequest): string {
  const path: unknown = req.route?.path;
  return typeof path === "string" ? path : "(unmatched route)";
}

function httpLogMessage(req: HttpLogRequest, res: ServerResponse): string {
  return `${req.method} ${httpRouteLabel(req)} ${res.statusCode}`;
}

function httpErrorLogObject(
  req: HttpLogRequest,
  res: ServerResponse & { __errorContext?: ErrorContext },
) {
  const name = res.__errorContext?.error.name;
  // The serializers supply only request ID, method, route template and status.
  return {
    req,
    res,
    errorContext: { type: name && HTTP_ERROR_TYPES.has(name) ? name : "Error" },
  };
}

export const httpLogger = pinoHttp<HttpLogRequest>({
  logger,
  // Serialize the request at completion, when Express has set the route template.
  quietResLogger: true,
  wrapSerializers: false,
  serializers: {
    req(req: HttpLogRequest) {
      return { id: req.id, method: req.method, url: httpRouteLabel(req) };
    },
    res(res: ServerResponse) {
      return { statusCode: res.statusCode };
    },
  },
  customLogLevel(_req, res, err) {
    if (shouldSilenceHttpSuccessLog(_req.method, _req.url, res.statusCode)) {
      return "silent";
    }
    if (err || res.statusCode >= 500) return "error";
    if (res.statusCode >= 400) return "warn";
    return "info";
  },
  customSuccessObject(req, res, { responseTime }) {
    // A direct 4xx response goes through Pino's success hook.
    return res.statusCode >= 400 ? httpErrorLogObject(req, res) : { req, res, responseTime };
  },
  customErrorObject: httpErrorLogObject,
  customSuccessMessage: httpLogMessage,
  customErrorMessage: httpLogMessage,
});
