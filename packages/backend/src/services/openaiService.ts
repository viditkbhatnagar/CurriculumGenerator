import OpenAI from 'openai';
import config from '../config';
import { loggingService } from './loggingService';
import { monitoringService } from './monitoringService';
import { errorTrackingService } from './errorTrackingService';
import { analyticsStorageService } from './analyticsStorageService';
import { cleanModelOutput, stripXmlInvalid } from '../utils/xmlSafe';
import { costOf, usageFrom } from '../utils/modelPricing';
import { currentUsageContext } from './usageContext';
import { deploymentFor, isReasoningModel, modelForStep } from './modelRouting';
import { captureAndStop, inPromptCapture } from './promptCapture';

/**
 * Unified OpenAI Service
 * Consolidates all OpenAI API interactions for embeddings and content generation
 * Implements Requirements 5.1, 5.2, 5.3, 5.4
 */

export interface OpenAIGenerateOptions {
  model?: string;
  maxTokens?: number;
  timeout?: number;
  responseFormat?: 'text' | 'json_object';
  reasoningEffort?: 'low' | 'medium' | 'high';
  /**
   * Tries in total for transient failures (429, 5xx, timeouts). Defaults to the service-wide
   * 5. A caller with its own retry and a long timeout lowers it: five 10-minute timeouts
   * outlast any job that waits on the call.
   */
  maxRetries?: number;
  // Note: temperature is not supported by GPT-5 (only default value 1 is allowed)
}

/** gpt-4o and gpt-4o-mini return at most this many output tokens per call. */
const GPT4O_MAX_OUTPUT_TOKENS = 16384;

export interface StreamChunk {
  content: string;
  done: boolean;
}

export type StreamCallback = (chunk: StreamChunk) => void;

export class OpenAIService {
  private client: OpenAI;
  private readonly defaultTimeout = 3600000; // 60 minutes for GPT-5 with 128k token output
  private readonly maxRetries = 5; // Increased retries for curriculum generation
  private readonly baseDelay = 2000; // 2 seconds for exponential backoff
  private initialized = false;

  constructor() {
    const apiKey = config.openai.apiKey;

    if (!apiKey) {
      console.error('[OpenAI] ERROR: OPENAI_API_KEY is not set!');
      loggingService.error('OpenAI API key is not configured', {
        hasKey: false,
        model: config.openai.chatModel,
      });
    } else {
      console.log(
        `[OpenAI] Initialized with model: ${config.openai.chatModel}, key: ${apiKey.substring(0, 10)}...` +
          (config.openai.baseURL ? ` via ${config.openai.baseURL}` : '')
      );
    }

    this.client = new OpenAI({
      apiKey: apiKey || 'missing-key',
      // Optional OpenAI-compatible gateway (e.g. OpenRouter, Azure). Undefined keeps
      // the SDK's default OpenAI endpoint.
      ...(config.openai.baseURL ? { baseURL: config.openai.baseURL } : {}),
      // Azure authenticates a key through its own header.
      ...(config.openai.azure ? { defaultHeaders: { 'api-key': apiKey } } : {}),
      timeout: 3600000, // 60 minutes for GPT-5 with 128k token output
      maxRetries: 0, // We handle retries manually for better control
    });
  }

  /**
   * Resolve a model id for the active endpoint. OpenRouter namespaces models by
   * provider ("openai/gpt-4o"), so prefix bare OpenAI ids when routing through
   * it — this keeps OPENAI_CHAT_MODEL/OPENAI_EMBEDDING_MODEL unchanged and we
   * stay on OpenAI models only. No-op for OpenAI direct or already-prefixed ids.
   */
  private resolveModel(model: string): string {
    const viaOpenRouter = (config.openai.baseURL || '').includes('openrouter.ai');
    if (!viaOpenRouter || !model || model.includes('/')) return model;
    return `openai/${model}`;
  }

  /**
   * Verify OpenAI connection and model availability
   */
  async verifyConnection(): Promise<boolean> {
    try {
      const response = await this.client.chat.completions.create({
        model: this.resolveModel(config.openai.chatModel),
        messages: [{ role: 'user', content: 'Hello' }],
        max_completion_tokens: 5,
      });
      console.log(`[OpenAI] Connection verified - Model ${config.openai.chatModel} is working`);
      this.initialized = true;
      return true;
    } catch (error: any) {
      console.error(`[OpenAI] Connection FAILED: ${error.message}`);
      loggingService.error('OpenAI connection verification failed', {
        error: error.message,
        model: config.openai.chatModel,
        code: error.code,
        status: error.status,
      });
      return false;
    }
  }

