import Anthropic from '@anthropic-ai/sdk';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppError } from '../../common/errors';

export interface LlmTurn { role: 'user' | 'assistant'; content: string }
export interface LlmResult { text: string; refused: boolean }

/** Abstraction over the model provider so the safety pipeline can be tested without network calls. */
export abstract class AssistantLlm {
  abstract readonly enabled: boolean;
  abstract complete(system: string, messages: LlmTurn[]): Promise<LlmResult>;
}

@Injectable()
export class AnthropicAssistantLlm extends AssistantLlm {
  private readonly logger = new Logger(AnthropicAssistantLlm.name);
  private readonly client: Anthropic | null;
  private readonly model: string;
  readonly enabled: boolean;

  constructor(config: ConfigService) {
    super();
    const key = config.get<string>('integrations.ai.anthropicApiKey') ?? '';
    this.model = config.get<string>('integrations.ai.model') ?? 'claude-opus-5-5';
    this.enabled = Boolean(key);
    this.client = key ? new Anthropic({ apiKey: key, timeout: 120_000, maxRetries: 2 }) : null;
  }

  async complete(system: string, messages: LlmTurn[]): Promise<LlmResult> {
    if (!this.client) throw new AppError('ASSISTANT_UNAVAILABLE', 'The care assistant is not configured on this PetCare deployment', 503);
    try {
      const res = await this.client.beta.messages.create({
        model: this.model,
        max_tokens: 4000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium' },
        cache_control: { type: 'ephemeral' },
        system,
        messages,
      });
      if (res.stop_reason === 'refusal') return { text: '', refused: true };
      const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n').trim();
      return { text, refused: false };
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) throw new AppError('ASSISTANT_BUSY', 'The assistant is busy right now. Please try again in a minute.', 503);
      if (e instanceof Anthropic.APIError) {
        this.logger.error(`Assistant API error ${e.status}: ${e.message}`);
        throw new AppError('ASSISTANT_ERROR', 'The assistant could not answer right now. Please try again.', 502);
      }
      throw e;
    }
  }
}
