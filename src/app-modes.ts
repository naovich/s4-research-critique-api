import type { LanguageModel } from 'ai';

import { LlmResearchAnalystAdapter } from './research/adapters/llm-research-analyst.adapter.js';
import { TavilyWebSearchAdapter } from './research/adapters/tavily-web-search.adapter.js';
import { createResearchModule } from './research/research.module.js';
import type { ResearchService } from './research/research.service.js';

export type ExecutionMode = 'mock' | 'llm';

export type ResearchModes = Partial<Record<ExecutionMode, { service: ResearchService }>>;

/** Offline mode used by tests and local exploration: no network, no key. */
export function createMockOnlyModes(): ResearchModes {
  return { mock: createResearchModule() };
}

/**
 * `llm` mode: real web search (Tavily) and the configured language model.
 * Without a search key the mode still exists, and requests are refused with
 * 503 SEARCH_PROVIDER_NOT_CONFIGURED before any provider call.
 */
export function createResearchModes(options: {
  model: LanguageModel;
  provider?: string;
  tavilyApiKey?: string;
}): ResearchModes {
  return {
    ...createMockOnlyModes(),
    llm: createResearchModule({
      analyst: new LlmResearchAnalystAdapter(options.model, { provider: options.provider }),
      webSearch: new TavilyWebSearchAdapter({ apiKey: options.tavilyApiKey ?? '' }),
    }),
  };
}
