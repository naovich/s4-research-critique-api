import { describe, expect, it, vi } from 'vitest';

import { MockResearchAnalystAdapter } from './adapters/mock-research-analyst.adapter.js';
import { MockWebSearchAdapter } from './adapters/mock-web-search.adapter.js';
import type { ResearchAnalystPort } from './ports/research-analyst.port.js';
import type { RawSearchResult, WebSearchPort } from './ports/web-search.port.js';
import { InvalidResearchRequestError } from './research.errors.js';
import { buildQuery, locatePassage, ResearchService } from './research.service.js';

const now = () => new Date('2026-12-10T12:00:00Z');

function fixedSearch(
  results: RawSearchResult[],
): WebSearchPort & { search: ReturnType<typeof vi.fn> } {
  return { search: vi.fn(async () => results) };
}

function analyst(overrides: Partial<ResearchAnalystPort> = {}): ResearchAnalystPort {
  return {
    classify: vi.fn(async () => []),
    critique: vi.fn(async () => []),
    ...overrides,
  };
}

const official = {
  content: 'The 2026 guideline replaces the former rule.',
  publishedDate: '2026-03-01',
  score: 0.9,
  title: 'Guideline 2026',
  url: 'https://www.health.gouv.fr/guideline',
};
const forum = {
  content: 'I think...',
  score: 0.6,
  title: 'Thread',
  url: 'https://reddit.com/r/x/1',
};
const old = {
  publishedDate: '2015-01-01',
  score: 0.8,
  title: 'Old',
  url: 'https://example.com/old',
};
const offTopic = { score: 0.1, title: 'Shop', url: 'https://shop.example.com/x' };

describe('ResearchService.search', () => {
  it('returns qualified sources sorted by relevance and reports discarded ones', async () => {
    const webSearch = fixedSearch([forum, offTopic, official, official, old]);
    const service = new ResearchService({ analyst: analyst(), now, webSearch });

    const result = await service.search({
      filters: { after: '2020-01-01', language: 'fr', maxResults: 3 },
      intent: 'check_freshness',
      target: { topic: 'Vaccination' },
    });

    expect(webSearch.search).toHaveBeenCalledWith({
      after: '2020-01-01',
      excludeDomains: [],
      includeDomains: [],
      language: 'fr',
      maxResults: 7,
      query: 'Vaccination recommandations actuelles',
    });
    expect(result.findings.map((finding) => finding.sources[0]!.url)).toEqual([
      official.url,
      forum.url,
    ]);
    expect(result.findings[0]).toMatchObject({
      content: official.content,
      title: official.title,
    });
    expect(result.findings[1]!.sources[0]).toMatchObject({ dateKnown: false, sourceType: 'forum' });
    expect(result.limits).toEqual([
      '1 off-topic result(s) were discarded.',
      '1 result(s) published before 2020-01-01 were discarded.',
      '1 source(s) have no known publication date.',
    ]);
  });

  it('enforces domain filters even when the provider ignores them', async () => {
    const service = new ResearchService({
      analyst: analyst(),
      now,
      webSearch: fixedSearch([official, forum, old]),
    });

    const allowed = await service.search({
      filters: { allowedDomains: ['gouv.fr'] },
      intent: 'deepen',
      target: { topic: 'x' },
    });
    expect(allowed.findings.map((finding) => finding.sources[0]!.domain)).toEqual([
      'health.gouv.fr',
    ]);
    expect(allowed.limits).toContain('2 result(s) outside the domain filters were discarded.');

    const denied = await service.search({
      filters: { deniedDomains: ['reddit.com'] },
      intent: 'deepen',
      target: { topic: 'x' },
    });
    expect(denied.findings.map((finding) => finding.sources[0]!.domain)).not.toContain(
      'reddit.com',
    );
  });

  it('reports an empty search and uses the title as fallback', async () => {
    const empty = new ResearchService({ analyst: analyst(), now, webSearch: fixedSearch([]) });
    expect((await empty.search({ intent: 'deepen', target: { topic: 'x' } })).limits).toEqual([
      'The search returned no usable source.',
    ]);

    const untitled = new ResearchService({
      analyst: analyst(),
      now,
      webSearch: fixedSearch([{ score: 0.9, url: 'https://example.org/a' }]),
    });
    const result = await untitled.search({ intent: 'deepen', target: { topic: 'x' } });
    expect(result.findings[0]).toMatchObject({ content: '', title: 'example.org' });
  });

  it('applies the field volatility and reference date to freshness', async () => {
    const service = new ResearchService({
      analyst: analyst(),
      now,
      webSearch: fixedSearch([{ ...official, publishedDate: '2025-12-10' }]),
    });
    const result = await service.search({
      context: { referenceDate: '2026-12-10', volatility: 'fast' },
      intent: 'deepen',
      target: { topic: 'x' },
    });
    expect(result.findings[0]!.sources[0]!.freshnessHint).toBe(0.25);
  });

  it.each([
    [{ target: {}, intent: 'deepen' }, 'target.text or target.topic is required.'],
    [{ target: { topic: '  ' }, intent: 'deepen' }, 'target.text or target.topic is required.'],
    [
      { target: { topic: 'x' }, intent: 'deepen', filters: { after: '2026-13-45' } },
      'filters.after must be a date formatted YYYY-MM-DD.',
    ],
    [
      { target: { topic: 'x' }, intent: 'deepen', filters: { maxResults: 0 } },
      'filters.maxResults must be a whole number from 1 to 10.',
    ],
    [
      { target: { topic: 'x' }, intent: 'deepen', context: { referenceDate: 'today' } },
      'context.referenceDate must be a date formatted YYYY-MM-DD.',
    ],
  ])('refuses an invalid request %#', async (input, message) => {
    const service = new ResearchService({ analyst: analyst(), now, webSearch: fixedSearch([]) });
    await expect(service.search(input as never)).rejects.toThrow(
      new InvalidResearchRequestError(message),
    );
  });
});

