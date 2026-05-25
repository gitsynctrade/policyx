/**
 * OpenRouter adapter — unified access to 250+ models through one API.
 *
 * Supports Claude, GPT, Gemini, Llama, Mixtral, and more through a single endpoint.
 * Requires OPENROUTER_API_KEY env var.
 *
 * @example
 * ```ts
 * import { OpenRouterAdapter } from "@policyx/adapters/openrouter";
 * const llm = new OpenRouterAdapter({ model: "anthropic/claude-sonnet-4" });
 * const llm2 = new OpenRouterAdapter({ model: "google/gemini-2.5-flash" });
 * ```
 *
 * Useful models for policyx:
 *   "anthropic/claude-sonnet-4"       — best reasoning
 *   "openai/gpt-4o"                  — fastest GPT-4
 *   "google/gemini-2.5-flash"        — cheapest fast model
 *   "meta-llama/llama-4-maverick"    — open-weight
 *   "deepseek/deepseek-chat"         — budget option
 */

import type { LLMAdapter, AgentContext, AgentDecision } from "./types";
import { parseMandate } from "@policyx/core";

export interface OpenRouterAdapterOptions {
  /** Model string, e.g. "anthropic/claude-sonnet-4" */
  model?: string;
  /** OpenRouter API key (defaults to OPENROUTER_API_KEY) */
  apiKey?: string;
  /** Base URL (default: https://openrouter.ai/api) */
  baseUrl?: string;
  /** Max output tokens */
  maxTokens?: number;
  /** Temperature [0-2] */
  temperature?: number;
  /** Optional app name for rankings */
  appName?: string;
  /** Optional site URL for rankings */
  siteUrl?: string;
}

const SYSTEM_PROMPT = `You are an AI agent executing a user-defined policy.
Output valid JSON ONLY:
{
  "intent": {
    "action": "open|close|modify|skip",
    "target": "string",
    "direction": "long|short|start|stop|null",
    "size": number,
    "multiplier": number,
    "params": {}
  },
  "explanation": {
    "summary": "one-line what and why",
    "reasoning": "markdown reasoning",
    "signals": [{"name":"string","value":"string","influence":"string"}],
    "riskAssessment": {"maxLoss":number,"probabilityOfLoss":0-1,"portfolioImpact":"string"},
    "confidence": 0-1
  }
}
NEVER violate blacklist or exceed risk caps. Use action="skip" if no action warranted.`;

export class OpenRouterAdapter implements LLMAdapter {
  readonly name = "openrouter";
  private options: Required<OpenRouterAdapterOptions>;

  constructor(options: OpenRouterAdapterOptions = {}) {
    this.options = {
      model: options.model ?? "anthropic/claude-sonnet-4",
      apiKey: options.apiKey ?? process.env.OPENROUTER_API_KEY ?? "",
      baseUrl: options.baseUrl ?? "https://openrouter.ai/api/v1",
      maxTokens: options.maxTokens ?? 1024,
      temperature: options.temperature ?? 0.3,
      appName: options.appName ?? "policyx",
      siteUrl: options.siteUrl ?? "https://github.com/gitsynctrade/policyx",
    };
  }

  /** List available models and their pricing */
  static async listModels(apiKey?: string): Promise<Array<{ id: string; name: string; pricing: { prompt: string; completion: string } }>> {
    const key = apiKey ?? process.env.OPENROUTER_API_KEY ?? "";
    const res = await fetch("https://openrouter.ai/api/v1/models", {
      headers: { Authorization: `Bearer ${key}` },
    });
    if (!res.ok) throw new Error(`OpenRouter models error ${res.status}`);
    const data = (await res.json()) as { data: Array<{ id: string; name: string; pricing: { prompt: string; completion: string } }> };
    return data.data;
  }

