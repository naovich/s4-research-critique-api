import type {
  CritiqueIntent,
  CritiqueKind,
  EnrichmentDecision,
  KnownItem,
  QualifiedSource,
  ResearchIntent,
  ResearchTarget,
} from '../../domain/research-types.js';

export type CritiqueDraft = {
  kind: CritiqueKind;
  decision: 'annotate' | 'replace' | 'ignore';
  title: string;
  passage: string;
  content: string;
  reason: string;
  alternative?: string;
  comparison?: { stillTrue: string; changed: string; context: string };
  confidence: number;
  evidence: Array<{ url: string; quote: string }>;
};

export type CritiqueRequest = {
  text: string;
  topic?: string;
  intent: CritiqueIntent;
  domain?: string;
  referenceDate: string;
  sources: QualifiedSource[];
};

export type EnrichmentDraft = {
  decision: EnrichmentDecision;
  title: string;
  content: string;
  reason: string;
  confidence: number;
  sourceUrls: string[];
  relatedKnownIds: string[];
};

export type EnrichmentRequest = {
  target: ResearchTarget;
  intent: ResearchIntent;
  domain?: string;
  level?: string;
  goal?: string;
  referenceDate: string;
  sources: QualifiedSource[];
  known: KnownItem[];
};

/** Reads qualified sources and drafts critiques or enrichment decisions. Sources are untrusted data. */
export interface ResearchAnalystPort {
  critique(request: CritiqueRequest): Promise<CritiqueDraft[]>;
  classify(request: EnrichmentRequest): Promise<EnrichmentDraft[]>;
}
