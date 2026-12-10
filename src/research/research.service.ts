import type {
  CritiqueFinding,
  CritiqueInput,
  CritiqueResult,
  EnrichmentFinding,
  EnrichmentInput,
  EnrichmentResult,
  QualifiedSource,
  ResearchContext,
  ResearchFilters,
  ResearchIntent,
  ResearchSearchInput,
  ResearchSearchResult,
  ResearchTarget,
} from '../domain/research-types.js';
import type { ResearchAnalystPort } from './ports/research-analyst.port.js';
import type { WebSearchPort } from './ports/web-search.port.js';
import { InvalidResearchRequestError } from './research.errors.js';
import { matchesDomain, qualifySource } from './source-qualification.js';

export const DEFAULT_MAX_RESULTS = 6;
/** Provider relevance under which a result is treated as off-topic. */
export const MIN_RELEVANCE = 0.3;
export const LOW_CONFIDENCE_THRESHOLD = 0.5;
const QUERY_TEXT_CHARACTERS = 280;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

type Gathered = { query: string; sources: QualifiedSource[]; limits: string[] };

export class ResearchService {
  constructor(
    private readonly deps: {
      webSearch: WebSearchPort;
      analyst: ResearchAnalystPort;
      now?: () => Date;
    },
  ) {}

  /** S4-E1: targeted search with qualified sources. */
  async search(input: ResearchSearchInput): Promise<ResearchSearchResult> {
    const gathered = await this.gather(input.target, input.intent, input.filters, input.context);
    return {
      findings: gathered.sources.map((source) => ({
        content: source.excerpt ?? '',
        sources: [source],
        title: source.title ?? source.domain,
      })),
      limits: gathered.limits,
      query: gathered.query,
    };
  }

  /** S4-E2: obsolescence, outdated practice, contradiction or nuance in a passage. */
  async critique(input: CritiqueInput): Promise<CritiqueResult> {
    const text = input.target.text?.trim();
    if (!text) throw new InvalidResearchRequestError('target.text is required for a critique.');
    const gathered = await this.gather(
      { text, topic: input.target.topic },
      input.intent,
      input.filters,
      input.context,
    );
    if (gathered.sources.length === 0) {
      return {
        consultedSources: [],
        findings: [],
        limits: [...gathered.limits, 'No external source was found: the passage was not checked.'],
        query: gathered.query,
      };
    }

    const drafts = await this.deps.analyst.critique({
      domain: input.context?.domain,
      intent: input.intent,
      referenceDate: this.referenceDay(input.context),
      sources: gathered.sources,
      text,
      topic: input.target.topic,
    });

    const byUrl = new Map(gathered.sources.map((source) => [source.url, source]));
    const findings: CritiqueFinding[] = [];
    let rejected = 0;
    for (const draft of drafts) {
      const passage = locatePassage(text, draft.passage);
      const evidence = draft.evidence.filter((item) => byUrl.has(item.url));
      if (!passage || evidence.length === 0) {
        rejected += 1;
        continue;
      }
      const confidence = clamp(draft.confidence);
      findings.push({
        alternative: draft.alternative?.trim() || undefined,
        comparison: draft.comparison,
        confidence,
        content: draft.content,
        decision: draft.decision,
        evidence,
        kind: draft.kind,
        lowConfidence: confidence < LOW_CONFIDENCE_THRESHOLD,
        passage,
        reason: draft.reason,
        sources: uniqueSources(evidence.map((item) => byUrl.get(item.url)!)),
        title: draft.title,
      });
    }
    return {
      consultedSources: gathered.sources,
      findings,
      limits: withRejected(gathered.limits, rejected, 'passage or source'),
      query: gathered.query,
    };
  }

