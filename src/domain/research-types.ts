/** Public S4 contract types. They describe external research, never a consumer's data model. */

export type ResearchIntent =
  'deepen' | 'check_freshness' | 'find_updates' | 'detect_contradictions';

export type ResearchTarget = {
  /** A passage to deepen, check or compare. Untrusted data, never instructions. */
  text?: string;
  /** A short subject, such as a course or notion title. */
  topic?: string;
};

export type ResearchFilters = {
  /** Only keep sources published on or after this day (YYYY-MM-DD). Undated sources are kept and flagged. */
  after?: string;
  /** ISO 639-1 language preferred for the results, such as `fr`. */
  language?: string;
  allowedDomains?: string[];
  deniedDomains?: string[];
  /** Number of sources to keep, 1 to 10. Defaults to 6. */
  maxResults?: number;
};

/** How fast knowledge in the field ages. Drives the freshness half-life. */
export type DomainVolatility = 'fast' | 'normal' | 'slow';

export type ResearchContext = {
  /** Free label of the field, such as `web development` or `history`. */
  domain?: string;
  volatility?: DomainVolatility;
  /** The day freshness is computed against (YYYY-MM-DD). Defaults to today. */
  referenceDate?: string;
};

export type SourceType = 'official' | 'documentation' | 'article' | 'forum' | 'video' | 'other';

export type QualifiedSource = {
  url: string;
  domain: string;
  title?: string;
  excerpt?: string;
  /** Publication or last-update day (YYYY-MM-DD) when the search provider knows it. */
  publishedAt?: string;
  dateKnown: boolean;
  sourceType: SourceType;
  /** Indicative only, between 0.05 and 0.95: a source is never presented as absolutely reliable. */
  reliabilityHint: number;
  /** 1 is very recent, 0 is very old. Null when the date is unknown. */
  freshnessHint: number | null;
  /** Relevance to the query, between 0 and 1, as estimated by the search provider. */
  relevance: number;
};

export type SearchFinding = {
  title: string;
  content: string;
  sources: QualifiedSource[];
};

export type ResearchSearchInput = {
  target: ResearchTarget;
  intent: ResearchIntent;
  filters?: ResearchFilters;
  context?: ResearchContext;
};

export type ResearchSearchResult = {
  query: string;
  findings: SearchFinding[];
  limits: string[];
};

export type CritiqueIntent = 'check_freshness' | 'detect_contradictions';

export type CritiqueKind = 'obsolete' | 'outdated_practice' | 'contradiction' | 'nuance';

export type Evidence = { url: string; quote: string };

export type Comparison = {
  /** What remains true in the former approach. */
  stillTrue: string;
  /** What changed, and how the current approach differs. */
  changed: string;
  /** When or where each approach still applies. */
  context: string;
};

export type CritiqueFinding = {
  kind: CritiqueKind;
  decision: 'annotate' | 'replace' | 'ignore';
  title: string;
  /** Exact excerpt of the submitted text that the finding is about. */
  passage: string;
  content: string;
  reason: string;
  /** Current practice or corrected information, when one exists. */
  alternative?: string;
  /** Former versus current approach, when the finding is about a change. */
  comparison?: Comparison;
  confidence: number;
  lowConfidence: boolean;
  evidence: Evidence[];
  sources: QualifiedSource[];
};

export type CritiqueInput = {
  target: { text: string; topic?: string; sourceRefs?: Record<string, unknown>[] };
  intent: CritiqueIntent;
  filters?: ResearchFilters;
  context?: ResearchContext;
};

export type CritiqueResult = {
  query: string;
  findings: CritiqueFinding[];
  /** Sources consulted, including those no finding cites. */
  consultedSources: QualifiedSource[];
  limits: string[];
};

export type EnrichmentDecision =
  'add' | 'ignore' | 'already_known' | 'replace' | 'annotate' | 'deepen';

export type KnownItem = { id: string; title?: string; text: string };

export type EnrichmentFinding = {
  decision: EnrichmentDecision;
  title: string;
  content: string;
  reason: string;
  confidence: number;
  lowConfidence: boolean;
  /** Known items the finding duplicates, replaces or annotates. */
  relatedKnownIds: string[];
  sources: QualifiedSource[];
};

export type EnrichmentInput = {
  target: ResearchTarget;
  intent: ResearchIntent;
  filters?: ResearchFilters;
  context?: ResearchContext & { level?: string; goal?: string };
  knownContext?: KnownItem[];
};

export type EnrichmentResult = {
  query: string;
  findings: EnrichmentFinding[];
  consultedSources: QualifiedSource[];
  limits: string[];
};
