/** 业务可抛出的 HTTP 错误，供错误处理中间件识别并返回统一结构 */
export class AppError extends Error {
  constructor(
    public readonly code: string,
    public readonly statusCode: number,
    message?: string,
    public readonly details?: unknown
  ) {
    super(message ?? code);
    this.name = "AppError";
  }
}
