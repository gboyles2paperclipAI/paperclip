import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Request } from "express";
import fs from "node:fs";
import pino from "pino";
import { pinoHttp } from "pino-http";
import { readConfigFile } from "../config-file.js";
import { resolveDefaultLogsDir, resolveHomeAwarePath } from "../home-paths.js";
import { shouldSilenceHttpSuccessLog } from "./http-log-policy.js";
import { redactSensitive } from "./redact-sensitive.js";
import type { ErrorContext } from "./error-handler.js";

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

export const logger = pino({
  level: "debug",
  redact: ["req.headers.authorization"],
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
  Partial<Pick<Request, "originalUrl" | "body" | "params" | "query" | "route">>;

export function buildHttpErrorLogProps(
  req: HttpLogRequest,
  res: ServerResponse & { __errorContext?: ErrorContext },
): Record<string, unknown> {
  if (res.statusCode < 400) return {};

  const [requestPath = ""] = (req.originalUrl ?? req.url ?? "").split("?", 1);
  const pathname = requestPath.toLowerCase();
  const omitBody = pathname.includes("secret") ||
    /^\/api\/cli-auth\/challenges\/[^/]+\/(approve|cancel)\/?$/.test(pathname);
  const ctx = res.__errorContext;
  if (ctx) {
    return {
      errorContext: ctx.error,
      ...(omitBody ? {} : { reqBody: redactSensitive(ctx.reqBody) }),
      reqParams: redactSensitive(ctx.reqParams),
      reqQuery: redactSensitive(ctx.reqQuery),
    };
  }

  const props: Record<string, unknown> = {};
  const { body, params, query } = req;
  if (!omitBody && body && typeof body === "object" && Object.keys(body).length > 0) {
    props.reqBody = redactSensitive(body);
  }
  if (params && typeof params === "object" && Object.keys(params).length > 0) {
    props.reqParams = redactSensitive(params);
  }
  if (query && typeof query === "object" && Object.keys(query).length > 0) {
    props.reqQuery = redactSensitive(query);
  }
  if (req.route?.path) {
    props.routePath = req.route.path;
  }
  return props;
}

export const httpLogger = pinoHttp({
  logger,
  customLogLevel(_req, res, err) {
    if (shouldSilenceHttpSuccessLog(_req.method, _req.url, res.statusCode)) {
      return "silent";
    }
    if (err || res.statusCode >= 500) return "error";
    if (res.statusCode >= 400) return "warn";
    return "info";
  },
  customSuccessMessage(req, res) {
    return `${req.method} ${req.url} ${res.statusCode}`;
  },
  customErrorMessage(req, res, err) {
    const ctx = (res as any).__errorContext;
    const errMsg = ctx?.error?.message || err?.message || (res as any).err?.message || "unknown error";
    return `${req.method} ${req.url} ${res.statusCode} — ${errMsg}`;
  },
  customProps: buildHttpErrorLogProps,
});
