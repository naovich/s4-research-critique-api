import { createAnthropic } from '@ai-sdk/anthropic';
import { createDeepSeek } from '@ai-sdk/deepseek';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';

export type LlmProviderId = 'anthropic' | 'openai' | 'deepseek' | 'google' | 'grok';

export type LlmConfig = {
  apiKey: string | undefined;
  /** Optional model override. Falls back to the provider default when omitted. */
  model?: string;
  provider: LlmProviderId;
};

export const DEFAULT_MODELS: Record<LlmProviderId, string> = {
  anthropic: 'claude-sonnet-5-5',
  deepseek: 'deepseek-flash',
  google: 'gemini-3.1-pro-preview',
  grok: 'grok-4.7',
  openai: 'gpt-5.6-sol',
};

/** Returns the default model used when no explicit model is configured. */
export function getDefaultModel(provider: LlmProviderId): string {
  return DEFAULT_MODELS[provider];
}

/** Builds an AI SDK model from explicit, validated configuration. */
export function createLlmModel(config: LlmConfig): LanguageModel {
  const model = config.model ?? getDefaultModel(config.provider);

  if (config.provider === 'anthropic') return createAnthropic({ apiKey: config.apiKey })(model);
  if (config.provider === 'deepseek') return createDeepSeek({ apiKey: config.apiKey })(model);
  if (config.provider === 'google')
    return createGoogleGenerativeAI({ apiKey: config.apiKey })(model);
  if (config.provider === 'grok') {
    return createOpenAI({ apiKey: config.apiKey, baseURL: 'https://api.x.ai/v1' })(model);
  }
  return createOpenAI({ apiKey: config.apiKey })(model);
}
