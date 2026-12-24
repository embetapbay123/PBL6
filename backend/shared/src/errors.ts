import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
export class ApiError extends HttpException {
  constructor(status: number, code: string, message: string, details: unknown[] = []) {
    super({ code, message, details:details.slice(0,100) }, status);
  }
}
export function notImplemented(operation: string): never {
  throw new ApiError(501, 'FEATURE_NOT_IMPLEMENTED', `Chức năng ${operation} đang chờ triển khai.`);
}
/** Status of a client error raised before Nest runs (body-parser: 413 too large, 400 bad JSON, 415...). */
function clientErrorStatus(error: unknown): number | undefined {
  const { status, expose } = (error ?? {}) as { status?: unknown; expose?: unknown };
  return expose === true && typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
}
/** Log where an unexpected error came from. Its message can quote user input or SQL values, so it stays out. */
function logUnexpected(error: unknown, correlation: string) {
  const { name, code, stack } = (error ?? {}) as { name?: unknown; code?: unknown; stack?: unknown };
  process.stderr.write(JSON.stringify({ level: 'error', service: process.env.SERVICE_ID, code: 'UNEXPECTED_ERROR', correlation_id: correlation,
    error: typeof name === 'string' ? name : typeof error, ...(typeof code === 'string' ? { error_code: code } : {}),
    stack: typeof stack === 'string' ? stack.split('\n').map(line => line.trim()).filter(line => /^at .*:\d+:\d+\)?$/.test(line)).slice(0, 12) : [] }) + '\n');
}
@Catch()
export class ErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();
    const status = error instanceof HttpException ? error.getStatus() : clientErrorStatus(error) ?? 500;
    const raw = error instanceof HttpException ? error.getResponse() : {};
    const data = typeof raw === 'object' && raw !== null ? raw as Record<string, unknown> : {};
    const codes: Record<number, string> = {400:'BAD_REQUEST',401:'UNAUTHENTICATED',403:'FORBIDDEN',404:'NOT_FOUND',413:'PAYLOAD_TOO_LARGE',415:'UNSUPPORTED_MEDIA_TYPE',429:'RATE_LIMITED',503:'DEPENDENCY_UNAVAILABLE'};
    const correlation=(req as any).correlationId ?? randomUUID();
    if (status === 500) logUnexpected(error, correlation);
    res.setHeader('X-Correlation-Id',correlation);
    res.status(status).json({ code: data.code ?? codes[status] ?? 'INTERNAL_ERROR',
      message: status===400 && !(error instanceof ApiError) ? 'JSON hoặc yêu cầu không hợp lệ.' : status===413 && !(error instanceof ApiError) ? 'Dữ liệu vượt giới hạn cho phép.' : data.message ?? (status === 500 ? 'Hệ thống gặp lỗi. Vui lòng thử lại.' : 'Yêu cầu không hợp lệ.'),
      correlation_id: correlation, details: data.details ?? [] });
  }
}
