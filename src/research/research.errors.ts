import { AppError } from '../shared/errors.js';

export type ProviderFailureDiagnostic = {
  code?: string;
  errorName: string;
  message: string;
  retryAttempted: boolean;
  statusCode?: number;
};

export class InvalidResearchRequestError extends AppError {
  constructor(message: string) {
    super('INVALID_REQUEST', message, 400);
  }
}

export class SearchFailedError extends AppError {
  constructor(public readonly diagnostic: ProviderFailureDiagnostic) {
    super('SEARCH_FAILED', 'The web search provider could not complete the search.', 502);
  }
}

export class LlmAnalysisFailedError extends AppError {
  constructor(public readonly diagnostic: ProviderFailureDiagnostic) {
    super(
      'LLM_ANALYSIS_FAILED',
      'The configured language model could not complete the analysis.',
      502,
    );
  }
}

export class InvalidLlmOutputError extends AppError {
  constructor(public readonly diagnostic: ProviderFailureDiagnostic) {
    super(
      'LLM_OUTPUT_INVALID',
      'The language model returned an invalid object after one correction attempt.',
      502,
    );
  }
}

/** Keeps provider diagnostics useful while excluding credentials and submitted text from logs. */
export function toFailureDiagnostic(
  error: unknown,
  retryAttempted: boolean,
): ProviderFailureDiagnostic {
  const candidate = error as Record<string, unknown> | undefined;
  return {
    code: stringValue(candidate?.code),
    errorName: error instanceof Error ? error.name : typeof error,
    message: redactSecrets(error instanceof Error ? error.message : String(error)).slice(0, 500),
    retryAttempted,
    statusCode: numberValue(candidate?.statusCode),
  };
}

export function redactSecrets(value: string): string {
  return value
    .replace(/\b(Bearer\s+)[^\s]+/gi, '$1[REDACTED]')
    .replace(/\b(sk-[A-Za-z0-9_-]{8,}|tvly-[A-Za-z0-9_-]{8,}|[A-Za-z0-9_-]{24,})\b/g, '[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim();
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0
    ? redactSecrets(value).slice(0, 120)
    : undefined;
}

function numberValue(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}
