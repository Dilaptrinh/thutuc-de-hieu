export type ServiceErrorStatus = 400 | 401 | 403 | 404 | 409 | 422;

export class ServiceError extends Error {
  constructor(
    public readonly status: ServiceErrorStatus,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ServiceError';
  }
}
