import { describe, expect, it } from 'vitest';

import { createLoggerOptions } from './logger.js';

describe('createLoggerOptions', () => {
  it('uses the requested level and redacts submitted passages', () => {
    expect(createLoggerOptions('debug')).toMatchObject({
      level: 'debug',
      redact: {
        censor: '[REDACTED]',
        paths: expect.arrayContaining([
          'req.headers.authorization',
          'body.target.text',
          'body.knownContext',
        ]),
      },
    });
  });
});
