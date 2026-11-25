import { HttpException, HttpStatus } from '@nestjs/common';

/** Domain error with a stable machine-readable code (see standardized error envelope). */
export class AppError extends HttpException {
  constructor(
    public readonly code: string,
    message: string,
    status: HttpStatus = HttpStatus.BAD_REQUEST,
    public readonly details?: unknown,
  ) {
    super({ code, message, details }, status);
  }
}

export const Errors = {
  notFound: (entity: string) => new AppError('NOT_FOUND', `${entity} not found`, HttpStatus.NOT_FOUND),
  forbidden: (message = 'You do not have permission to perform this action') =>
    new AppError('FORBIDDEN', message, HttpStatus.FORBIDDEN),
  unauthorized: (message = 'Authentication required') => new AppError('UNAUTHORIZED', message, HttpStatus.UNAUTHORIZED),
  conflict: (code: string, message: string) => new AppError(code, message, HttpStatus.CONFLICT),
  invalid: (code: string, message: string, details?: unknown) =>
    new AppError(code, message, HttpStatus.UNPROCESSABLE_ENTITY, details),
  badRequest: (code: string, message: string) => new AppError(code, message, HttpStatus.BAD_REQUEST),
};