describe('buildQuery', () => {
  it('combines topic, field, a cut excerpt, the intent hint and the year', () => {
    const text = `${'word '.repeat(100)}end`;
    const query = buildQuery({ text, topic: 'HTTP' }, 'find_updates', 'en', 'web', now());
    expect(query.startsWith('HTTP web word')).toBe(true);
    expect(query.endsWith('latest changes 2026')).toBe(true);
    expect(query.length).toBeLessThanOrEqual(400);
    expect(
      buildQuery({ text: 'a'.repeat(500) }, 'deepen', undefined, undefined, now()),
    ).toHaveLength(280);
  });
});

describe('locatePassage', () => {
  it('finds a passage despite whitespace and case differences', () => {
    const text = 'First   sentence.\nThe Rule  applies\nto all. Last.';
    expect(locatePassage(text, 'the rule applies to all.')).toBe('The Rule  applies\nto all.');
    expect(locatePassage(text, 'invented passage')).toBeUndefined();
    expect(locatePassage(text, '   ')).toBeUndefined();
    expect(locatePassage('İstanbul est la capitale. Paris aussi.', 'est la capitale.')).toBe(
      'est la capitale.',
    );
  });
});

describe('ResearchService.critique', () => {
  const text = 'Antibiotics cure the flu. Rest helps recovery.';

  it('keeps grounded findings and discards those without a passage or source', async () => {
    const critique = vi.fn(async () => [
      {
        alternative: 'Antivirals may be prescribed.',
        comparison: {
          changed: 'Antivirals now.',
          context: 'Bacterial complications.',
          stillTrue: 'Rest.',
        },
        confidence: 0.82,
        content: 'Antibiotics do not act on viruses.',
        decision: 'replace' as const,
        evidence: [
          { quote: 'replaces the former rule', url: official.url },
          { quote: 'invented', url: 'https://invented.example/x' },
        ],
        kind: 'obsolete' as const,
        passage: 'antibiotics cure the flu.',
        reason: 'Recent guideline.',
        title: 'Obsolete claim',
      },
      {
        confidence: 1.7,
        content: 'x',
        decision: 'annotate' as const,
        evidence: [{ quote: 'q', url: official.url }],
        kind: 'nuance' as const,
        passage: 'not in the text',
        reason: 'x',
        title: 'x',
      },
      {
        confidence: 0.3,
        content: 'Rest is one factor among others.',
        decision: 'annotate' as const,
        evidence: [{ quote: 'q', url: 'https://invented.example/x' }],
        kind: 'nuance' as const,
        passage: 'Rest helps recovery.',
        reason: 'x',
        title: 'x',
      },
      {
        alternative: '  ',
        confidence: 0.3,
        content: 'Rest is one factor among others.',
        decision: 'annotate' as const,
        evidence: [{ quote: 'I think', url: forum.url }],
        kind: 'nuance' as const,
        passage: 'Rest helps recovery.',
        reason: 'A forum adds a condition.',
        title: 'Nuance',
      },
    ]);
    const service = new ResearchService({
      analyst: analyst({ critique }),
      now,
      webSearch: fixedSearch([official, forum]),
    });

    const result = await service.critique({
      context: { domain: 'medicine' },
      intent: 'check_freshness',
      target: { text, topic: 'Flu' },
    });

    expect(critique).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'medicine',
        intent: 'check_freshness',
        referenceDate: '2026-12-10',
        text,
        topic: 'Flu',
      }),
    );
    expect(result.findings).toHaveLength(2);
    expect(result.findings[0]).toMatchObject({
      alternative: 'Antivirals may be prescribed.',
      comparison: {
        changed: 'Antivirals now.',
        context: 'Bacterial complications.',
        stillTrue: 'Rest.',
      },
      confidence: 0.82,
      decision: 'replace',
      evidence: [{ quote: 'replaces the former rule', url: official.url }],
      kind: 'obsolete',
      lowConfidence: false,
      passage: 'Antibiotics cure the flu.',
    });
    expect(result.findings[0]!.sources.map((source) => source.url)).toEqual([official.url]);
    expect(result.findings[1]).toMatchObject({ alternative: undefined, lowConfidence: true });
    expect(result.consultedSources).toHaveLength(2);
    expect(result.limits).toContain(
      '2 model finding(s) were discarded: invalid passage or source reference.',
    );
  });

  it('does not call the model when no source was found', async () => {
    const critique = vi.fn();
    const service = new ResearchService({
      analyst: analyst({ critique }),
      now,
      webSearch: fixedSearch([offTopic]),
    });
    const result = await service.critique({ intent: 'detect_contradictions', target: { text } });
    expect(critique).not.toHaveBeenCalled();
    expect(result.findings).toEqual([]);
    expect(result.limits).toContain('No external source was found: the passage was not checked.');
  });

  it('requires a text', async () => {
    const service = new ResearchService({ analyst: analyst(), now, webSearch: fixedSearch([]) });
    await expect(
      service.critique({ intent: 'check_freshness', target: { text: ' ' } }),
    ).rejects.toThrow('target.text is required for a critique.');
  });
});

