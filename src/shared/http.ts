import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { AppError } from './errors.js';

export async function registerHttpPlugins(app: FastifyInstance): Promise<void> {
  await app.register(helmet);
  await app.register(cors, { methods: ['GET', 'HEAD', 'POST', 'PUT', 'OPTIONS'], origin: true });
  await app.register(rateLimit, { max: 120, timeWindow: '1 minute' });
}

export function handleHttpError(
  error: FastifyError | AppError,
  request: FastifyRequest,
  reply: FastifyReply,
): void {
  if (error instanceof AppError) {
    request.log.warn(
      {
        code: error.code,
        diagnostic: 'diagnostic' in error ? error.diagnostic : undefined,
        err: error,
        statusCode: error.statusCode,
      },
      'domain_error',
    );
    reply
      .status(error.statusCode)
      .send({ error: { code: error.code, details: error.details, message: error.message } });
    return;
  }
  if ('validation' in error && error.validation) {
    request.log.warn({ err: error, validation: error.validation }, 'invalid_request');
    reply.status(400).send({ error: { code: 'INVALID_REQUEST', message: error.message } });
    return;
  }
  request.log.error({ err: error }, 'unexpected_server_error');
  reply
    .status(500)
    .send({ error: { code: 'INTERNAL_ERROR', message: 'Unexpected server error.' } });
}