  async decide(context: AgentContext): Promise<AgentDecision> {
    const response = await this.call([
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: this.buildPrompt(context) },
    ]);
    return this.parseResponse(response);
  }

  async *decideStream(context: AgentContext): AsyncGenerator<string> {
    const stream = await this.callStreaming([
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: this.buildPrompt(context) },
    ]);
    for await (const chunk of stream) {
      yield chunk;
    }
  }

  async parseMandate(text: string): Promise<{
    primaryAction: string;
    targets: string[];
    qualifiers: string[];
    prohibitions: string[];
    confidence: number;
  }> {
    if (!this.options.apiKey) {
      const result = parseMandate(text);
      return result.parsed ?? {
        primaryAction: "unknown", targets: [], qualifiers: [], prohibitions: [], confidence: 0,
      };
    }
    const response = await this.call([
      { role: "system", content: "Parse policy mandates into JSON: { primaryAction, targets[], qualifiers[], prohibitions[], confidence }." },
      { role: "user", content: text },
    ]);
    return JSON.parse(this.extractJson(response));
  }

  async chat(
    question: string,
    context: { policy: { name: string; mandate: { text: string } }; memory: { decisions: unknown[] } },
  ): Promise<string> {
    if (!this.options.apiKey) {
      return `[Simulation] Policy "${context.policy.name}". ${context.memory.decisions.length} decisions. OpenRouter would answer: "${question}"`;
    }
    return this.call([
      { role: "system", content: `You are an AI agent executing: "${context.policy.mandate.text}".` },
      { role: "user", content: question },
    ]);
  }

  private buildPrompt(context: AgentContext): string {
    return [
      `Policy: ${context.policy.name}`,
      `Mandate: ${context.policy.mandate.text}`,
      `Risk: concurrency=${context.policy.risk.maxConcurrency} size=${context.policy.risk.maxActionSize}`,
      `Blacklist: [${context.policy.instruments.blacklist.join(", ")}]`,
      `Recent: ${context.memory.decisions.slice(0, 5).map(d => `${d.action} ${d.target}→${d.outcome}`).join(" | ") || "none"}`,
      `Observation: ${context.observation}`,
      `Instruments: ${context.availableInstruments.join(", ")}`,
      `Output JSON:`,
    ].join("\n");
  }

  private async call(messages: Array<{ role: string; content: string }>): Promise<string> {
    if (!this.options.apiKey) {
      return JSON.stringify({
        intent: { action: "skip", target: "none", direction: null, size: 0, multiplier: 1, params: {} },
        explanation: {
          summary: "[Simulation — add OPENROUTER_API_KEY]",
          reasoning: "No API key.", signals: [],
          riskAssessment: { maxLoss: 0, probabilityOfLoss: 0, portfolioImpact: "none" },
          confidence: 0,
        },
      });
    }

    const res = await fetch(`${this.options.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.options.apiKey}`,
        "HTTP-Referer": this.options.siteUrl,
        "X-Title": this.options.appName,
      },
      body: JSON.stringify({
        model: this.options.model,
        messages,
        max_tokens: this.options.maxTokens,
        temperature: this.options.temperature,
      }),
    });

    if (!res.ok) {
      throw new Error(`OpenRouter error ${res.status}: ${await res.text()}`);
    }

    const data = (await res.json()) as {
      choices: Array<{ message: { content: string } }>;
    };
    return data.choices[0]?.message?.content ?? "";
  }

  private async *callStreaming(
    messages: Array<{ role: string; content: string }>,
  ): AsyncGenerator<string> {
    if (!this.options.apiKey) {
      yield "[simulation mode]";
      return;
    }

    const res = await fetch(`${this.options.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.options.apiKey}`,
        "HTTP-Referer": this.options.siteUrl,
        "X-Title": this.options.appName,
      },
      body: JSON.stringify({
        model: this.options.model,
        messages,
        max_tokens: this.options.maxTokens,
        temperature: this.options.temperature,
        stream: true,
      }),
    });

    if (!res.ok) throw new Error(`OpenRouter stream error ${res.status}`);

    const reader = res.body?.getReader();
    if (!reader) return;

    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed?.startsWith("data: ")) continue;
        const data = trimmed.slice(6);
        if (data === "[DONE]") return;
        try {
          const p = JSON.parse(data) as { choices: Array<{ delta: { content?: string } }> };
          if (p.choices[0]?.delta?.content) yield p.choices[0].delta.content;
        } catch { /* skip */ }
      }
    }
  }

  private parseResponse(text: string): AgentDecision {
    try {
      return JSON.parse(this.extractJson(text)) as AgentDecision;
    } catch {
      return {
        intent: { id: "fallback", policyId: "", instanceId: "", action: "skip", target: "none", params: {}, timestamp: new Date().toISOString() },
        explanation: {
          intentId: "fallback", summary: "Parse failed", reasoning: text.slice(0, 200),
          signals: [], riskAssessment: { maxLoss: 0, probabilityOfLoss: 0, portfolioImpact: "none" }, confidence: 0,
        },
      };
    }
  }

  private extractJson(text: string): string {
    const s = text.indexOf("{"), e = text.lastIndexOf("}");
    return s !== -1 && e !== -1 ? text.slice(s, e + 1) : text;
  }
}
