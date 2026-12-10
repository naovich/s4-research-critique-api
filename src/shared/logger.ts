import type { FastifyServerOptions } from 'fastify';

export type AppLoggerOptions = FastifyServerOptions['logger'];

const REDACTED_LOG_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'headers.authorization',
  'headers.cookie',
  'headers["x-api-key"]',
  'body.target.text',
  'body.knownContext',
];

/** Creates production-safe structured logs without retaining submitted passages or credentials. */
export function createLoggerOptions(level = 'info'): AppLoggerOptions {
  return {
    level,
    redact: {
      censor: '[REDACTED]',
      paths: REDACTED_LOG_PATHS,
    },
  };
}
