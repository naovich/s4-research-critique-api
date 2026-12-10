import { describe, expect, it } from 'vitest';

import { buildApp } from './app.js';
import { createMockOnlyModes } from './app-modes.js';
import { SearchFailedError } from './research/research.errors.js';
import { createResearchModule } from './research/research.module.js';
import { createLlmRuntimeConfigManager } from './shared/llm-runtime-config.js';

const runtime = (deepseekKey?: string) =>
  createLlmRuntimeConfigManager({
    apiKeys: { deepseek: deepseekKey },
    initial: { apiKey: deepseekKey, model: 'deepseek-flash', provider: 'deepseek' },
  });

describe('S4 HTTP API', () => {
  it('reports health without any key', async () => {
    const app = await buildApp();
    const response = await app.inject({ method: 'GET', url: '/v1/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ modes: ['mock'], searchConfigured: false, status: 'ok' });
  });

  it('searches, critiques and proposes in mock mode', async () => {
    const app = await buildApp();
    const search = await app.inject({
      method: 'POST',
      payload: { intent: 'deepen', target: { topic: 'HTTP caching' } },
      url: '/v1/research/search',
    });
    expect(search.statusCode).toBe(200);
    expect(search.json().findings[0].sources[0]).toMatchObject({
      dateKnown: true,
      sourceType: 'official',
    });
    expect(
      search
        .json()
        .findings.some(
          (f: { sources: Array<{ freshnessHint: unknown }> }) =>
            f.sources[0]!.freshnessHint === null,
        ),
    ).toBe(true);

    const critique = await app.inject({
      headers: { 'x-execution-mode': 'mock' },
      method: 'POST',
      payload: { intent: 'check_freshness', target: { text: 'Use tables for layout.' } },
      url: '/v1/critique/analyze',
    });
    expect(critique.statusCode).toBe(200);
    expect(critique.json().findings[0]).toMatchObject({
      decision: 'annotate',
      kind: 'outdated_practice',
      lowConfidence: false,
      passage: 'Use tables for layout.',
    });
    expect(critique.json().findings[0].comparison).toEqual({
      changed: 'example.gov recommends a newer approach.',
      context: 'The former approach may remain in legacy material.',
      stillTrue: 'The goal described by the passage is unchanged.',
    });

    const propose = await app.inject({
      method: 'POST',
      payload: {
        intent: 'deepen',
        knownContext: [{ id: 'k1', text: 'x', title: 'Documentation' }],
        target: { topic: 'HTTP caching' },
      },
      url: '/v1/enrichment/propose',
    });
    expect(propose.statusCode).toBe(200);
    expect(propose.json().findings.map((f: { decision: string }) => f.decision)).toContain(
      'already_known',
    );
  });

  it('validates requests against the OpenAPI contract and the service rules', async () => {
    const app = await buildApp();
    const invalidIntent = await app.inject({
      method: 'POST',
      payload: { intent: 'deepen', target: { text: 'x' } },
      url: '/v1/critique/analyze',
    });
    expect(invalidIntent.statusCode).toBe(400);
    expect(invalidIntent.json().error.code).toBe('INVALID_REQUEST');

    const emptyTarget = await app.inject({
      method: 'POST',
      payload: { intent: 'deepen', target: {} },
      url: '/v1/research/search',
    });
    expect(emptyTarget.statusCode).toBe(400);
    expect(emptyTarget.json().error).toMatchObject({
      code: 'INVALID_REQUEST',
      message: 'target.text or target.topic is required.',
    });

    const badMode = await app.inject({
      headers: { 'x-execution-mode': 'magic' },
      method: 'POST',
      payload: { intent: 'deepen', target: { topic: 'x' } },
      url: '/v1/research/search',
    });
    expect(badMode.statusCode).toBe(400);
  });

  it('keeps client errors as 4xx and refuses foreign browser origins', async () => {
    const app = await buildApp();
    const malformed = await app.inject({
      headers: { 'content-type': 'application/json' },
      method: 'POST',
      payload: '{bad json',
      url: '/v1/research/search',
    });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json().error.code).toBe('FST_ERR_CTP_INVALID_JSON_BODY');

    const foreign = await app.inject({
      headers: { 'access-control-request-method': 'PUT', origin: 'https://evil.example' },
      method: 'OPTIONS',
      url: '/v1/runtime/llm',
    });
    expect(foreign.headers['access-control-allow-origin']).toBeUndefined();
    const local = await app.inject({
      headers: { 'access-control-request-method': 'PUT', origin: 'http://localhost:5173' },
      method: 'OPTIONS',
      url: '/v1/runtime/llm',
    });
    expect(local.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });

  it('refuses llm mode when it is not configured, before any provider call', async () => {
    const withoutLlmMode = await buildApp();
    const missingMode = await withoutLlmMode.inject({
      headers: { 'x-execution-mode': 'llm' },
      method: 'POST',
      payload: { intent: 'deepen', target: { topic: 'x' } },
      url: '/v1/research/search',
    });
    expect(missingMode.statusCode).toBe(503);
    expect(missingMode.json().error.code).toBe('MODE_NOT_AVAILABLE');

    const modes = { ...createMockOnlyModes(), llm: createResearchModule() };
    const noSearchKey = await buildApp({ modes, runtimeLlm: runtime('key') });
    const searchMissing = await noSearchKey.inject({
      headers: { 'x-execution-mode': 'llm' },
      method: 'POST',
      payload: { intent: 'deepen', target: { topic: 'x' } },
      url: '/v1/research/search',
    });
    expect(searchMissing.statusCode).toBe(503);
    expect(searchMissing.json().error.code).toBe('SEARCH_PROVIDER_NOT_CONFIGURED');

    const noLlmKey = await buildApp({ modes, runtimeLlm: runtime(), searchConfigured: true });
    const llmMissing = await noLlmKey.inject({
      headers: { 'x-execution-mode': 'llm' },
      method: 'POST',
      payload: { intent: 'check_freshness', target: { text: 'x' } },
      url: '/v1/critique/analyze',
    });
    expect(llmMissing.statusCode).toBe(503);
    expect(llmMissing.json().error.code).toBe('LLM_PROVIDER_NOT_CONFIGURED');

    // A plain search only needs the search key.
    const searchOnly = await noLlmKey.inject({
      headers: { 'x-execution-mode': 'llm' },
      method: 'POST',
      payload: { intent: 'deepen', target: { topic: 'x' } },
      url: '/v1/research/search',
    });
    expect(searchOnly.statusCode).toBe(200);
  });

  it('maps provider failures to 502 without leaking the diagnostic', async () => {
    const failing = createResearchModule({
      webSearch: {
        search: async () => {
          throw new SearchFailedError({
            errorName: 'Error',
            message: 'Tavily responded 500',
            retryAttempted: false,
          });
        },
      },
    });
    const app = await buildApp({
      modes: { llm: failing },
      runtimeLlm: runtime('key'),
      searchConfigured: true,
    });
    const response = await app.inject({
      headers: { 'x-execution-mode': 'llm' },
      method: 'POST',
      payload: { intent: 'deepen', target: { topic: 'x' } },
      url: '/v1/enrichment/propose',
    });
    expect(response.statusCode).toBe(502);
    expect(response.json()).toEqual({
      error: {
        code: 'SEARCH_FAILED',
        message: 'The web search provider could not complete the search.',
      },
    });
  });

  it('reads and updates the runtime LLM selection without exposing keys', async () => {
    const app = await buildApp({ runtimeLlm: runtime('secret-key') });
    const read = await app.inject({ method: 'GET', url: '/v1/runtime/llm' });
    expect(read.json().active).toEqual({ model: 'deepseek-flash', provider: 'deepseek' });
    expect(read.body).not.toContain('secret-key');

    const refused = await app.inject({
      method: 'PUT',
      payload: { model: 'claude-sonnet-5-5', provider: 'anthropic' },
      url: '/v1/runtime/llm',
    });
    expect(refused.statusCode).toBe(422);
    expect(refused.json().error.code).toBe('LLM_PROVIDER_NOT_CONFIGURED');

    const updated = await app.inject({
      method: 'PUT',
      payload: { model: 'deepseek-v4-pro', provider: 'deepseek' },
      url: '/v1/runtime/llm',
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().active.model).toBe('deepseek-v4-pro');
  });
});
