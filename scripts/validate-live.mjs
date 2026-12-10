// Live validation of S4 against the real web search and the configured LLM.
// Calls are real and use Tavily credits and LLM tokens. Keys stay on the server.
import assert from 'node:assert/strict';
import console from 'node:console';
import process from 'node:process';
import { URL } from 'node:url';

const origin = localOrigin(process.env.S4_ORIGIN ?? 'http://127.0.0.1:4334');

function localOrigin(value) {
  const url = new URL(value);
  assert.equal(url.protocol, 'http:');
  assert.equal(url.hostname, '127.0.0.1');
  assert(url.port && url.href === url.origin + '/', 'Use a loopback origin with an explicit port.');
  return url.origin;
}

async function post(path, body) {
  const startedAt = Date.now();
  const response = await globalThis.fetch(origin + path, {
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', 'x-execution-mode': 'llm' },
    method: 'POST',
    redirect: 'error',
    signal: globalThis.AbortSignal.timeout(180_000),
  });
  const result = await response.json().catch(() => undefined);
  if (!response.ok) {
    const code = result?.error?.code;
    throw new Error(`${path} returned HTTP ${response.status}${code ? ` (${code})` : ''}`);
  }
  return { ms: Date.now() - startedAt, result };
}

function assertSources(sources, label) {
  assert(sources.length > 0, `${label}: no source`);
  for (const source of sources) {
    assert.match(source.url, /^https?:\/\//, `${label}: invalid URL`);
    assert(source.reliabilityHint > 0 && source.reliabilityHint < 1, `${label}: reliability`);
    assert.equal(source.dateKnown, source.publishedAt !== undefined, `${label}: date flag`);
  }
}

const cases = [
  {
    name: 'search-fr-dated',
    path: '/v1/research/search',
    body: {
      intent: 'find_updates',
      target: { topic: 'Baseline CSS nouveautés' },
      filters: { language: 'fr', maxResults: 5 },
      context: { volatility: 'fast' },
    },
    check({ findings }) {
      assertSources(
        findings.flatMap((finding) => finding.sources),
        'search',
      );
    },
  },
  {
    name: 'search-allowed-domain',
    path: '/v1/research/search',
    body: {
      intent: 'deepen',
      target: { topic: 'CSS grid layout' },
      filters: { allowedDomains: ['developer.mozilla.org'], maxResults: 3 },
    },
    check({ findings }) {
      for (const finding of findings)
        assert(
          finding.sources.every((source) => source.domain === 'developer.mozilla.org'),
          'domain filter not respected',
        );
    },
  },
  {
    name: 'critique-outdated-html',
    path: '/v1/critique/analyze',
    body: {
      intent: 'check_freshness',
      target: {
        topic: 'Mise en page HTML',
        text: 'Pour mettre en page un site web, on place les blocs dans des tableaux HTML. La balise font permet de choisir la police du texte.',
      },
      filters: { language: 'fr' },
      context: { domain: 'développement web', volatility: 'fast' },
    },
    check({ findings }) {
      const flagged = findings.filter((finding) => finding.decision !== 'ignore');
      assert(flagged.length > 0, 'an outdated practice should be flagged');
      for (const finding of flagged) {
        assert(finding.evidence.length > 0, 'evidence required');
        assertSources(finding.sources, 'critique');
      }
    },
  },
  {
    name: 'critique-contradiction-health',
    path: '/v1/critique/analyze',
    body: {
      intent: 'detect_contradictions',
      target: {
        topic: 'Antibiotiques et grippe',
        text: 'Les antibiotiques guérissent la grippe en quelques jours.',
      },
      filters: { language: 'fr' },
      context: { domain: 'santé' },
    },
    check({ findings }) {
      assert(
        findings.some((finding) => ['contradiction', 'obsolete'].includes(finding.kind)),
        'the false claim should be contradicted',
      );
    },
  },
  {
    name: 'critique-correct-statement',
    path: '/v1/critique/analyze',
    body: {
      intent: 'detect_contradictions',
      target: {
        text: "L'eau pure bout à 100 °C au niveau de la mer, sous une pression d'une atmosphère.",
      },
      filters: { language: 'fr' },
      context: { domain: 'physique', volatility: 'slow' },
    },
    check({ findings }) {
      assert(
        !findings.some((finding) => finding.kind === 'contradiction' && finding.confidence >= 0.7),
        'a correct statement must not be contradicted with high confidence',
      );
    },
  },
  {
    name: 'propose-with-known-context',
    path: '/v1/enrichment/propose',
    body: {
      intent: 'deepen',
      target: { topic: 'Grilles CSS (CSS Grid)' },
      filters: { language: 'fr' },
      context: { domain: 'développement web', level: 'débutant' },
      knownContext: [
        {
          id: 'n1',
          title: 'display: grid',
          text: 'display: grid crée une grille ; grid-template-columns définit les colonnes.',
        },
      ],
    },
    check({ findings }) {
      assert(findings.length > 0, 'at least one proposal');
      for (const finding of findings) {
        assert(finding.reason.length > 0, 'reason required');
        assertSources(finding.sources, 'propose');
        assert(
          finding.relatedKnownIds.every((id) => id === 'n1'),
          'unknown related id',
        );
      }
    },
  },
];

const health = await (await globalThis.fetch(`${origin}/v1/health`)).json();
const runtime = await (await globalThis.fetch(`${origin}/v1/runtime/llm`)).json();
assert(health.searchConfigured, 'TAVILY_API_KEY is not configured on the server.');
console.log(`S4 ${origin}, model ${runtime.active.provider}/${runtime.active.model}\n`);

let failures = 0;
for (const testCase of cases) {
  try {
    const { ms, result } = await post(testCase.path, testCase.body);
    testCase.check(result);
    console.log(
      `✓ ${testCase.name} (${(ms / 1000).toFixed(1)} s, ${result.findings.length} finding(s))`,
    );
    for (const finding of result.findings.slice(0, 4)) {
      const label = finding.kind ?? finding.decision ?? finding.sources?.[0]?.sourceType;
      const confidence = finding.confidence === undefined ? '' : ` ${finding.confidence}`;
      console.log(`    - [${label}${confidence}] ${finding.title}`);
    }
    if (result.limits.length) console.log(`    limits: ${result.limits.join(' | ')}`);
  } catch (error) {
    failures += 1;
    console.log(`✗ ${testCase.name}: ${error.message}`);
  }
}
console.log(`\n${cases.length - failures}/${cases.length} cases passed.`);
process.exitCode = failures ? 1 : 0;
