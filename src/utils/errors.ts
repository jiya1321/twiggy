import { Response } from 'express';

export class CommerceError extends Error {
  public readonly statusCode: number;
  public readonly errorCode: string;

  constructor(statusCode: number, errorCode: string, message: string) {
    super(message);
    this.name = 'CommerceError';
    this.statusCode = statusCode;
    this.errorCode = errorCode;
  }
}

export function sendCommerceError(res: Response, err: unknown): void {
  if (err instanceof CommerceError) {
    res.status(err.statusCode).json({
      error: err.errorCode,
      message: err.message,
    });
    return;
  }

  console.error('Unexpected error:', err);
  res.status(500).json({
    error: 'Internal server error',
    message: 'An unexpected error occurred while processing the request.',
  });
}

export function roundMoney(amount: number): number {
  return Math.round(amount * 100) / 100;
}
