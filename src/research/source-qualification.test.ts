import { describe, expect, it } from 'vitest';

import {
  classifySourceType,
  domainOf,
  freshnessHint,
  matchesDomain,
  normalizeDate,
  qualifySource,
  reliabilityHint,
} from './source-qualification.js';

const reference = new Date('2026-12-10T00:00:00Z');

describe('classifySourceType', () => {
  it.each([
    ['https://www.service-public.fr/particuliers/vosdroits/F1', 'official'],
    ['https://www.cdc.gov/flu/index.html', 'official'],
    ['https://www.w3.org/TR/wcag/', 'official'],
    ['https://developer.mozilla.org/fr/docs/Web/HTML', 'documentation'],
    ['https://docs.python.org/3/library/asyncio.html', 'documentation'],
    ['https://example.com/docs/getting-started', 'documentation'],
    ['https://stackoverflow.com/questions/1', 'forum'],
    ['https://www.reddit.com/r/learnprogramming/comments/x', 'forum'],
    ['https://forum.example.net/t/topic/12', 'forum'],
    ['https://www.youtube.com/watch?v=abc', 'video'],
    ['https://youtu.be/abc', 'video'],
    ['https://fr.wikipedia.org/wiki/HTTP', 'article'],
    ['https://blog.example.com/post', 'article'],
    ['https://example.com/blog/2024/post', 'article'],
    ['https://example.com/about', 'other'],
  ])('classifies %s as %s', (url, type) => {
    expect(classifySourceType(url)).toBe(type);
  });
});

describe('domain helpers', () => {
  it('normalizes the host and refuses non-HTTP URLs', () => {
    expect(domainOf('https://WWW.Example.org/a')).toBe('example.org');
    expect(domainOf('ftp://example.org/a')).toBeUndefined();
    expect(domainOf('not a url')).toBeUndefined();
  });

  it('matches a domain and its subdomains only', () => {
    expect(matchesDomain('docs.example.org', 'example.org')).toBe(true);
    expect(matchesDomain('example.org', 'https://www.example.org/path')).toBe(true);
    expect(matchesDomain('badexample.org', 'example.org')).toBe(false);
    expect(matchesDomain('example.org', '  ')).toBe(false);
  });
});

describe('freshness and reliability', () => {
  it('normalizes provider dates and flags unknown ones', () => {
    expect(normalizeDate('Mon, 03 Nov 2025 10:00:00 GMT')).toBe('2025-11-03');
    expect(normalizeDate('2024-02-10')).toBe('2024-02-10');
    expect(normalizeDate('yesterday')).toBeUndefined();
    expect(normalizeDate(undefined)).toBeUndefined();
  });

  it('halves freshness every half-life and depends on the field volatility', () => {
    expect(freshnessHint('2026-12-10', reference)).toBe(1);
    expect(freshnessHint('2027-01-10', reference)).toBe(1);
    expect(freshnessHint('2025-12-10', reference)).toBe(0.5);
    expect(freshnessHint('2025-12-10', reference, 'fast')).toBe(0.25);
    expect(freshnessHint('2025-12-10', reference, 'slow')).toBe(0.79);
    expect(freshnessHint(undefined, reference)).toBeNull();
  });

  it('never presents a source as certain', () => {
    expect(reliabilityHint('official', true, 'https://x.gov')).toBe(0.85);
    expect(reliabilityHint('forum', false, 'http://x.net')).toBe(0.25);
    expect(reliabilityHint('official', true, 'https://x.gov')).toBeLessThan(1);
  });
});

describe('qualifySource', () => {
  it('builds a qualified source from a raw provider result', () => {
    expect(
      qualifySource(
        {
          content: '  An   official   page. ',
          publishedDate: '2026-06-13',
          score: 1.4,
          title: ' Title ',
          url: 'https://www.example.gov/page',
        },
        { referenceDate: reference },
      ),
    ).toEqual({
      dateKnown: true,
      domain: 'example.gov',
      excerpt: 'An official page.',
      freshnessHint: 0.71,
      publishedAt: '2026-06-13',
      relevance: 1,
      reliabilityHint: 0.85,
      sourceType: 'official',
      title: 'Title',
      url: 'https://www.example.gov/page',
    });
  });

  it('keeps an undated source, flags it and defaults relevance', () => {
    const source = qualifySource({ url: 'https://example.com/a' }, { referenceDate: reference });
    expect(source).toMatchObject({ dateKnown: false, freshnessHint: null, relevance: 0.5 });
    expect(source?.excerpt).toBeUndefined();
    expect(source?.title).toBeUndefined();
  });

  it('drops a result without an HTTP URL', () => {
    expect(qualifySource({ url: 'javascript:alert(1)' }, { referenceDate: reference })).toBe(
      undefined,
    );
  });
});
