import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { AppError } from './errors.js';

const LOOPBACK_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export async function registerHttpPlugins(app: FastifyInstance): Promise<void> {
  await app.register(helmet);
  // The API has no authentication: only pages served from this machine may call it
  // from a browser, so that another site cannot spend the search and LLM credits.
  await app.register(cors, {
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'OPTIONS'],
    origin: LOOPBACK_ORIGIN,
  });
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
  const statusCode = 'statusCode' in error ? error.statusCode : undefined;
  if (typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500) {
    request.log.warn({ err: error, statusCode }, 'client_error');
    reply.status(statusCode).send({
      error: {
        code: 'code' in error && error.code ? error.code : 'INVALID_REQUEST',
        message: error.message,
      },
    });
    return;
  }
  request.log.error({ err: error }, 'unexpected_server_error');
  reply
    .status(500)
    .send({ error: { code: 'INTERNAL_ERROR', message: 'Unexpected server error.' } });
}
