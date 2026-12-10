import type {
  CritiqueDraft,
  CritiqueRequest,
  EnrichmentDraft,
  EnrichmentRequest,
  ResearchAnalystPort,
} from '../ports/research-analyst.port.js';

const MAX_MOCK_FINDINGS = 3;

/** Deterministic offline analyst: same input, same drafts, no network. */
export class MockResearchAnalystAdapter implements ResearchAnalystPort {
  async critique(request: CritiqueRequest): Promise<CritiqueDraft[]> {
    const source = request.sources[0];
    if (!source) return [];
    const passage = firstSentence(request.text);
    const isFreshness = request.intent === 'check_freshness';
    return [
      {
        alternative: isFreshness
          ? `Follow the current recommendation described by ${source.domain}.`
          : undefined,
        comparison: isFreshness
          ? {
              changed: `${source.domain} recommends a newer approach.`,
              context: 'The former approach may remain in legacy material.',
              stillTrue: 'The goal described by the passage is unchanged.',
            }
          : undefined,
        confidence: isFreshness ? 0.6 : 0.55,
        content: isFreshness
          ? 'This passage describes an approach that a more recent source presents as superseded.'
          : 'A recent source adds a condition under which this passage does not fully hold.',
        decision: 'annotate',
        evidence: [
          { quote: (source.excerpt ?? source.title ?? source.url).slice(0, 200), url: source.url },
        ],
        kind: isFreshness ? 'outdated_practice' : 'nuance',
        passage,
        reason: isFreshness
          ? `The source published on ${source.publishedAt ?? 'an unknown date'} describes a newer practice.`
          : 'The source qualifies the statement without contradicting it.',
        title: isFreshness ? 'Practice possibly outdated' : 'Nuance to add',
      },
    ];
  }

  async classify(request: EnrichmentRequest): Promise<EnrichmentDraft[]> {
    return request.sources.slice(0, MAX_MOCK_FINDINGS).map((source, index) => {
      const known = request.known.find((item) => sharesWord(item.title ?? item.text, source.title));
      if (known) {
        return {
          confidence: 0.7,
          content: source.excerpt ?? source.title ?? source.url,
          decision: 'already_known' as const,
          reason: `The known item "${known.title ?? known.id}" already covers this information.`,
          relatedKnownIds: [known.id],
          sourceUrls: [source.url],
          title: source.title ?? source.domain,
        };
      }
      const decision =
        source.sourceType === 'forum'
          ? ('ignore' as const)
          : request.intent === 'deepen' && index > 0
            ? ('deepen' as const)
            : ('add' as const);
      return {
        confidence: decision === 'ignore' ? 0.4 : 0.65,
        content: source.excerpt ?? source.title ?? source.url,
        decision,
        reason:
          decision === 'ignore'
            ? 'A discussion thread is not a sufficient source on its own.'
            : decision === 'deepen'
              ? 'Useful but more advanced than the requested target.'
              : 'New information related to the target and supported by the source.',
        relatedKnownIds: [],
        sourceUrls: [source.url],
        title: source.title ?? source.domain,
      };
    });
  }
}

function firstSentence(text: string): string {
  const trimmed = text.trim();
  const match = /^[\s\S]*?[.!?](?=\s|$)/.exec(trimmed);
  return (match?.[0] ?? trimmed).slice(0, 300);
}

function sharesWord(left: string | undefined, right: string | undefined): boolean {
  if (!left || !right) return false;
  const words = (value: string) =>
    new Set(
      value
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter((word) => word.length >= 5),
    );
  const rightWords = words(right);
  return [...words(left)].some((word) => rightWords.has(word));
}
