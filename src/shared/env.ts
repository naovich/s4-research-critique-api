import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type { LlmConfig, LlmProviderId } from './llm-provider.js';

const dotenvPath = resolve(process.cwd(), '.env');
if (existsSync(dotenvPath)) {
  for (const line of readFileSync(dotenvPath, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf('=');
    if (separator < 0) continue;
    const key = trimmed.slice(0, separator).trim();
    const value = trimmed.slice(separator + 1).trim();
    process.env[key] ??= value;
  }
}

export type Env = {
  host: string;
  llm: LlmConfig;
  logLevel: LogLevel;
  port: number;
  /** Web search key used by the `llm` execution mode. */
  tavilyApiKey: string | undefined;
};

const PROVIDERS = new Set<LlmProviderId>(['anthropic', 'openai', 'deepseek', 'google', 'grok']);
const LOG_LEVELS = new Set<LogLevel>([
  'trace',
  'debug',
  'info',
  'warn',
  'error',
  'fatal',
  'silent',
]);
const API_KEY_ENV: Record<LlmProviderId, string> = {
  anthropic: 'ANTHROPIC_API_KEY',
  deepseek: 'DEEPSEEK_API_KEY',
  google: 'GOOGLE_GENERATIVE_AI_API_KEY',
  grok: 'XAI_API_KEY',
  openai: 'OPENAI_API_KEY',
};

/** Reads, validates and normalizes the local server configuration. */
export function loadEnv(): Env {
  const host = readString('HOST', '127.0.0.1');
  if (host.length === 0) {
    throw new Error('Invalid HOST value: expected a non-empty string.');
  }

  return {
    host,
    llm: loadLlmConfig(),
    logLevel: parseLogLevel(readString('LOG_LEVEL', 'info').toLowerCase()),
    port: parsePort(readString('PORT', '4334')),
    tavilyApiKey: readOptional('TAVILY_API_KEY'),
  };
}

/** Reads all locally configured LLM keys for runtime provider selection. */
export function loadLlmApiKeys(): Partial<Record<LlmProviderId, string | undefined>> {
  return Object.fromEntries(
    (Object.keys(API_KEY_ENV) as LlmProviderId[]).map((provider) => [
      provider,
      readOptional(API_KEY_ENV[provider]),
    ]),
  ) as Partial<Record<LlmProviderId, string | undefined>>;
}

export type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal' | 'silent';

function loadLlmConfig(): LlmConfig {
  const rawProvider = readString('LLM_PROVIDER', 'anthropic').toLowerCase();
  const normalized = rawProvider === 'xai' ? 'grok' : rawProvider;
  if (!PROVIDERS.has(normalized as LlmProviderId)) {
    throw new Error(
      `Invalid LLM_PROVIDER value: "${rawProvider}". Expected one of anthropic, openai, deepseek, google, grok, xai.`,
    );
  }

  const provider = normalized as LlmProviderId;
  return {
    apiKey: readOptional(API_KEY_ENV[provider]),
    model: readOptional('LLM_MODEL'),
    provider,
  };
}

function parsePort(raw: string): number {
  if (!/^\d+$/.test(raw)) {
    throw new Error(`Invalid PORT value: "${raw}". Expected a whole number between 1 and 65535.`);
  }
  const port = Number.parseInt(raw, 10);
  if (port < 1 || port > 65_535) {
    throw new Error(`Invalid PORT value: "${raw}". Expected a whole number between 1 and 65535.`);
  }
  return port;
}

function parseLogLevel(raw: string): LogLevel {
  if (!LOG_LEVELS.has(raw as LogLevel)) {
    throw new Error(
      `Invalid LOG_LEVEL value: "${raw}". Expected one of ${Array.from(LOG_LEVELS).join(', ')}.`,
    );
  }
  return raw as LogLevel;
}

function readString(name: string, fallback: string): string {
  return process.env[name]?.trim() ?? fallback;
}

function readOptional(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value && value.length > 0 ? value : undefined;
}
