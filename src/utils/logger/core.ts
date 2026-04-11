import fs from "node:fs";
import path from "node:path";

// =============================================================================
// 存储层配置（只关心「写到哪里、阈值」）
// =============================================================================

export const LOG_CONFIG = {
  sink: "file" as "file" | "database",
  logDir: path.join(process.cwd(), "logs"),
  maxBodyChars: 4000,
  maxQueryChars: 2000,
  maxParamsChars: 2000,
  maxHeadersChars: 4000,
  maxErrorStackChars: 8000,
  maxDbQueryChars: 6000,
  maxDbParamsChars: 4000,
  fallbackToFileWhenDbUnavailable: true
} as const;

export type LoggerEventType = "access" | "error" | "db" | "http" | "app";

export type LoggerOptions = {
  logDir: string;
  maxBodyChars: number;
  maxQueryChars: number;
  maxParamsChars: number;
  maxHeadersChars: number;
  maxErrorStackChars: number;
  maxDbQueryChars: number;
  maxDbParamsChars: number;
};

function ensureDir(p: string) {
  fs.mkdirSync(p, { recursive: true });
}

function today(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
}

export function safeJsonStringify(value: unknown): string {
  try {
    const json = JSON.stringify(value);
    return json === undefined ? JSON.stringify(null) : json;
  } catch {
    return JSON.stringify(String(value));
  }
}

export function truncate(s: string | undefined, max: number): { text: string; truncated: boolean } {
  const str = s ?? "";
  if (max <= 0) return { text: "", truncated: str.length > 0 };
  if (str.length <= max) return { text: str, truncated: false };
  return {
    text: str.slice(0, max) + `…[truncated ${str.length - max}]`,
    truncated: true
  };
}

export function redactHeaders(headers: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k0, v] of Object.entries(headers || {})) {
    const k = k0.toLowerCase();
    if (k === "authorization" || k === "cookie" || k === "set-cookie") {
      out[k0] = "[REDACTED]";
      continue;
    }
    out[k0] = v;
  }
  return out;
}

export function redactBody(body: unknown): unknown {
  if (!body || typeof body !== "object") return body;
  const out: Record<string, unknown> = Array.isArray(body)
    ? { __array: true, items: body }
    : { ...(body as Record<string, unknown>) };
  const redactKeys = new Set([
    "password",
    "pwd",
    "pass",
    "token",
    "accessToken",
    "refreshToken",
    "authorization",
    "cookie",
    "code"
  ]);
  for (const key of Object.keys(out)) {
    if (redactKeys.has(key)) out[key] = "[REDACTED]";
  }
  return out;
}

function mapLineTypeToFileType(obj: Record<string, unknown>): LoggerEventType {
  const ty = obj.type;
  if (ty === "access") return "access";
  if (ty === "error" || ty === "span_error") return "error";
  if (ty === "db" || ty === "db_error") return "db";
  if (ty === "http") return "http";
  return "app";
}

let dbUnavailableWarned = false;

function warnDbOnce() {
  if (!dbUnavailableWarned) {
    dbUnavailableWarned = true;
    // eslint-disable-next-line no-console
    console.warn("[logger] database sink unavailable, using file fallback");
  }
}

/**
 * 存储层：只负责把一条结构化日志落到文件或数据库，不关心业务含义。
 */
export class LogStorage {
  readonly opts: LoggerOptions;

  constructor(opts: Partial<LoggerOptions> = {}) {
    this.opts = {
      logDir: opts.logDir ?? LOG_CONFIG.logDir,
      maxBodyChars: Number(opts.maxBodyChars ?? LOG_CONFIG.maxBodyChars),
      maxQueryChars: Number(opts.maxQueryChars ?? LOG_CONFIG.maxQueryChars),
      maxParamsChars: Number(opts.maxParamsChars ?? LOG_CONFIG.maxParamsChars),
      maxHeadersChars: Number(opts.maxHeadersChars ?? LOG_CONFIG.maxHeadersChars),
      maxErrorStackChars: Number(opts.maxErrorStackChars ?? LOG_CONFIG.maxErrorStackChars),
      maxDbQueryChars: Number(opts.maxDbQueryChars ?? LOG_CONFIG.maxDbQueryChars),
      maxDbParamsChars: Number(opts.maxDbParamsChars ?? LOG_CONFIG.maxDbParamsChars)
    };
    ensureDir(this.opts.logDir);
  }

  private file(type: LoggerEventType): string {
    const name =
      type === "access" ? "access" : type === "error" ? "error" : type === "db" ? "db" : type === "http" ? "http" : "app";
    return path.join(this.opts.logDir, `${name}-${today()}.log`);
  }

  private writeFile(type: LoggerEventType, obj: Record<string, unknown>) {
    const overrideFile = obj.__file;
    if (overrideFile) {
      try {
        const { __file, ...rest } = obj;
        const line = safeJsonStringify(rest) + "\n";
        fs.appendFileSync(String(overrideFile), line, "utf8");
        return;
      } catch {
        // fallback below
      }
    }
    const line = safeJsonStringify(obj) + "\n";
    try {
      fs.appendFileSync(this.file(type), line, "utf8");
    } catch {
      // ignore
    }
  }

  private writeDb(channel: string, obj: Record<string, unknown>) {
    void import("../../db/prisma")
      .then(({ getPrismaClient }) => {
        if (!process.env.DATABASE_URL) throw new Error("no DATABASE_URL");
        return getPrismaClient().appLog.create({
          data: {
            channel,
            line: safeJsonStringify(obj)
          }
        });
      })
      .catch(() => {
        if (LOG_CONFIG.fallbackToFileWhenDbUnavailable) {
          warnDbOnce();
          this.writeFile(mapLineTypeToFileType(obj), obj);
        }
      });
  }

  /** 统一入口：按当前 sink 落库或落盘 */
  write(type: LoggerEventType, obj: Record<string, unknown>) {
    const channel =
      type === "access"
        ? "access"
        : type === "error"
          ? "error"
          : type === "db"
            ? "db"
            : type === "http"
              ? "http"
              : "app";

    if (LOG_CONFIG.sink === "file") {
      this.writeFile(type, obj);
      return;
    }

    if (LOG_CONFIG.sink === "database") {
      if (!process.env.DATABASE_URL && LOG_CONFIG.fallbackToFileWhenDbUnavailable) {
        warnDbOnce();
        this.writeFile(type, obj);
        return;
      }
      this.writeDb(channel, obj);
    }
  }
}
