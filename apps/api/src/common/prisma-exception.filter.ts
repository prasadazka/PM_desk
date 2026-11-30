import {
  ArgumentsHost,
  Catch,
  ConflictException,
  ExceptionFilter,
  HttpException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';

/**
 * Turns Prisma's constraint errors into the HTTP answers they actually mean.
 *
 * Without this, any database-level clash surfaces as a bare 500 — which is both
 * useless to the caller and indistinguishable from a crash. It bites in two
 * real cases: two quick submits racing past a service-level duplicate check,
 * and a unique column the check did not account for.
 */
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(PrismaExceptionFilter.name);

  catch(error: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const translated = this.translate(error);

    if (!translated) {
      this.logger.error(`Unmapped Prisma error ${error.code}`, error.stack);
      response.status(500).json({
        statusCode: 500,
        message: 'Something went wrong. Try again.',
        error: 'Internal Server Error',
      });
      return;
    }

    const status = translated.getStatus();
    response.status(status).json({
      statusCode: status,
      message: translated.message,
      error: translated.name.replace(/Exception$/, ''),
    });
  }

  private translate(
    error: Prisma.PrismaClientKnownRequestError,
  ): HttpException | null {
    switch (error.code) {
      case 'P2002': {
        const target = error.meta?.target;
        const fields = Array.isArray(target) ? target.join(', ') : String(target ?? '');
        return new ConflictException(
          fields
            ? `Something else already uses that ${humanise(fields)}.`
            : 'That value is already taken.',
        );
      }
      case 'P2025':
        return new NotFoundException('That record no longer exists.');
      case 'P2003':
        return new ConflictException(
          'Something still refers to that record, so it cannot be removed.',
        );
      default:
        return null;
    }
  }
}

function humanise(field: string): string {
  return field.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
}
