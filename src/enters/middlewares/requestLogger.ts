import fp from "fastify-plugin";
import type { FastifyInstance, FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import crypto from "node:crypto";
import path from "node:path";
import { appLogger } from "../../utils/logger";
import { runWithRequestContext, setUserId } from "../requestContext";

type RequestLoggerOptions = {
  logDir: string;
  maxBodyChars: number;
  maxQueryChars: number;
  maxParamsChars: number;
  maxHeadersChars: number;
  maxErrorStackChars: number;
};

declare module "fastify" {
  interface FastifyRequest {
    __reqLogStartAt?: number;
    reqId?: string;
  }
}

function today(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
}

function getClientIp(req: FastifyRequest): string | undefined {
  const ip = (req as { ip?: string }).ip;
  if (ip) return ip;
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string") return xff.split(",")[0]?.trim();
  return (req.raw.socket as { remoteAddress?: string })?.remoteAddress;
}

function getRequestId(req: FastifyRequest): string {
  const rid = (req as { reqId?: string }).reqId;
  if (rid) return String(rid);
  const id = (req as { id?: string | number }).id;
  if (id != null) return String(id);
  return crypto.randomUUID();
}

function buildBaseLog(
  req: FastifyRequest,
  reply: FastifyReply,
  opts: RequestLoggerOptions
): Record<string, unknown> {
  const ip = getClientIp(req);
  const method = req.method;
  const url = req.url;
  const ua = req.headers["user-agent"];
  const referer = req.headers["referer"] || req.headers["referrer"];

  const authUser = (req as { authUser?: Record<string, unknown> }).authUser;
  const user = authUser
    ? {
        sub: authUser.sub,
        email: authUser.email,
        userType: authUser.userType,
        landlordId: authUser.landlordId
      }
    : undefined;

  const paramsStr = appLogger.safeJsonStringify(req.params ?? {});
  const queryStr = appLogger.safeJsonStringify(req.query ?? {});

  const bodyObj = appLogger.redactBody((req as { body?: unknown }).body);
  const bodyStr = appLogger.safeJsonStringify(bodyObj);

  const headersObj = appLogger.redactHeaders(req.headers as Record<string, unknown>);
  const headersStr = appLogger.safeJsonStringify(headersObj);

  const params = appLogger.truncate(paramsStr, opts.maxParamsChars);
  const query = appLogger.truncate(queryStr, opts.maxQueryChars);
  const body = appLogger.truncate(bodyStr, opts.maxBodyChars);
  const headers = appLogger.truncate(headersStr, opts.maxHeadersChars);

  return {
    ts: new Date().toISOString(),
    reqId: getRequestId(req),
    ip,
    method,
    url,
    ua,
    referer,
    statusCode: reply.statusCode,
    user,
    params: params.text,
    paramsTruncated: params.truncated,
    query: query.text,
    queryTruncated: query.truncated,
    body: body.text,
    bodyTruncated: body.truncated,
    headers: headers.text,
    headersTruncated: headers.truncated
  };
}

const requestLoggerPlugin: FastifyPluginAsync<Partial<RequestLoggerOptions>> = async (
  app: FastifyInstance,
  options
) => {
  const logDir = options.logDir || process.env.LOG_DIR || path.join(process.cwd(), "logs");
  const opts: RequestLoggerOptions = {
    logDir,
    maxBodyChars: Number(options.maxBodyChars ?? process.env.LOG_MAX_BODY_CHARS ?? 4000),
    maxQueryChars: Number(options.maxQueryChars ?? process.env.LOG_MAX_QUERY_CHARS ?? 2000),
    maxParamsChars: Number(options.maxParamsChars ?? process.env.LOG_MAX_PARAMS_CHARS ?? 2000),
    maxHeadersChars: Number(options.maxHeadersChars ?? process.env.LOG_MAX_HEADERS_CHARS ?? 4000),
    maxErrorStackChars: Number(options.maxErrorStackChars ?? process.env.LOG_MAX_ERROR_STACK_CHARS ?? 8000)
  };

  app.addHook("onRequest", (req, reply, done) => {
    const rid = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}`;
    (req as { reqId?: string }).reqId = rid;
    reply.header("x-request-id", rid);

    req.__reqLogStartAt = Date.now();

    runWithRequestContext({ reqId: rid, startedAt: req.__reqLogStartAt }, () => done());
  });

  app.addHook("preHandler", async (req) => {
    const uid = (req as { authUser?: { sub?: string } }).authUser?.sub;
    if (uid) setUserId(uid);
  });

  app.addHook("onResponse", async (req, reply) => {
    const started = req.__reqLogStartAt ?? Date.now();
    const durationMs = Date.now() - started;
    const base = buildBaseLog(req, reply, opts);
    const line = {
      ...base,
      durationMs,
      type: "request"
    };
    const file = path.join(opts.logDir, `access-${today()}.log`);
    appLogger.logAccess({ ...line, __file: file });
  });

  app.addHook("onError", async (req, reply, error) => {
    const started = req.__reqLogStartAt ?? Date.now();
    const durationMs = Date.now() - started;

    const base = buildBaseLog(req, reply, opts);
    const stack = appLogger.truncate(
      String((error as Error)?.stack || (error as Error)?.message || error),
      opts.maxErrorStackChars
    );

    const line = {
      ...base,
      durationMs,
      type: "error",
      error: {
        name: (error as Error)?.name,
        message: (error as Error)?.message,
        stack: stack.text,
        stackTruncated: stack.truncated
      }
    };
    const file = path.join(opts.logDir, `error-${today()}.log`);
    appLogger.logError({ ...line, __file: file });
  });
};

export default fp(requestLoggerPlugin, {
  name: "request-logger"
});