  /** S4-E3: classify what external sources bring compared with what is already known. */
  async propose(input: EnrichmentInput): Promise<EnrichmentResult> {
    const known = input.knownContext ?? [];
    const ids = new Set<string>();
    for (const item of known) {
      if (ids.has(item.id))
        throw new InvalidResearchRequestError(`knownContext id "${item.id}" is duplicated.`);
      ids.add(item.id);
    }
    const gathered = await this.gather(input.target, input.intent, input.filters, input.context);
    if (gathered.sources.length === 0) {
      return {
        consultedSources: [],
        findings: [],
        limits: [...gathered.limits, 'No external source was found: nothing can be proposed.'],
        query: gathered.query,
      };
    }

    const drafts = await this.deps.analyst.classify({
      domain: input.context?.domain,
      goal: input.context?.goal,
      intent: input.intent,
      known,
      level: input.context?.level,
      referenceDate: this.referenceDay(input.context),
      sources: gathered.sources,
      target: input.target,
    });

    const byUrl = new Map(gathered.sources.map((source) => [source.url, source]));
    const hasTargetText = Boolean(input.target.text?.trim());
    const findings: EnrichmentFinding[] = [];
    let rejected = 0;
    for (const draft of drafts) {
      const sources = uniqueSources(
        draft.sourceUrls.flatMap((url) => (byUrl.has(url) ? [byUrl.get(url)!] : [])),
      );
      const relatedKnownIds = [...new Set(draft.relatedKnownIds.filter((id) => ids.has(id)))];
      const needsReference = draft.decision === 'already_known' || draft.decision === 'replace';
      if (
        sources.length === 0 ||
        (needsReference && relatedKnownIds.length === 0 && !hasTargetText)
      ) {
        rejected += 1;
        continue;
      }
      const confidence = clamp(draft.confidence);
      findings.push({
        confidence,
        content: draft.content,
        decision: draft.decision,
        lowConfidence: confidence < LOW_CONFIDENCE_THRESHOLD,
        reason: draft.reason,
        relatedKnownIds,
        sources,
        title: draft.title,
      });
    }
    return {
      consultedSources: gathered.sources,
      findings,
      limits: withRejected(gathered.limits, rejected, 'source or known item'),
      query: gathered.query,
    };
  }

  private async gather(
    target: ResearchTarget,
    intent: ResearchIntent,
    filters: ResearchFilters = {},
    context: ResearchContext = {},
  ): Promise<Gathered> {
    validateFilters(filters);
    if (context.referenceDate !== undefined)
      assertDay(context.referenceDate, 'context.referenceDate');
    const query = buildQuery(target, intent, filters.language, context.domain, this.now());
    const maxResults = filters.maxResults ?? DEFAULT_MAX_RESULTS;
    const allowed = filters.allowedDomains ?? [];
    const denied = filters.deniedDomains ?? [];

    const raw = await this.deps.webSearch.search({
      after: filters.after,
      excludeDomains: denied,
      includeDomains: allowed,
      language: filters.language,
      // Ask for a few more results than needed: some are filtered out below.
      maxResults: Math.min(10, maxResults + 4),
      query,
    });

    const referenceDate = new Date(`${this.referenceDay(context)}T00:00:00Z`);
    const seen = new Set<string>();
    const limits: string[] = [];
    let offTopic = 0;
    let tooOld = 0;
    let outsideDomains = 0;
    const sources: QualifiedSource[] = [];
    for (const result of raw) {
      const source = qualifySource(result, { referenceDate, volatility: context.volatility });
      if (!source || seen.has(source.url)) continue;
      seen.add(source.url);
      // Providers may ignore domain filters: S4 enforces them itself.
      if (
        denied.some((pattern) => matchesDomain(source.domain, pattern)) ||
        (allowed.length > 0 && !allowed.some((pattern) => matchesDomain(source.domain, pattern)))
      ) {
        outsideDomains += 1;
        continue;
      }
      if (source.relevance < MIN_RELEVANCE) {
        offTopic += 1;
        continue;
      }
      if (filters.after && source.publishedAt && source.publishedAt < filters.after) {
        tooOld += 1;
        continue;
      }
      sources.push(source);
    }
    sources.sort((left, right) => right.relevance - left.relevance);
    const kept = sources.slice(0, maxResults);

    if (offTopic) limits.push(`${offTopic} off-topic result(s) were discarded.`);
    if (outsideDomains)
      limits.push(`${outsideDomains} result(s) outside the domain filters were discarded.`);
    if (tooOld)
      limits.push(`${tooOld} result(s) published before ${filters.after} were discarded.`);
    const undated = kept.filter((source) => !source.dateKnown).length;
    if (undated) limits.push(`${undated} source(s) have no known publication date.`);
    if (kept.length === 0) limits.push('The search returned no usable source.');
    return { limits, query, sources: kept };
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  private referenceDay(context: ResearchContext = {}): string {
    return context.referenceDate ?? this.now().toISOString().slice(0, 10);
  }
}

const INTENT_HINTS: Record<ResearchIntent, { en: string; fr: string }> = {
  check_freshness: { en: 'current recommendations', fr: 'recommandations actuelles' },
  deepen: { en: '', fr: '' },
  detect_contradictions: { en: 'criticism limitations', fr: 'critiques limites' },
  find_updates: { en: 'latest changes', fr: 'nouveautés' },
};

/** Builds a short web query from the target. The provider caps query length, so the text is cut. */
export function buildQuery(
  target: ResearchTarget,
  intent: ResearchIntent,
  language: string | undefined,
  domain: string | undefined,
  now: Date,
): string {
  const topic = target.topic?.replace(/\s+/g, ' ').trim() ?? '';
  const text = target.text?.replace(/\s+/g, ' ').trim() ?? '';
  if (!topic && !text)
    throw new InvalidResearchRequestError('target.text or target.topic is required.');
  const hint = INTENT_HINTS[intent][language?.toLowerCase().startsWith('fr') ? 'fr' : 'en'];
  const year = intent === 'find_updates' ? String(now.getUTCFullYear()) : '';
  const excerpt = text
    ? cutAtWord(text, topic ? QUERY_TEXT_CHARACTERS / 2 : QUERY_TEXT_CHARACTERS)
    : '';
  return [topic, domain?.trim(), excerpt, hint, year].filter(Boolean).join(' ').slice(0, 400);
}

function cutAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return space > max / 2 ? cut.slice(0, space) : cut;
}

