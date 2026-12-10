import { buildApp } from './app.js';
import { createResearchModes } from './app-modes.js';
import { loadEnv, loadLlmApiKeys } from './shared/env.js';
import { createLlmModel } from './shared/llm-provider.js';
import { createLlmRuntimeConfigManager } from './shared/llm-runtime-config.js';
import { createLoggerOptions } from './shared/logger.js';

const env = loadEnv();
const modes = createResearchModes({
  model: createLlmModel(env.llm),
  provider: env.llm.provider,
  tavilyApiKey: env.tavilyApiKey,
});
const runtimeLlm = createLlmRuntimeConfigManager({
  apiKeys: loadLlmApiKeys(),
  initial: env.llm,
  onChange(next) {
    Object.assign(
      modes,
      createResearchModes({
        model: createLlmModel(next),
        provider: next.provider,
        tavilyApiKey: env.tavilyApiKey,
      }),
    );
  },
});
const app = await buildApp({
  logger: createLoggerOptions(env.logLevel),
  modes,
  runtimeLlm,
  searchConfigured: Boolean(env.tavilyApiKey),
});
await app.listen({ host: env.host, port: env.port });
app.log.info(
  {
    component: 's4',
    llm: {
      apiKeyConfigured: Boolean(env.llm.apiKey),
      model: env.llm.model,
      provider: env.llm.provider,
    },
    port: env.port,
    searchConfigured: Boolean(env.tavilyApiKey),
  },
  's4_started',
);
