/** A raw result as returned by a web search provider, before S4 qualifies it. */
export type RawSearchResult = {
  url: string;
  title?: string;
  content?: string;
  /** Provider estimate of the publication or last-update date, any parseable format. */
  publishedDate?: string;
  /** Provider relevance score between 0 and 1. */
  score?: number;
};

export type WebSearchQuery = {
  query: string;
  maxResults: number;
  language?: string;
  after?: string;
  includeDomains?: string[];
  excludeDomains?: string[];
};

export interface WebSearchPort {
  search(query: WebSearchQuery): Promise<RawSearchResult[]>;
}
