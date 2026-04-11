import fp from "fastify-plugin";
import type { FastifyInstance, FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { Buffer } from "node:buffer";

/** 统一成功响应（与 errorHandler 成功分支对齐） */
export interface ApiSuccess<T = unknown> {
  code: number;
  data: T;
  msg: string;
  other: Record<string, unknown>;
  user: Record<string, unknown>;
}

declare module "fastify" {
  interface FastifyReply {
    /** 显式返回统一成功结构（已带 code，preSerialization 不会再包一层） */
    apiSuccess<T>(data: T, msg?: string, other?: Record<string, unknown>): FastifyReply;
    /** 显式返回统一错误结构（业务里主动失败时可用） */
    apiFail(code: number, msg: string, data?: unknown, other?: Record<string, unknown>): FastifyReply;
  }
}

const responseFormatterPlugin: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.decorateReply(
    "apiSuccess",
    function apiSuccess<T>(
      this: FastifyReply,
      data: T,
      msg = "success",
      other: Record<string, unknown> = {}
    ) {
      const body: ApiSuccess<T> = {
        code: 0,
        data,
        msg,
        other,
        user: {}
      };
      return this.send(body);
    }
  );

  app.decorateReply(
    "apiFail",
    function apiFail(this: FastifyReply, code: number, msg: string, data: unknown = null, other: Record<string, unknown> = {}) {
      const status = code >= 400 && code < 600 ? code : 400;
      const body = {
        code,
        data,
        msg,
        other,
        user: {}
      };
      return this.status(status).send(body);
    }
  );

  app.addHook("preSerialization", async (_request: FastifyRequest, reply: FastifyReply, payload: unknown) => {
    if (payload === null || payload === undefined || Buffer.isBuffer(payload)) {
      return payload;
    }
    if (typeof payload !== "object") {
      return payload;
    }

    const p = payload as Record<string, unknown>;
    if ("code" in p && typeof p.code === "number") {
      return payload;
    }

    const status = reply.statusCode;
    if (status >= 400) {
      return {
        code: status,
        data: payload,
        msg: typeof p.message === "string" ? p.message : "error",
        other: {},
        user: {}
      };
    }

    return {
      code: 0,
      data: payload,
      msg: "success",
      other: {},
      user: {}
    };
  });
};

export default fp(responseFormatterPlugin, {
  name: "response-formatter"
});
