import { describe, expect, it, vi } from 'vitest';

import { SearchFailedError } from '../research.errors.js';
import { TavilyWebSearchAdapter } from './tavily-web-search.adapter.js';

function response(status: number, body: unknown): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
}

describe('TavilyWebSearchAdapter', () => {
  it('sends a basic search with filters and maps the results', async () => {
    const fetch = vi.fn(async () =>
      response(200, {
        results: [
          {
            content: 'c',
            published_date: '2026-01-02',
            score: 0.8,
            title: 't',
            url: 'https://a.example/x',
          },
          { url: 'https://b.example/y', score: 'high' },
          { title: 'no url' },
        ],
      }),
    );
    const adapter = new TavilyWebSearchAdapter({ apiKey: 'tvly-secret', fetch });

    const results = await adapter.search({
      after: '2025-01-01',
      excludeDomains: ['reddit.com'],
      includeDomains: ['gouv.fr'],
      language: 'fr',
      maxResults: 5,
      query: 'q'.repeat(500),
    });

    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.tavily.com/search');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer tvly-secret' });
    expect(JSON.parse(init.body as string)).toEqual({
      exclude_domains: ['reddit.com'],
      include_domains: ['gouv.fr'],
      include_published_date: true,
      language: 'fr',
      max_results: 5,
      query: 'q'.repeat(400),
      search_depth: 'basic',
      start_date: '2025-01-01',
      topic: 'general',
    });
    expect(results).toEqual([
      {
        content: 'c',
        publishedDate: '2026-01-02',
        score: 0.8,
        title: 't',
        url: 'https://a.example/x',
      },
      {
        content: undefined,
        publishedDate: undefined,
        score: undefined,
        title: undefined,
        url: 'https://b.example/y',
      },
    ]);
  });

  it('omits empty filters', async () => {
    const fetch = vi.fn(async () => response(200, { results: [] }));
    const adapter = new TavilyWebSearchAdapter({ apiKey: 'k', fetch });
    expect(await adapter.search({ maxResults: 3, query: 'q' })).toEqual([]);
    const body = JSON.parse(
      (fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(body).not.toHaveProperty('include_domains');
    expect(body).not.toHaveProperty('start_date');
  });

  it.each([['<html>maintenance</html>'], [{ answer: 'no results field' }]])(
    'reports a broken payload as SEARCH_FAILED %#',
    async (body) => {
      const adapter = new TavilyWebSearchAdapter({
        apiKey: 'k',
        fetch: vi.fn(async () => response(200, body)),
      });
      await expect(adapter.search({ maxResults: 1, query: 'q' })).rejects.toBeInstanceOf(
        SearchFailedError,
      );
    },
  );

  it('turns HTTP and network errors into a redacted SEARCH_FAILED', async () => {
    const failing = new TavilyWebSearchAdapter({
      apiKey: 'k',
      fetch: vi.fn(async () => response(401, 'Invalid key tvly-abcdefghijklmnop')),
    });
    const error = await failing.search({ maxResults: 1, query: 'q' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SearchFailedError);
    expect((error as SearchFailedError).diagnostic).toMatchObject({ statusCode: 401 });
    expect((error as SearchFailedError).diagnostic.message).not.toContain('tvly-abcdefghijklmnop');

    const offline = new TavilyWebSearchAdapter({
      apiKey: 'k',
      fetch: vi.fn(async () => {
        throw new TypeError('fetch failed');
      }),
    });
    await expect(offline.search({ maxResults: 1, query: 'q' })).rejects.toBeInstanceOf(
      SearchFailedError,
    );
  });
});