describe('ResearchService.propose', () => {
  const known = [
    { id: 'n1', text: 'The former rule.', title: 'Rule' },
    { id: 'n2', text: 'Other notion.' },
  ];

  it('keeps decisions with valid sources and known references', async () => {
    const classify = vi.fn(async () => [
      {
        confidence: 0.9,
        content: 'New rule.',
        decision: 'replace' as const,
        reason: 'Guideline changed.',
        relatedKnownIds: ['n1', 'n1', 'unknown'],
        sourceUrls: [official.url, official.url],
        title: 'New rule',
      },
      {
        confidence: 0.5,
        content: 'x',
        decision: 'already_known' as const,
        reason: 'x',
        relatedKnownIds: ['unknown'],
        sourceUrls: [official.url],
        title: 'x',
      },
      {
        confidence: 0.4,
        content: 'x',
        decision: 'add' as const,
        reason: 'x',
        relatedKnownIds: [],
        sourceUrls: ['https://invented.example/x'],
        title: 'x',
      },
      {
        confidence: -1,
        content: 'Advanced detail.',
        decision: 'deepen' as const,
        reason: 'Advanced.',
        relatedKnownIds: [],
        sourceUrls: [forum.url],
        title: 'Detail',
      },
    ]);
    const service = new ResearchService({
      analyst: analyst({ classify }),
      now,
      webSearch: fixedSearch([official, forum]),
    });

    const result = await service.propose({
      context: { goal: 'exam', level: 'beginner' },
      intent: 'find_updates',
      knownContext: known,
      target: { topic: 'Rule' },
    });

    expect(classify).toHaveBeenCalledWith(
      expect.objectContaining({ goal: 'exam', known, level: 'beginner' }),
    );
    expect(result.findings).toHaveLength(2);
    expect(result.findings[0]).toMatchObject({
      decision: 'replace',
      lowConfidence: false,
      relatedKnownIds: ['n1'],
    });
    expect(result.findings[0]!.sources).toHaveLength(1);
    expect(result.findings[1]).toMatchObject({
      confidence: 0,
      decision: 'deepen',
      lowConfidence: true,
    });
    expect(result.limits).toContain(
      '2 model finding(s) were discarded: invalid source or known item reference.',
    );
  });

  it('accepts a replacement that refers to the target text', async () => {
    const service = new ResearchService({
      analyst: analyst({
        classify: vi.fn(async () => [
          {
            confidence: 0.7,
            content: 'x',
            decision: 'replace' as const,
            reason: 'x',
            relatedKnownIds: [],
            sourceUrls: [official.url],
            title: 'x',
          },
        ]),
      }),
      now,
      webSearch: fixedSearch([official]),
    });
    const result = await service.propose({ intent: 'check_freshness', target: { text: 'Old.' } });
    expect(result.findings).toHaveLength(1);
  });

  it('refuses duplicated known ids and returns nothing without sources', async () => {
    const service = new ResearchService({ analyst: analyst(), now, webSearch: fixedSearch([]) });
    await expect(
      service.propose({
        intent: 'deepen',
        knownContext: [known[0]!, known[0]!],
        target: { topic: 'x' },
      }),
    ).rejects.toThrow('knownContext id "n1" is duplicated.');
    const result = await service.propose({ intent: 'deepen', target: { topic: 'x' } });
    expect(result.findings).toEqual([]);
    expect(result.limits).toContain('No external source was found: nothing can be proposed.');
  });
});

