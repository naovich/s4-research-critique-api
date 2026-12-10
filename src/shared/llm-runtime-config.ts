import { getDefaultModel, type LlmConfig, type LlmProviderId } from './llm-provider.js';

export type LlmModelOption = { id: string; label: string };

export type LlmProviderOption = {
  configured: boolean;
  id: LlmProviderId;
  label: string;
  models: LlmModelOption[];
};

export type PublicLlmConfiguration = {
  active: { model: string; provider: LlmProviderId };
  providers: LlmProviderOption[];
};

export type UpdateLlmConfigurationInput = { model: string; provider: LlmProviderId };

export type LlmRuntimeConfigOptions = {
  apiKeys: Partial<Record<LlmProviderId, string | undefined>>;
  initial: LlmConfig;
  onChange?: (config: LlmConfig) => void;
};

const CATALOG: Record<LlmProviderId, Omit<LlmProviderOption, 'configured'>> = {
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic',
    models: [
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
      { id: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
      { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
    ],
  },
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek',
    models: [
      { id: 'deepseek-flash', label: 'DeepSeek Flash (V4.1)' },
      { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro' },
    ],
  },
  google: {
    id: 'google',
    label: 'Google',
    models: [
      { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro (preview)' },
      { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
    ],
  },
  grok: {
    id: 'grok',
    label: 'xAI',
    models: [{ id: 'grok-4.7', label: 'Grok 4.7' }],
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    models: [
      { id: 'gpt-5.6-sol', label: 'GPT-5.6 Sol — qualité maximale' },
      { id: 'gpt-5.6-terra', label: 'GPT-5.6 Terra — équilibre' },
      { id: 'gpt-5.6-luna', label: 'GPT-5.6 Luna — volume et rapidité' },
    ],
  },
};

export class LlmRuntimeConfigurationError extends Error {
  constructor(
    readonly code: 'LLM_PROVIDER_NOT_CONFIGURED' | 'LLM_MODEL_NOT_SUPPORTED',
    message: string,
  ) {
    super(message);
    this.name = 'LlmRuntimeConfigurationError';
  }
}

/** Owns the active local LLM choice without exposing any provider credentials. */
export class LlmRuntimeConfigManager {
  private active: { model: string; provider: LlmProviderId };

  constructor(private readonly options: LlmRuntimeConfigOptions) {
    this.active = {
      model: options.initial.model ?? getDefaultModel(options.initial.provider),
      provider: options.initial.provider,
    };
  }

  snapshot(): PublicLlmConfiguration {
    return {
      active: { ...this.active },
      providers: (Object.keys(CATALOG) as LlmProviderId[]).map((provider) => ({
        ...CATALOG[provider],
        configured: Boolean(this.options.apiKeys[provider]),
      })),
    };
  }

  update(input: UpdateLlmConfigurationInput): PublicLlmConfiguration {
    const catalogEntry = CATALOG[input.provider];
    if (!catalogEntry || !catalogEntry.models.some((model) => model.id === input.model)) {
      throw new LlmRuntimeConfigurationError(
        'LLM_MODEL_NOT_SUPPORTED',
        `Model "${input.model}" is not available for provider "${input.provider}".`,
      );
    }
    const apiKey = this.options.apiKeys[input.provider];
    if (!apiKey) {
      throw new LlmRuntimeConfigurationError(
        'LLM_PROVIDER_NOT_CONFIGURED',
        `Provider "${input.provider}" has no API key configured on this local server.`,
      );
    }

    const next: LlmConfig = { apiKey, model: input.model, provider: input.provider };
    this.options.onChange?.(next);
    this.active = { model: input.model, provider: next.provider };
    return this.snapshot();
  }
}

export function createLlmRuntimeConfigManager(
  options: LlmRuntimeConfigOptions,
): LlmRuntimeConfigManager {
  return new LlmRuntimeConfigManager(options);
}
