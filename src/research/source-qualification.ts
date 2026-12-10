import type { DomainVolatility, QualifiedSource, SourceType } from '../domain/research-types.js';
import type { RawSearchResult } from './ports/web-search.port.js';

const DAY_MS = 86_400_000;
const MAX_EXCERPT_CHARACTERS = 600;

/** Freshness halves after this many days. Fast-moving fields age sooner. */
export const FRESHNESS_HALF_LIFE_DAYS: Record<DomainVolatility, number> = {
  fast: 180,
  normal: 365,
  slow: 1_095,
};

const BASE_RELIABILITY: Record<SourceType, number> = {
  article: 0.6,
  documentation: 0.8,
  forum: 0.35,
  official: 0.85,
  other: 0.5,
  video: 0.45,
};

const OFFICIAL_SUFFIXES = ['.gov', '.gouv.fr', '.gov.uk', '.europa.eu', '.int', '.edu', '.ac.uk'];
const OFFICIAL_HOSTS = [
  'w3.org',
  'ietf.org',
  'iso.org',
  'who.int',
  'legifrance.gouv.fr',
  'service-public.fr',
  'insee.fr',
  'has-sante.fr',
];
const DOCUMENTATION_HOSTS = ['developer.mozilla.org', 'readthedocs.io', 'learn.microsoft.com'];
const FORUM_HOSTS = [
  'reddit.com',
  'stackoverflow.com',
  'stackexchange.com',
  'quora.com',
  'news.ycombinator.com',
  'discord.com',
];
const VIDEO_HOSTS = ['youtube.com', 'youtu.be', 'vimeo.com', 'dailymotion.com', 'tiktok.com'];
const ARTICLE_HOSTS = ['medium.com', 'substack.com', 'dev.to', 'wikipedia.org', 'hashnode.dev'];

/** Returns the lower-case host without `www.`, or undefined for a non-HTTP URL. */
export function domainOf(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    return parsed.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return undefined;
  }
}

/** True when `domain` is `pattern` or one of its subdomains. */
export function matchesDomain(domain: string, pattern: string): boolean {
  const normalized = pattern
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '');
  return normalized.length > 0 && (domain === normalized || domain.endsWith(`.${normalized}`));
}

function hostIn(domain: string, hosts: string[]): boolean {
  return hosts.some((host) => matchesDomain(domain, host));
}

/** Classifies a source from its URL. The type is a hint: S4 never reads the page itself. */
export function classifySourceType(url: string): SourceType {
  const domain = domainOf(url) ?? '';
  const path = (() => {
    try {
      return new URL(url).pathname.toLowerCase();
    } catch {
      return '';
    }
  })();
  if (hostIn(domain, VIDEO_HOSTS)) return 'video';
  if (hostIn(domain, FORUM_HOSTS) || /^(forum|forums|community|discuss)\./.test(domain))
    return 'forum';
  if (/\/(forum|forums|community|discussions?|t)\//.test(path) && !domain.startsWith('docs.'))
    return 'forum';
  if (OFFICIAL_SUFFIXES.some((suffix) => domain.endsWith(suffix)) || hostIn(domain, OFFICIAL_HOSTS))
    return 'official';
  if (
    hostIn(domain, DOCUMENTATION_HOSTS) ||
    /^(docs|developer|developers|learn|api)\./.test(domain) ||
    /\/(docs|documentation|reference|manual)(\/|$)/.test(path)
  )
    return 'documentation';
  if (
    hostIn(domain, ARTICLE_HOSTS) ||
    /^(blog|news|magazine)\./.test(domain) ||
    /\/(blog|news|articles?|posts?)\//.test(path)
  )
    return 'article';
  return 'other';
}

/** Parses a provider date into YYYY-MM-DD, or undefined when it is missing or unparseable. */
export function normalizeDate(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const time = Date.parse(raw);
  if (Number.isNaN(time)) return undefined;
  return new Date(time).toISOString().slice(0, 10);
}

/** 1 for a source published today or later, halving every half-life. Null when the date is unknown. */
export function freshnessHint(
  publishedAt: string | undefined,
  referenceDate: Date,
  volatility: DomainVolatility = 'normal',
): number | null {
  if (!publishedAt) return null;
  const ageDays = Math.max(0, (referenceDate.getTime() - Date.parse(publishedAt)) / DAY_MS);
  return round(0.5 ** (ageDays / FRESHNESS_HALF_LIFE_DAYS[volatility]));
}

/** Indicative reliability, clamped to [0.05, 0.95] so that no source is ever presented as certain. */
export function reliabilityHint(sourceType: SourceType, dateKnown: boolean, url: string): number {
  let hint = BASE_RELIABILITY[sourceType];
  if (!dateKnown) hint -= 0.05;
  if (url.startsWith('http://')) hint -= 0.05;
  return round(Math.min(0.95, Math.max(0.05, hint)));
}

export function qualifySource(
  raw: RawSearchResult,
  options: { referenceDate: Date; volatility?: DomainVolatility },
): QualifiedSource | undefined {
  const domain = domainOf(raw.url);
  if (!domain) return undefined;
  const publishedAt = normalizeDate(raw.publishedDate);
  const sourceType = classifySourceType(raw.url);
  const excerpt = raw.content?.replace(/\s+/g, ' ').trim().slice(0, MAX_EXCERPT_CHARACTERS);
  return {
    dateKnown: publishedAt !== undefined,
    domain,
    excerpt: excerpt || undefined,
    freshnessHint: freshnessHint(publishedAt, options.referenceDate, options.volatility),
    publishedAt,
    relevance: round(Math.min(1, Math.max(0, raw.score ?? 0.5))),
    reliabilityHint: reliabilityHint(sourceType, publishedAt !== undefined, raw.url),
    sourceType,
    title: raw.title?.trim() || undefined,
    url: raw.url,
  };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
