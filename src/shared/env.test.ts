import { afterEach, describe, expect, it } from 'vitest';

import { loadEnv, loadLlmApiKeys } from './env.js';

const originalEnv = { ...process.env };

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  Object.assign(process.env, originalEnv);
});

describe('loadEnv', () => {
  it('defaults to a local server on port 4334', () => {
    for (const key of ['HOST', 'PORT', 'LLM_PROVIDER', 'LLM_MODEL', 'TAVILY_API_KEY', 'LOG_LEVEL'])
      delete process.env[key];
    expect(loadEnv()).toMatchObject({
      host: '127.0.0.1',
      llm: { provider: 'anthropic' },
      logLevel: 'info',
      port: 4334,
      tavilyApiKey: undefined,
    });
  });

  it('reads DeepSeek and the search key', () => {
    process.env.LLM_PROVIDER = 'DeepSeek';
    process.env.LLM_MODEL = 'deepseek-flash';
    process.env.DEEPSEEK_API_KEY = ' ds ';
    process.env.TAVILY_API_KEY = 'tv';
    process.env.PORT = '5000';
    expect(loadEnv()).toMatchObject({
      llm: { apiKey: 'ds', model: 'deepseek-flash', provider: 'deepseek' },
      port: 5000,
      tavilyApiKey: 'tv',
    });
    expect(loadLlmApiKeys().deepseek).toBe('ds');
  });

  it('accepts xai as an alias of grok', () => {
    process.env.LLM_PROVIDER = 'xai';
    expect(loadEnv().llm.provider).toBe('grok');
  });

  it.each([
    ['LLM_PROVIDER', 'mistral'],
    ['PORT', '70000'],
    ['PORT', 'abc'],
    ['LOG_LEVEL', 'loud'],
    ['HOST', ' '],
  ])('refuses %s=%s', (key, value) => {
    process.env[key] = value;
    expect(() => loadEnv()).toThrow(`Invalid ${key} value`);
  });
});