describe('mock adapters', () => {
  const service = new ResearchService({
    analyst: new MockResearchAnalystAdapter(),
    now,
    webSearch: new MockWebSearchAdapter(),
  });

  it('cover every source type offline', async () => {
    const result = await service.search({ intent: 'deepen', target: { topic: 'Éléments HTML' } });
    expect(new Set(result.findings.map((f) => f.sources[0]!.sourceType))).toEqual(
      new Set(['official', 'documentation', 'article', 'forum', 'video']),
    );
    expect(result.limits).toContain('1 off-topic result(s) were discarded.');
  });

  it('produce a grounded critique', async () => {
    const freshness = await service.critique({
      intent: 'check_freshness',
      target: { text: 'Use tables for layout. They are fine.' },
    });
    expect(freshness.findings[0]).toMatchObject({
      kind: 'outdated_practice',
      passage: 'Use tables for layout.',
    });
    const contradiction = await service.critique({
      intent: 'detect_contradictions',
      target: { text: 'No final punctuation' },
    });
    expect(contradiction.findings[0]).toMatchObject({
      kind: 'nuance',
      passage: 'No final punctuation',
    });
  });

  it('classify findings against known items', async () => {
    const result = await service.propose({
      intent: 'deepen',
      knownContext: [{ id: 'k1', text: 'x', title: 'Documentation reading' }],
      target: { topic: 'Accessibility' },
    });
    expect(result.findings.map((finding) => finding.decision)).toEqual([
      'add',
      'already_known',
      'deepen',
    ]);
    expect(result.findings[1]!.relatedKnownIds).toEqual(['k1']);

    const updates = await service.propose({ intent: 'find_updates', target: { topic: 'x' } });
    expect(updates.findings.every((finding) => finding.decision === 'add')).toBe(true);
  });

  it('returns no critique when the analyst has no source', async () => {
    expect(
      await new MockResearchAnalystAdapter().critique({
        intent: 'check_freshness',
        referenceDate: '2026-12-10',
        sources: [],
        text: 'x',
      }),
    ).toEqual([]);
  });
});
