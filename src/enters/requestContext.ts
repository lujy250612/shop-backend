import { AsyncLocalStorage } from "node:async_hooks";

export type RequestContext = {
  reqId?: string;
  userId?: string;
  /** 请求开始时间戳（ms），与日志中间件对齐 */
  startedAt?: number;
};

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithRequestContext<T>(ctx: RequestContext, fn: () => T): T {
  return storage.run({ ...storage.getStore(), ...ctx }, fn);
}

export function getRequestContext(): RequestContext | undefined {
  return storage.getStore();
}

export function setRequestUserId(userId: string): void {
  const s = storage.getStore();
  if (s) s.userId = userId;
}

/** 与旧代码命名一致 */
export const setUserId = setRequestUserId;
