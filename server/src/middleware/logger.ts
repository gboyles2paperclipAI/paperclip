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

const UNREADABLE_ERROR = "[unreadable]";

function serializeError(value: unknown): { type: string; code?: string } | typeof UNREADABLE_ERROR {
  if (value === UNREADABLE_ERROR) return UNREADABLE_ERROR;
  const fallback = { type: "Error" };
  if (value === null || typeof value !== "object") return fallback;

  // Thrown values can have accessors or be proxies. Logging them must not throw.
  try {
    const type = ERROR_TYPES.get(Object.getPrototypeOf(value)) ?? fallback.type;
    const rawCode: unknown = Reflect.get(value, "code");
    const code = ERROR_CODES.find((knownCode) => knownCode === rawCode);
    return code === undefined ? { type } : { type, code };
  } catch {
    return UNREADABLE_ERROR;
  }
}

const errorSerializers = {
  err: serializeError,
  error: serializeError,
  providerErr: serializeError,
  cleanupError: serializeError,
};

function inspectErrorMessage(value: unknown) {
  // A getter or proxy can throw on message access. Discard the value even
  // when it is readable; only explicit log messages may reach the transport.
  if (value !== null && typeof value === "object") Reflect.get(value, "message");
}

export const logger = pino({
  level: "debug",
  redact: ["req.headers.authorization"],
  hooks: {
    logMethod(args, method) {
      const [value, message] = args;
      let errorField = "err";
      try {
        // Pino normally derives msg from the original error before serialization.
        if (value instanceof Error || types.isNativeError(value)) {
          inspectErrorMessage(value);
          args[0] = { err: value };
          if (message === undefined) args[1] = "Error logged";
        } else if (value !== null && typeof value === "object") {
          const fields = Object.keys(value);
          const firstErrorField = fields.find((field) => Object.hasOwn(errorSerializers, field));
          if (firstErrorField !== undefined) {
            // Snapshot error records before Pino reads any of their accessors.
            errorField = firstErrorField;
            const record = Object.fromEntries(fields.map((field) => {
              const isErrorField = Object.hasOwn(errorSerializers, field);
              if (isErrorField) errorField = field;
              const fieldValue: unknown = Reflect.get(value, field);
              if (isErrorField) inspectErrorMessage(fieldValue);
              return [field, fieldValue];
            }));
            args[0] = record;
            if (message === undefined && record.msg === undefined) args[1] = "Error logged";
          }
        }
        method.apply(this, args);
      } catch {
        // Pino also reads properties before invoking serializers. Never retry
        // with the original record, message, or exception.
        method.apply(this, [{ [errorField]: UNREADABLE_ERROR }, "Error logged"]);
      }
    },
  },
  serializers: errorSerializers,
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