  /**
   * Generate embedding for a single text using text-embedding-3-large
   * Implements Requirement 5.2
   */
  async generateEmbedding(text: string): Promise<number[]> {
    const startTime = Date.now();

    return this.retryWithExponentialBackoff(async () => {
      try {
        const response = await this.client.embeddings.create({
          model: this.resolveModel(config.openai.embeddingModel),
          input: text,
          dimensions: 1536, // Using 1536 dimensions for compatibility
        });

        const embedding = response.data[0].embedding;

        this.recordUsage(config.openai.embeddingModel, response.usage, Date.now() - startTime);

        return embedding;
      } catch (error) {
        errorTrackingService.captureLLMError(
          error as Error,
          'openai',
          config.openai.embeddingModel,
          text.substring(0, 100)
        );
        throw error;
      }
    });
  }

  /**
   * Generate embeddings for multiple texts in batch
   * Implements Requirement 5.3 - batch processing
   */
  async generateEmbeddingsBatch(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) {
      return [];
    }

    // OpenAI allows up to 2048 inputs per request, but we'll use 100 for safety
    const batchSize = 100;
    const results: number[][] = [];
    const startTime = Date.now();

    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize);

      const batchResults = await this.retryWithExponentialBackoff(async () => {
        try {
          const response = await this.client.embeddings.create({
            model: this.resolveModel(config.openai.embeddingModel),
            input: batch,
            dimensions: 1536,
          });

          this.recordUsage(config.openai.embeddingModel, response.usage, Date.now() - startTime);

          return response.data.map((d) => d.embedding);
        } catch (error) {
          errorTrackingService.captureLLMError(
            error as Error,
            'openai',
            config.openai.embeddingModel,
            `Batch of ${batch.length} texts`
          );
          throw error;
        }
      });

      results.push(...batchResults);
    }

    return results;
  }

  /**
   * Generate content using GPT-5
   * Implements Requirement 5.1
   *
   * GPT-5 Features:
   * - Enhanced reasoning capabilities
   * - Improved contextual understanding
   * - Multimodal processing support
   * - Supports streaming, structured outputs, prompt caching
   */
  async generateContent(
    prompt: string,
    systemPrompt?: string,
    options: OpenAIGenerateOptions = {}
  ): Promise<string> {
    const {
      model: requestedModel = config.openai.chatModel, // Default: gpt-4o
      maxTokens = 16000, // gpt-4o supports up to 128k context, 16k output
      timeout = this.defaultTimeout, // 60 minutes
      responseFormat = 'text', // Default to text, can be 'json_object'
    } = options;
    // On Azure, the deployment that serves this model (services/modelRouting); the request's
    // parameters are chosen for that deployment, not for the name asked for.
    const model = deploymentFor(
      modelForStep(requestedModel, currentUsageContext()?.step, config.openai.stepTiers),
      config.openai.azure
    );

    // Resolve reasoning effort: explicit option > config > undefined
    const reasoningEffort =
      options.reasoningEffort ||
      (isReasoningModel(model) ? config.openai.reasoningEffort : undefined);

    // Prompt capture (services/promptCapture): record what would be sent, and send nothing.
    if (inPromptCapture()) {
      captureAndStop({
        label: 'generateContent',
        model,
        systemPrompt,
        userPrompt: prompt,
        options: { maxTokens, responseFormat, reasoningEffort: reasoningEffort || 'model default' },
      });
    }

    const startTime = Date.now();

    return this.retryWithExponentialBackoff(
      async () => {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeout);

        try {
          const requestBody: any = {
            model: this.resolveModel(model),
            messages: [
              ...(systemPrompt ? [{ role: 'system' as const, content: systemPrompt }] : []),
              { role: 'user' as const, content: prompt },
            ],
          };

          // GPT-5 models use max_completion_tokens, older models use max_tokens
          if (isReasoningModel(model)) {
            requestBody.max_completion_tokens = maxTokens;
          } else {
            // GPT-5 budgets include reasoning and run to 32k; gpt-4o refuses more than 16,384,
            // so a budget sized for GPT-5 would fail every call on a gpt-4o deployment.
            requestBody.max_tokens = model.startsWith('gpt-4o')
              ? Math.min(maxTokens, GPT4O_MAX_OUTPUT_TOKENS)
              : maxTokens;
          }

          // GPT-5.x reasoning/thinking support (Chat Completions API)
          if (reasoningEffort && isReasoningModel(model)) {
            requestBody.reasoning_effort = reasoningEffort;
            console.log(`[OpenAI] Using reasoning_effort: ${reasoningEffort} for model: ${model}`);
          }

          // Add response_format if JSON is requested
          if (responseFormat === 'json_object') {
            requestBody.response_format = { type: 'json_object' };
          }

          const response = await this.client.chat.completions.create(requestBody, {
            signal: controller.signal as any,
            timeout: timeout, // Pass timeout to each request
          });

          clearTimeout(timeoutId);

          // Debug: log response for troubleshooting
          console.log(
            `[OpenAI] Response - choices: ${response.choices?.length}, finish_reason: ${response.choices?.[0]?.finish_reason}, content_length: ${response.choices?.[0]?.message?.content?.length || 0}`
          );

          // Recorded before the content is checked: an empty reply is still paid for. Step 5's
          // empty replies on 12 November 2026 cost money that never reached the cost log.
          this.recordUsage(model, response.usage, Date.now() - startTime);

          const content = response.choices[0]?.message?.content;
          if (!content) {
            const finishReason = response.choices?.[0]?.finish_reason;
            loggingService.error('OpenAI returned empty content', {
              model,
              finishReason,
              messageRole: response.choices?.[0]?.message?.role,
              usage: response.usage,
            });
            // A reasoning model that spends its whole budget thinking returns nothing.
            throw new Error(
              finishReason === 'length'
                ? `The model used its whole output budget (${maxTokens} tokens) without finishing`
                : 'No content generated from OpenAI'
            );
          }

          // The model sometimes emits control characters (U+0014 where a dash was meant). Stored,
          // they make every Word or PowerPoint export of that content invalid. See xmlSafe.
          return cleanModelOutput(content, responseFormat === 'json_object');
        } catch (error) {
          clearTimeout(timeoutId);

          errorTrackingService.captureLLMError(
            error as Error,
            'openai',
            model,
            prompt.substring(0, 100)
          );

          if (error instanceof Error && error.name === 'AbortError') {
            throw new Error(`OpenAI request timed out after ${timeout}ms`);
          }
          throw error;
        }
      },
      1,
      options.maxRetries ?? this.maxRetries
    );
  }

  /**
   * Generate structured JSON content
   * Implements Requirement 5.4
   * GPT-5 has native structured output support
   */
  async generateStructuredContent<T>(
    prompt: string,
    systemPrompt: string,
    options: OpenAIGenerateOptions = {}
  ): Promise<T> {
    const {
      model: requestedModel = config.openai.chatModel, // Default: gpt-5
      maxTokens = 16000, // GPT-5 needs more tokens for reasoning + output
      timeout = this.defaultTimeout,
    } = options;
    // On Azure, the deployment that serves this model (services/modelRouting); the request's
    // parameters are chosen for that deployment, not for the name asked for.
    const model = deploymentFor(
      modelForStep(requestedModel, currentUsageContext()?.step, config.openai.stepTiers),
      config.openai.azure
    );

    // Resolve reasoning effort: explicit option > config > undefined
    const reasoningEffort =
      options.reasoningEffort ||
      (isReasoningModel(model) ? config.openai.reasoningEffort : undefined);

    if (inPromptCapture()) {
      captureAndStop({
        label: 'generateStructuredContent',
        model,
        systemPrompt,
        userPrompt: prompt,
        options: { maxTokens, reasoningEffort: reasoningEffort || 'model default' },
      });
    }

    const startTime = Date.now();

    return this.retryWithExponentialBackoff(async () => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeout);

      try {
        const requestBody: any = {
          model: this.resolveModel(model),
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: prompt },
          ],
          max_completion_tokens: maxTokens,
          response_format: { type: 'json_object' },
        };

        // GPT-5.x reasoning/thinking support
        if (reasoningEffort && isReasoningModel(model)) {
          requestBody.reasoning_effort = reasoningEffort;
        }

        const response = await this.client.chat.completions.create(requestBody, {
          signal: controller.signal as any,
          timeout: timeout, // Pass timeout to each request
        });

        clearTimeout(timeoutId);

        const content = response.choices[0]?.message?.content;
        if (!content) {
          throw new Error('No content generated from OpenAI');
        }

        this.recordUsage(model, response.usage, Date.now() - startTime);

        return this.safeParseJSON(
          cleanModelOutput(content, true),
          'generateStructuredContent'
        ) as T;
      } catch (error) {
        clearTimeout(timeoutId);

        errorTrackingService.captureLLMError(
          error as Error,
          'openai',
          model,
          prompt.substring(0, 100)
        );

        if (error instanceof Error && error.name === 'AbortError') {
          throw new Error(`OpenAI request timed out after ${timeout}ms`);
        }
        throw error;
      }
    });
  }

  /**
   * Generate content with streaming for better UX
   * GPT-5 has optimized streaming support
   */
  async generateContentStream(
    prompt: string,
    systemPrompt: string | undefined,
    callback: StreamCallback,
    options: OpenAIGenerateOptions = {}
  ): Promise<void> {
    const {
      model: requestedModel = config.openai.chatModel, // Default: gpt-5
      maxTokens = 128000, // GPT-5 supports large token outputs
      timeout = this.defaultTimeout, // 60 minutes
    } = options;
    // On Azure, the deployment that serves this model (services/modelRouting); the request's
    // parameters are chosen for that deployment, not for the name asked for.
    const model = deploymentFor(
      modelForStep(requestedModel, currentUsageContext()?.step, config.openai.stepTiers),
      config.openai.azure
    );

    // Resolve reasoning effort: explicit option > config > undefined
    const reasoningEffort =
      options.reasoningEffort ||
      (isReasoningModel(model) ? config.openai.reasoningEffort : undefined);

    return this.retryWithExponentialBackoff(async () => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeout);

      try {
        const requestBody: any = {
          model: this.resolveModel(model),
          messages: [
            ...(systemPrompt ? [{ role: 'system' as const, content: systemPrompt }] : []),
            { role: 'user' as const, content: prompt },
          ],
          stream: true,
        };

        // GPT-5 models use max_completion_tokens, older models use max_tokens
        if (isReasoningModel(model)) {
          requestBody.max_completion_tokens = maxTokens;
        } else {
          requestBody.max_tokens = maxTokens;
        }

        // GPT-5.x reasoning/thinking support
        if (reasoningEffort && isReasoningModel(model)) {
          requestBody.reasoning_effort = reasoningEffort;
        }

        const stream = await this.client.chat.completions.create(requestBody, {
          signal: controller.signal as any,
          timeout: timeout, // Pass timeout to each request
        });

        // `requestBody` is assembled as a plain object, so the SDK cannot narrow to its
        // streaming overload from the literal `stream: true` at line 491 and types the result
        // as a single completion. The call does stream; the cast states what the request asked
        // for. Without it this file fails to compile under ts-jest, which is why nothing that
        // imports it could be tested.
        for await (const chunk of stream as unknown as AsyncIterable<any>) {
          // Raw control characters only: an escaped one can be split across chunks, and the
          // exports clean whatever is stored anyway.
          const content = stripXmlInvalid(chunk.choices[0]?.delta?.content || '');
          if (content) {
            callback({ content, done: false });
          }
        }

        callback({ content: '', done: true });
        clearTimeout(timeoutId);
      } catch (error) {
        clearTimeout(timeoutId);

        errorTrackingService.captureLLMError(
          error as Error,
          'openai',
          model,
          prompt.substring(0, 100)
        );

        if (error instanceof Error && error.name === 'AbortError') {
          throw new Error(`OpenAI streaming request timed out after ${timeout}ms`);
        }
        throw error;
      }
    });
  }

  /**
   * Safely parse JSON from LLM response, handling truncated or malformed output.
   * GPT-5.2 thinking models frequently return truncated JSON when approaching token limits.
   */
  private safeParseJSON(response: string, context: string): any {
    try {
      return JSON.parse(response);
    } catch (firstError) {
      loggingService.warn(`[OpenAI] ${context}: JSON parse failed, attempting repair`, {
        responseLength: response.length,
        firstChars: response.substring(0, 100),
        lastChars: response.substring(response.length - 100),
      });

      // Try to repair truncated JSON by closing open brackets/braces
      let repaired = response.trim();

      // Remove trailing incomplete string values (cut mid-sentence)
      repaired = repaired.replace(/,\s*"[^"]*":\s*"[^"]*$/g, '');
      repaired = repaired.replace(/,\s*"[^"]*$/g, '');

      // Count open/close brackets
      const openBraces = (repaired.match(/{/g) || []).length;
      const closeBraces = (repaired.match(/}/g) || []).length;
      const openBrackets = (repaired.match(/\[/g) || []).length;
      const closeBrackets = (repaired.match(/]/g) || []).length;

      // Close any open arrays then objects
      for (let i = 0; i < openBrackets - closeBrackets; i++) repaired += ']';
      for (let i = 0; i < openBraces - closeBraces; i++) repaired += '}';

      try {
        const parsed = JSON.parse(repaired);
        loggingService.info(`[OpenAI] ${context}: JSON repair succeeded`);
        return parsed;
      } catch (secondError) {
        loggingService.error(`[OpenAI] ${context}: JSON repair also failed`, {
          responseLength: response.length,
          error: secondError instanceof Error ? secondError.message : String(secondError),
        });
        throw new Error(
          `${context} returned invalid JSON (${response.length} chars). ` +
            `This usually means the response was truncated due to token limits. ` +
            `Original error: ${firstError instanceof Error ? firstError.message : String(firstError)}`
        );
      }
    }
  }

  /**
   * Retry logic with exponential backoff
   * Implements Requirement 5.3 - retry logic
   */
  private async retryWithExponentialBackoff<T>(
    fn: () => Promise<T>,
    attempt: number = 1,
    maxRetries: number = this.maxRetries
  ): Promise<T> {
    // With no key the server runs with AI generation switched off: fail at once, with a reason
    // a reader can act on, instead of sending a placeholder key and retrying the refusal.
    if (!config.openai.apiKey) {
      throw new Error('AI generation is switched off: no AI key is configured on this server.');
    }
    try {
      return await fn();
    } catch (error) {
      // Check if we should retry
      if (attempt >= maxRetries || !this.isRetryableError(error)) {
        throw error;
      }

      // Calculate exponential backoff delay
      const delay = this.baseDelay * Math.pow(2, attempt - 1);

      console.warn(
        `OpenAI request failed (attempt ${attempt}/${maxRetries}), ` + `retrying in ${delay}ms...`,
        error instanceof Error ? error.message : 'Unknown error'
      );

      await this.sleep(delay);
      return this.retryWithExponentialBackoff(fn, attempt + 1, maxRetries);
    }
  }

  /**
   * Check if error is retryable
   */
  private isRetryableError(error: any): boolean {
    // Retry on rate limits, timeouts, and server errors
    if (error instanceof OpenAI.APIError) {
      return (
        error.status === 429 || // Rate limit
        error.status === 500 || // Server error
        error.status === 502 || // Bad gateway
        error.status === 503 || // Service unavailable
        error.status === 504 // Gateway timeout
      );
    }

    // Retry on timeout, abort, and connection errors
    if (error instanceof Error) {
      const message = error.message.toLowerCase();
      return (
        message.includes('timeout') ||
        message.includes('aborted') ||
        message.includes('abort') ||
        message.includes('econnreset') ||
        message.includes('econnrefused') ||
        message.includes('network') ||
        error.name === 'AbortError'
      );
    }

    return false;
  }

  /**
   * Sleep utility for retry delays
   */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Log one AI call: its model, its input/output/reasoning split, its price from that split,
   * and the programme and step it served. See utils/modelPricing and services/usageContext.
   * The write is fire-and-forget; a failed write is logged and never fails the call.
   */
  private recordUsage(model: string, rawUsage: unknown, duration: number): void {
    const usage = usageFrom(rawUsage);
    const { cost, priceAssumed } = costOf(model, usage);
    const context = currentUsageContext();
    const tokens = usage.totalTokens;

    loggingService.logLLMCall('openai', model, tokens, cost, duration);
    monitoringService.recordLLMCost('openai', model, tokens, cost);

    const metadata = {
      promptTokens: usage.promptTokens,
      cachedTokens: usage.cachedTokens,
      completionTokens: usage.completionTokens,
      reasoningTokens: usage.reasoningTokens,
      durationMs: duration,
      ...(priceAssumed ? { priceAssumed } : {}),
      ...(context?.workflowId ? { workflowId: context.workflowId } : {}),
      ...(context?.step !== undefined ? { step: context.step } : {}),
    };

    analyticsStorageService
      .recordTokenUsage({ tokensUsed: tokens, provider: 'openai', model, cost, metadata })
      .catch((err) => loggingService.error('Failed to store token analytics', { error: err }));
    analyticsStorageService
      .recordApiCost({ cost, provider: 'openai', model, tokensUsed: tokens, metadata })
      .catch((err) => loggingService.error('Failed to store cost analytics', { error: err }));
  }

  /**
   * Get embedding dimensions for the current model
   */
  getEmbeddingDimensions(): number {
    // text-embedding-3-large supports up to 3072, but we use 1536 for compatibility
    return 1536;
  }
}

// Singleton instance
export const openaiService = new OpenAIService();
