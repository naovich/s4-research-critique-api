import type { RawSearchResult, WebSearchPort, WebSearchQuery } from '../ports/web-search.port.js';

/**
 * Deterministic, offline search results. They cover every source type, a
 * recent date, an old date, a missing date and an off-topic result, so that a
 * consumer can exercise the whole contract without a network or a key.
 */
export class MockWebSearchAdapter implements WebSearchPort {
  async search(query: WebSearchQuery): Promise<RawSearchResult[]> {
    const subject = query.query.replace(/\s+/g, ' ').trim().slice(0, 80) || 'subject';
    const slug =
      subject
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 40) || 'subject';
    const results: RawSearchResult[] = [
      {
        content: `Official reference page about ${subject}. It states the current recommendation and when it changed.`,
        publishedDate: '2026-09-15',
        score: 0.92,
        title: `${subject}: current recommendation`,
        url: `https://www.example.gov/reference/${slug}`,
      },
      {
        content: `Documentation describing ${subject}, its supported options and the deprecated ones.`,
        publishedDate: '2025-11-02',
        score: 0.86,
        title: `${subject} — documentation`,
        url: `https://docs.example.org/guide/${slug}`,
      },
      {
        content: `An article comparing the former approach to ${subject} with the modern one.`,
        publishedDate: '2019-04-20',
        score: 0.71,
        title: `How ${subject} evolved`,
        url: `https://blog.example.com/articles/${slug}`,
      },
      {
        content: `A discussion thread where practitioners debate ${subject} and its limits.`,
        score: 0.55,
        title: `Discussion: ${subject}`,
        url: `https://forum.example.net/t/${slug}`,
      },
      {
        content: `A video introduction to ${subject}.`,
        publishedDate: '2024-02-10',
        score: 0.48,
        title: `${subject} in 10 minutes`,
        url: `https://www.youtube.com/watch?v=${slug}`,
      },
      {
        content: 'An unrelated page that only shares a word with the query.',
        publishedDate: '2026-01-01',
        score: 0.08,
        title: 'Unrelated result',
        url: 'https://shop.example.com/unrelated',
      },
    ];
    return results.slice(0, query.maxResults);
  }
}
