import crypto from "node:crypto";
import { getRequestContext } from "../../enters/requestContext";
import {
  LogStorage,
  type LoggerEventType,
  type LoggerOptions,
  redactBody,
  redactHeaders,
  safeJsonStringify,
  truncate
} from "./core";

function getErrorStack(e: unknown): { name?: string; message?: string; stack?: string } {
  const err = e as { name?: string; message?: string; stack?: string };
  return {
    name: err?.name,
    message: err?.message ?? String(e),
    stack: err?.stack
  };
}

/**
 * 应用层日志 API：拼装字段、挂请求上下文，再交给 {@link LogStorage} 持久化。
 */
export class AppLogger {
  private readonly storage: LogStorage;

  constructor(opts: Partial<LoggerOptions> = {}) {
    this.storage = new LogStorage(opts);
  }

  newId(): string {
    return crypto.randomUUID();
  }

  logAccess(line: Record<string, unknown>) {
    this.storage.write("access", { ...line, type: "access" });
  }

  logError(line: Record<string, unknown>) {
    this.storage.write("error", { ...line, type: "error" });
  }

  logDbQuery(input: {
    reqId?: string;
    model?: string;
    action?: string;
    query: string;
    params?: string;
    durationMs?: number;
  }) {
    const ctx = getRequestContext();
    const q = truncate(String(input.query ?? ""), this.storage.opts.maxDbQueryChars);
    const p = truncate(String(input.params ?? ""), this.storage.opts.maxDbParamsChars);
    this.storage.write("db", {
      ts: new Date().toISOString(),
      type: "db",
      reqId: input.reqId ?? ctx?.reqId,
      userId: ctx?.userId,
      model: input.model,
      action: input.action,
      durationMs: input.durationMs,
      query: q.text,
      queryTruncated: q.truncated,
      params: p.text,
      paramsTruncated: p.truncated
    });
  }

  logDbError(input: {
    reqId?: string;
    query?: string;
    params?: string;
    durationMs?: number;
    error: unknown;
  }) {
    const ctx = getRequestContext();
    const es = getErrorStack(input.error);
    const stack = truncate(String(es.stack || es.message || input.error), this.storage.opts.maxErrorStackChars);
    const q = truncate(String(input.query ?? ""), this.storage.opts.maxDbQueryChars);
    const p = truncate(String(input.params ?? ""), this.storage.opts.maxDbParamsChars);
    this.storage.write("db", {
      ts: new Date().toISOString(),
      type: "db_error",
      reqId: input.reqId ?? ctx?.reqId,
      userId: ctx?.userId,
      durationMs: input.durationMs,
      query: q.text,
      queryTruncated: q.truncated,
      params: p.text,
      paramsTruncated: p.truncated,
      error: {
        name: es.name,
        message: es.message,
        stack: stack.text,
        stackTruncated: stack.truncated
      }
    });
  }

  logHttp(input: {
    reqId?: string;
    url: string;
    method?: string;
    status?: number;
    durationMs: number;
    error?: unknown;
  }) {
    const ctx = getRequestContext();
    const base: Record<string, unknown> = {
      ts: new Date().toISOString(),
      type: "http",
      reqId: input.reqId ?? ctx?.reqId,
      userId: ctx?.userId,
      url: input.url,
      method: input.method,
      status: input.status,
      durationMs: input.durationMs
    };
    if (input.error) {
      const es = getErrorStack(input.error);
      const stack = truncate(String(es.stack || es.message || input.error), this.storage.opts.maxErrorStackChars);
      base.error = {
        name: es.name,
        message: es.message,
        stack: stack.text,
        stackTruncated: stack.truncated
      };
    }
    this.storage.write("http", base);
  }

  async span<T>(
    name: string,
    fn: () => Promise<T>,
    extra?: Record<string, unknown>,
    onErrorType: LoggerEventType = "error"
  ): Promise<T> {
    const started = Date.now();
    try {
      const res = await fn();
      this.storage.write("app", {
        ts: new Date().toISOString(),
        type: "span",
        name,
        durationMs: Date.now() - started,
        ...(extra || {})
      });
      return res;
    } catch (e) {
      const es = getErrorStack(e);
      const stack = truncate(String(es.stack || es.message || e), this.storage.opts.maxErrorStackChars);
      this.storage.write(onErrorType, {
        ts: new Date().toISOString(),
        type: "span_error",
        name,
        durationMs: Date.now() - started,
        ...(extra || {}),
        error: {
          name: es.name,
          message: es.message,
          stack: stack.text,
          stackTruncated: stack.truncated
        }
      });
      throw e;
    }
  }

  redactHeaders = redactHeaders;
  redactBody = redactBody;
  truncate = truncate;
  safeJsonStringify = safeJsonStringify;
}

export const appLogger = new AppLogger();
