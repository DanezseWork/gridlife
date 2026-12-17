import { ArgumentsHost, Catch, HttpStatus } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import type { Response } from 'express';
import { walletNegativeMessage } from '../wallet-balance.utils';

/**
 * Turns the database's wallet guard (a balance would go below zero) into a
 * 400 response. Every other error goes to Nest's default handling.
 */
@Catch()
export class WalletBalanceExceptionFilter extends BaseExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const message = walletNegativeMessage(exception);
    if (message === null || host.getType() !== 'http') {
      return super.catch(exception, host);
    }

    const response = host.switchToHttp().getResponse<Response>();
    response.status(HttpStatus.BAD_REQUEST).json({
      statusCode: HttpStatus.BAD_REQUEST,
      message,
      error: 'Insufficient wallet balance',
    });
  }
}
