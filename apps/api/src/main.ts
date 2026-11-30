import 'reflect-metadata';
// Must come before AppModule: see the note in env.ts.
import './env';

import { BadRequestException, ValidationPipe, Logger } from '@nestjs/common';
import type { ValidationError } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';

import { AppModule } from './app.module';
import { PrismaExceptionFilter } from './common/prisma-exception.filter';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  app.setGlobalPrefix('api/v1');
  app.use(helmet());
  app.use(cookieParser());

  // The refresh token rides in an httpOnly cookie, so CORS has to allow
  // credentials and name the exact origin — a wildcard would be rejected.
  app.enableCors({
    origin: (process.env.WEB_ORIGIN ?? 'http://localhost:5173').split(','),
    credentials: true,
  });

  // A database constraint should never reach the caller as a bare 500.
  app.useGlobalFilters(new PrismaExceptionFilter());

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      /**
       * Flattens class-validator's error tree into messages a person can act
       * on. By default a nested failure arrives as "contacts.1.Enter a valid
       * email address", and an unmessaged rule as "budgetAllocatedMinor must
       * not be less than 0" — internal field names leaking into the UI.
       */
      exceptionFactory: (errors) => new BadRequestException(flattenErrors(errors)),
    }),
  );

  if (process.env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('PM Desk API')
      .setDescription('AZKASHINE project management and maintenance tracker')
      .setVersion('1')
      .addBearerAuth()
      .build();
    SwaggerModule.setup('api/v1/docs', app, SwaggerModule.createDocument(app, config));
  }

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  new Logger('Bootstrap').log(`API listening on http://localhost:${port}/api/v1`);
}

/**
 * Walks the error tree and returns plain sentences.
 *
 * A rule that carries its own message is used as written. One that does not
 * falls back to class-validator's text with the property name replaced by a
 * readable label, so nothing ships `budgetAllocatedMinor` to a user. Items in
 * an array are prefixed with their position, counted from 1.
 */
function flattenErrors(errors: ValidationError[], path: string[] = []): string[] {
  const messages: string[] = [];

  for (const error of errors) {
    const here = [...path, error.property];

    for (const text of Object.values(error.constraints ?? {})) {
      // A custom message never mentions the property; the defaults start with it.
      messages.push(
        text.startsWith(error.property) ? humaniseConstraint(text, error.property) : text,
      );
    }

    if (error.children?.length) {
      const index = Number.parseInt(error.property, 10);
      const prefix = Number.isInteger(index)
        ? `${capitalise(labelFor(path[path.length - 1] ?? 'item'))} ${index + 1}: `
        : '';
      messages.push(...flattenErrors(error.children, here).map((m) => `${prefix}${m}`));
    }
  }

  return messages;
}

function humaniseConstraint(text: string, property: string): string {
  return capitalise(`${labelFor(property)}${text.slice(property.length)}`);
}

function capitalise(text: string): string {
  return text.replace(/^./, (c) => c.toUpperCase());
}

function labelFor(property: string): string {
  const explicit: Record<string, string> = {
    budgetAllocatedMinor: 'budget',
    progressOverride: 'progress',
    plannedEndDate: 'planned end date',
    revisedEndDate: 'revised end date',
    actualEndDate: 'actual end date',
    startDate: 'start date',
    dueDate: 'due date',
    clientId: 'client',
    managerId: 'manager',
    teamId: 'team',
    ownerId: 'owner',
    tagIds: 'tags',
    contacts: 'contact',
    members: 'member',
  };

  return (
    explicit[property] ??
    property
      .replace(/Id$/, '')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
  );
}

void bootstrap();
