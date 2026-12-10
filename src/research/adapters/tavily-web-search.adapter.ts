import type { RawSearchResult, WebSearchPort, WebSearchQuery } from '../ports/web-search.port.js';
import { SearchFailedError, toFailureDiagnostic } from '../research.errors.js';

const TAVILY_SEARCH_URL = 'https://api.tavily.com/search';
const MAX_QUERY_CHARACTERS = 400;
const DEFAULT_TIMEOUT_MS = 20_000;

type TavilyResponse = {
  results?: Array<{
    url?: unknown;
    title?: unknown;
    content?: unknown;
    score?: unknown;
    published_date?: unknown;
  }>;
};

export type TavilyWebSearchOptions = {
  apiKey: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
};

/** Tavily search adapter (https://docs.tavily.com). One basic search costs one credit. */
export class TavilyWebSearchAdapter implements WebSearchPort {
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly options: TavilyWebSearchOptions) {
    this.fetchImpl = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async search(query: WebSearchQuery): Promise<RawSearchResult[]> {
    const body: Record<string, unknown> = {
      include_published_date: true,
      max_results: query.maxResults,
      query: query.query.slice(0, MAX_QUERY_CHARACTERS),
      search_depth: 'basic',
      topic: 'general',
    };
    if (query.includeDomains?.length) body.include_domains = query.includeDomains;
    if (query.excludeDomains?.length) body.exclude_domains = query.excludeDomains;
    if (query.after) body.start_date = query.after;
    if (query.language) body.language = query.language;

    let response: Response;
    try {
      response = await this.fetchImpl(TAVILY_SEARCH_URL, {
        body: JSON.stringify(body),
        headers: {
          Authorization: `Bearer ${this.options.apiKey}`,
          'Content-Type': 'application/json',
        },
        method: 'POST',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new SearchFailedError(toFailureDiagnostic(error, false));
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new SearchFailedError({
        ...toFailureDiagnostic(new Error(`Tavily responded ${response.status}: ${detail}`), false),
        statusCode: response.status,
      });
    }

    const payload = (await response.json().catch(() => undefined)) as TavilyResponse | undefined;
    // A broken payload is a provider failure, not an empty search.
    if (!payload || !Array.isArray(payload.results)) {
      throw new SearchFailedError(
        toFailureDiagnostic(new Error('Tavily returned an unexpected response body.'), false),
      );
    }
    return payload.results.flatMap((result) => {
      if (typeof result.url !== 'string' || result.url.length === 0) return [];
      return [
        {
          content: typeof result.content === 'string' ? result.content : undefined,
          publishedDate:
            typeof result.published_date === 'string' ? result.published_date : undefined,
          score: typeof result.score === 'number' ? result.score : undefined,
          title: typeof result.title === 'string' ? result.title : undefined,
          url: result.url,
        },
      ];
    });
  }
}
