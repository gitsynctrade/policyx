/**
 * OpenAI (GPT-4o, GPT-4-turbo) adapter for policyx.
 *
 * Uses the OpenAI chat completions API. Requires OPENAI_API_KEY env var.
 *
 * @example
 * ```ts
 * import { OpenAIAdapter } from "@policyx/adapters/openai";
 * const llm = new OpenAIAdapter({ model: "gpt-4o" });
 * ```
 */

import type { LLMAdapter, AgentContext, AgentDecision } from "./types";
import { parseMandate } from "@policyx/core";

export interface OpenAIAdapterOptions {
  model?: string;
  apiKey?: string;
  baseUrl?: string;
  maxTokens?: number;
  temperature?: number;
}

const SYSTEM_PROMPT = `You are an AI agent that executes against a user-defined policy.
Your job: observe the current situation, propose an action (intent) that stays within
the policy's constraints, and explain your reasoning.

You MUST output valid JSON in this exact format:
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
    "summary": "one-line summary of what you're doing and why",
    "reasoning": "detailed markdown reasoning",
    "signals": [{"name": "signal name", "value": "value", "influence": "how it affected decision"}],
    "riskAssessment": {"maxLoss": number, "probabilityOfLoss": 0-1, "portfolioImpact": "string"},
    "confidence": 0-1
  }
}

CONSTRAINTS:
- NEVER violate the policy's blacklist
- NEVER exceed risk caps (maxConcurrency, maxActionSize, dailyLossLimit)
- If no action is warranted, use action="skip"
- Every decision MUST have an explanation`;

export class OpenAIAdapter implements LLMAdapter {
  readonly name = "openai";
  private options: Required<OpenAIAdapterOptions>;

  constructor(options: OpenAIAdapterOptions = {}) {
    this.options = {
      model: options.model ?? "gpt-4o",
      apiKey: options.apiKey ?? process.env.OPENAI_API_KEY ?? "",
      baseUrl: options.baseUrl ?? "https://api.openai.com",
      maxTokens: options.maxTokens ?? 1024,
      temperature: options.temperature ?? 0.3,
    };
  }

  async decide(context: AgentContext): Promise<AgentDecision> {
    const prompt = this.buildPrompt(context);
    const response = await this.call([
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: prompt },
    ]);
    return this.parseResponse(response);
  }

  /** Streaming variant — yields partial JSON as it arrives */
  async *decideStream(context: AgentContext): AsyncGenerator<string> {
    const prompt = this.buildPrompt(context);
    const stream = await this.callStreaming([
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: prompt },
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
      { role: "system", content: "Parse policy mandates into structured JSON. Output: { primaryAction, targets[], qualifiers[], prohibitions[], confidence (0-1) }." },
      { role: "user", content: `Parse: ${text}` },
    ]);
    return JSON.parse(this.extractJson(response));
  }

  async chat(
    question: string,
    context: { policy: { name: string; mandate: { text: string } }; memory: { decisions: unknown[] } },
  ): Promise<string> {
    if (!this.options.apiKey) {
      return `[Simulation] Policy "${context.policy.name}". ${context.memory.decisions.length} decisions. In production, GPT-4o would answer: "${question}"`;
    }
    return this.call([
      { role: "system", content: `You are an AI agent executing: "${context.policy.mandate.text}". Answer helpfully.` },
      { role: "user", content: question },
    ]);
  }

  private buildPrompt(context: AgentContext): string {
    const recentDecisions = context.memory.decisions.slice(0, 5)
      .map((d) => `- ${d.action} ${d.target} → ${d.outcome} (${d.summary})`)
      .join("\n");

    return [
      "=== POLICY ===",
      `Name: ${context.policy.name}`,
      `Mandate: ${context.policy.mandate.text}`,
      `Risk Caps: maxConcurrency=${context.policy.risk.maxConcurrency}, maxActionSize=${context.policy.risk.maxActionSize}`,
      `Blacklist: [${context.policy.instruments.blacklist.join(", ")}]`,
      "",
      "=== RECENT DECISIONS ===",
      recentDecisions || "(none)",
      "",
      "=== OBSERVATION ===",
      context.observation,
      "",
      "=== INSTRUMENTS ===",
      context.availableInstruments.join(", "),
      "",
      "Propose your next action as JSON:",
    ].join("\n");
  }

  private async call(messages: Array<{ role: string; content: string }>): Promise<string> {
    if (!this.options.apiKey) {
      return JSON.stringify({
        intent: { action: "skip", target: "none", direction: null, size: 0, multiplier: 1, params: {} },
        explanation: {
          summary: "[Simulation — add OPENAI_API_KEY for real AI]",
          reasoning: "No API key configured.",
          signals: [], riskAssessment: { maxLoss: 0, probabilityOfLoss: 0, portfolioImpact: "none" },
          confidence: 0,
        },
      });
    }

    const res = await fetch(`${this.options.baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.options.apiKey}`,
      },
      body: JSON.stringify({
        model: this.options.model,
        messages,
        max_tokens: this.options.maxTokens,
        temperature: this.options.temperature,
        response_format: { type: "json_object" },
      }),
    });

    if (!res.ok) {
      throw new Error(`OpenAI API error ${res.status}: ${await res.text()}`);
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
      yield "[simulation mode — no API key]";
      return;
    }

    const res = await fetch(`${this.options.baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.options.apiKey}`,
      },
      body: JSON.stringify({
        model: this.options.model,
        messages,
        max_tokens: this.options.maxTokens,
        temperature: this.options.temperature,
        stream: true,
      }),
    });

    if (!res.ok) {
      throw new Error(`OpenAI stream error ${res.status}: ${await res.text()}`);
    }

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
        if (!trimmed || !trimmed.startsWith("data: ")) continue;
        const data = trimmed.slice(6);
        if (data === "[DONE]") return;

        try {
          const parsed = JSON.parse(data) as {
            choices: Array<{ delta: { content?: string } }>;
          };
          const content = parsed.choices[0]?.delta?.content;
          if (content) yield content;
        } catch {
          // skip malformed chunks
        }
      }
    }
  }

  private parseResponse(text: string): AgentDecision {
    try {
      return JSON.parse(this.extractJson(text)) as AgentDecision;
    } catch {
      return {
        intent: {
          id: "fallback", policyId: "", instanceId: "",
          action: "skip", target: "none", params: {},
          timestamp: new Date().toISOString(),
        },
        explanation: {
          intentId: "fallback",
          summary: "Failed to parse agent response",
          reasoning: `Raw: ${text.slice(0, 200)}`,
          signals: [], riskAssessment: { maxLoss: 0, probabilityOfLoss: 0, portfolioImpact: "none" },
          confidence: 0,
        },
      };
    }
  }

  private extractJson(text: string): string {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    return start !== -1 && end !== -1 ? text.slice(start, end + 1) : text;
  }
}
