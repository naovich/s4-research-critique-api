import { MockResearchAnalystAdapter } from './adapters/mock-research-analyst.adapter.js';
import { MockWebSearchAdapter } from './adapters/mock-web-search.adapter.js';
import type { ResearchAnalystPort } from './ports/research-analyst.port.js';
import type { WebSearchPort } from './ports/web-search.port.js';
import { ResearchService } from './research.service.js';

export function createResearchModule(
  providers: { analyst?: ResearchAnalystPort; webSearch?: WebSearchPort; now?: () => Date } = {},
) {
  return {
    service: new ResearchService({
      analyst: providers.analyst ?? new MockResearchAnalystAdapter(),
      now: providers.now,
      webSearch: providers.webSearch ?? new MockWebSearchAdapter(),
    }),
  };
}
