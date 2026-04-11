/**
 * 日志模块
 * - {@link ./core} `LogStorage`：落盘 / 写库
 * - {@link ./app-logger} `AppLogger`：访问、DB、HTTP、span 等业务入口
 */
export {
  LOG_CONFIG,
  LogStorage,
  redactBody,
  redactHeaders,
  safeJsonStringify,
  truncate,
  type LoggerEventType,
  type LoggerOptions
} from "./core";

export { AppLogger, appLogger } from "./app-logger";

/** 兼容旧名：等同于 {@link AppLogger} */
export { AppLogger as Logger } from "./app-logger";
