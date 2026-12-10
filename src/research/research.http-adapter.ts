import { performance } from 'node:perf_hooks';

import type { FastifyReply, FastifyRequest } from 'fastify';

import type { ExecutionMode, ResearchModes } from '../app-modes.js';
import type {
  CritiqueInput,
  EnrichmentInput,
  ResearchSearchInput,
} from '../domain/research-types.js';
import {
  type LlmRuntimeConfigManager,
  LlmRuntimeConfigurationError,
  type UpdateLlmConfigurationInput,
} from '../shared/llm-runtime-config.js';
import type { ResearchService } from './research.service.js';

type Operation = 'search' | 'critique' | 'propose';

export function createResearchHttpAdapter(deps: {
  modes: ResearchModes;
  runtimeLlm: LlmRuntimeConfigManager;
  /** True when the server holds a web search key. Only checked in `llm` mode. */
  searchConfigured: boolean;
  /** Only an injected runtime knows the server's keys, so only it may refuse an unconfigured provider. */
  requireConfiguredProvider: boolean;
}) {
  async function run(
    operation: Operation,
    request: FastifyRequest,
    reply: FastifyReply,
    execute: (service: ResearchService) => Promise<unknown>,
  ) {
    const mode = resolveExecutionMode(request);
    const selected = deps.modes[mode];
    const summary = { component: 'research', intent: intentOf(request), mode, operation };
    if (!selected) {
      request.log.warn(summary, 'research_mode_not_available');
      return reply.status(503).send({
        error: {
          code: 'MODE_NOT_AVAILABLE',
          message: `Mode "${mode}" is not configured on this server.`,
        },
      });
    }
    if (mode === 'llm' && !deps.searchConfigured) {
      request.log.warn(summary, 'research_search_provider_not_configured');
      return reply.status(503).send({
        error: {
          code: 'SEARCH_PROVIDER_NOT_CONFIGURED',
          message: 'No web search key (TAVILY_API_KEY) is configured on this server.',
        },
      });
    }
    // A plain search never calls the language model.
    if (mode === 'llm' && operation !== 'search' && deps.requireConfiguredProvider) {
      const configuration = deps.runtimeLlm.snapshot();
      const provider = configuration.providers.find(
        (option) => option.id === configuration.active.provider,
      );
      if (!provider?.configured) {
        request.log.warn(summary, 'research_llm_provider_not_configured');
        return reply.status(503).send({
          error: {
            code: 'LLM_PROVIDER_NOT_CONFIGURED',
            message: `Provider "${configuration.active.provider}" has no API key configured on this server.`,
          },
        });
      }
    }

    const startedAt = performance.now();
    request.log.info(summary, 'research_started');
    try {
      const result = await execute(selected.service);
      request.log.info(
        {
          ...summary,
          durationMs: Math.round(performance.now() - startedAt),
          findings: (result as { findings: unknown[] }).findings.length,
        },
        'research_completed',
      );
      return reply.status(200).send(result);
    } catch (error) {
      request.log.warn(
        { ...summary, durationMs: Math.round(performance.now() - startedAt) },
        'research_failed',
      );
      throw error;
    }
  }

  return {
    async getHealth(_request: FastifyRequest, reply: FastifyReply) {
      return reply.status(200).send({
        modes: Object.keys(deps.modes),
        searchConfigured: deps.searchConfigured,
        status: 'ok',
      });
    },

    async getLlmConfiguration(_request: FastifyRequest, reply: FastifyReply) {
      return reply.status(200).send(deps.runtimeLlm.snapshot());
    },

    async updateLlmConfiguration(request: FastifyRequest, reply: FastifyReply) {
      try {
        const configuration = deps.runtimeLlm.update(request.body as UpdateLlmConfigurationInput);
        request.log.info(
          { component: 'research', llm: configuration.active },
          'llm_runtime_configuration_updated',
        );
        return reply.status(200).send(configuration);
      } catch (error) {
        if (error instanceof LlmRuntimeConfigurationError) {
          return reply.status(422).send({ error: { code: error.code, message: error.message } });
        }
        throw error;
      }
    },

    async searchResearch(request: FastifyRequest, reply: FastifyReply) {
      return run('search', request, reply, (service) =>
        service.search(request.body as ResearchSearchInput),
      );
    },

    async analyzeCritique(request: FastifyRequest, reply: FastifyReply) {
      return run('critique', request, reply, (service) =>
        service.critique(request.body as CritiqueInput),
      );
    },

    async proposeEnrichment(request: FastifyRequest, reply: FastifyReply) {
      return run('propose', request, reply, (service) =>
        service.propose(request.body as EnrichmentInput),
      );
    },
  };
}

function resolveExecutionMode(request: FastifyRequest): ExecutionMode {
  return request.headers['x-execution-mode'] === 'llm' ? 'llm' : 'mock';
}

function intentOf(request: FastifyRequest): string | undefined {
  const body = request.body as { intent?: unknown } | undefined;
  return typeof body?.intent === 'string' ? body.intent : undefined;
}
