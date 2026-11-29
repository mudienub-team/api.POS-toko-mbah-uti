/** Error with an HTTP status; rendered by the error handler as { message, data }. */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly data: object | null = null,
  ) {
    super(message);
    this.name = "AppError";
  }
}
