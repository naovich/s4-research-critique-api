import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import fastifyOpenapiGlue from 'fastify-openapi-glue';

import { createMockOnlyModes, type ResearchModes } from './app-modes.js';
import { createResearchHttpAdapter } from './research/research.http-adapter.js';
import { handleHttpError, registerHttpPlugins } from './shared/http.js';
import {
  createLlmRuntimeConfigManager,
  type LlmRuntimeConfigManager,
} from './shared/llm-runtime-config.js';

const SPEC_PATH = resolve(
  fileURLToPath(new URL('.', import.meta.url)),
  '../openapi/api.openapi.yaml',
);

export async function buildApp(
  options: {
    logger?: FastifyServerOptions['logger'];
    modes?: ResearchModes;
    runtimeLlm?: LlmRuntimeConfigManager;
    searchConfigured?: boolean;
  } = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    ajv: { customOptions: { strict: false } },
    bodyLimit: 512 * 1024,
    logger: options.logger ?? false,
  });
  app.setErrorHandler(handleHttpError);
  await registerHttpPlugins(app);

  const runtimeLlm =
    options.runtimeLlm ??
    createLlmRuntimeConfigManager({
      apiKeys: {},
      initial: { apiKey: undefined, provider: 'deepseek' },
    });
  await app.register(
    async (scoped) => {
      await scoped.register(fastifyOpenapiGlue, {
        serviceHandlers: createResearchHttpAdapter({
          modes: options.modes ?? createMockOnlyModes(),
          requireConfiguredProvider: options.runtimeLlm !== undefined,
          runtimeLlm,
          searchConfigured: options.searchConfigured ?? false,
        }),
        specification: SPEC_PATH,
      });
    },
    { prefix: '/v1' },
  );
  return app;
}