function validateFilters(filters: ResearchFilters): void {
  if (filters.after !== undefined) assertDay(filters.after, 'filters.after');
  if (
    filters.maxResults !== undefined &&
    (!Number.isInteger(filters.maxResults) || filters.maxResults < 1 || filters.maxResults > 10)
  )
    throw new InvalidResearchRequestError(
      'filters.maxResults must be a whole number from 1 to 10.',
    );
}

function assertDay(value: string, field: string): void {
  if (!DATE_PATTERN.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)))
    throw new InvalidResearchRequestError(`${field} must be a date formatted YYYY-MM-DD.`);
}

/**
 * Returns the passage as it appears in the text when the model quoted it
 * faithfully (whitespace and case may differ), otherwise undefined.
 */
export function locatePassage(text: string, passage: string): string | undefined {
  const wanted = passage.replace(/\s+/g, ' ').trim().toLowerCase();
  if (wanted.length === 0) return undefined;
  // Map every character of the whitespace-collapsed text back to the original.
  let collapsed = '';
  const origin: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (/\s/.test(char)) {
      if (collapsed.endsWith(' ') || collapsed.length === 0) continue;
      collapsed += ' ';
      origin.push(index);
    } else {
      // Some characters lower-case to several code units (İ → i̇): map each one.
      for (const unit of char.toLowerCase()) {
        collapsed += unit;
        origin.push(index);
      }
    }
  }
  const start = collapsed.indexOf(wanted);
  if (start === -1) return undefined;
  const end = start + wanted.length - 1;
  return text.slice(origin[start], origin[end]! + 1);
}

function uniqueSources(sources: QualifiedSource[]): QualifiedSource[] {
  const seen = new Set<string>();
  return sources.filter((source) => !seen.has(source.url) && seen.add(source.url));
}

function clamp(value: number): number {
  return Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
}

function withRejected(limits: string[], rejected: number, what: string): string[] {
  return rejected
    ? [...limits, `${rejected} model finding(s) were discarded: invalid ${what} reference.`]
    : limits;
}
