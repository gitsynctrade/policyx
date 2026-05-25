/**
 * Ollama adapter — run models locally, no API keys needed.
 *
 * Supports Llama 3, Mistral, Phi, Gemma, and any GGUF model.
 * Requires Ollama running locally: https://ollama.com
 *
 * @example
 * ```ts
 * import { OllamaAdapter } from "@policyx/adapters/ollama";
 * const llm = new OllamaAdapter({ model: "llama3.1:8b", baseUrl: "http://localhost:11434" });
 * ```
 *
 * Recommended models for policyx:
 *   "llama3.1:8b"         — good balance of speed + quality
 *   "mistral:7b"          — excellent for structured JSON
 *   "phi3:14b"            — small but capable
 *   "qwen2.5:7b"          — strong reasoning
 */

import type { LLMAdapter, AgentContext, AgentDecision } from "./types";
import { parseMandate } from "@policyx/core";

export interface OllamaAdapterOptions {
  model?: string;
  baseUrl?: string;
  temperature?: number;
  numPredict?: number;
}

const SYSTEM_PROMPT = `You are an AI agent executing a user-defined policy.
Output ONLY valid JSON:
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
NEVER violate blacklist. NEVER exceed risk caps. Use action="skip" if no action warranted.`;

export class OllamaAdapter implements LLMAdapter {
  readonly name = "ollama";
  private options: Required<OllamaAdapterOptions>;

  constructor(options: OllamaAdapterOptions = {}) {
    this.options = {
      model: options.model ?? "llama3.1:8b",
      baseUrl: options.baseUrl ?? "http://localhost:11434",
      temperature: options.temperature ?? 0.3,
      numPredict: options.numPredict ?? 1024,
    };
  }

  /** Check if Ollama is running and list available models */
  static async ping(baseUrl = "http://localhost:11434"): Promise<boolean> {
    try {
      const res = await fetch(`${baseUrl}/api/tags`);
      return res.ok;
    } catch {
      return false;
    }
  }

  /** Pull a model if not already available */
  static async pullModel(model: string, baseUrl = "http://localhost:11434"): Promise<void> {
    const res = await fetch(`${baseUrl}/api/pull`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: model, stream: false }),
    });
    if (!res.ok) throw new Error(`Failed to pull ${model}: ${await res.text()}`);
  }

  async decide(context: AgentContext): Promise<AgentDecision> {
    const prompt = this.buildPrompt(context);
    const response = await this.call(SYSTEM_PROMPT, prompt);
    return this.parseResponse(response);
  }

  async *decideStream(context: AgentContext): AsyncGenerator<string> {
    const prompt = this.buildPrompt(context);
    for await (const chunk of this.callStreaming(SYSTEM_PROMPT, prompt)) {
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
    try {
      const response = await this.call(
        "Parse policy mandates into JSON: { primaryAction, targets[], qualifiers[], prohibitions[], confidence }.",
        text,
      );
      return JSON.parse(this.extractJson(response));
    } catch {
      const result = parseMandate(text);
      return result.parsed ?? {
        primaryAction: "unknown", targets: [], qualifiers: [], prohibitions: [], confidence: 0,
      };
    }
  }

  async chat(
    question: string,
    context: { policy: { name: string; mandate: { text: string } }; memory: { decisions: unknown[] } },
  ): Promise<string> {
    return this.call(
      `You are an AI agent with policy: "${context.policy.mandate.text}". Answer concisely.`,
      question,
    );
  }

  private buildPrompt(context: AgentContext): string {
    return [
      `Policy: ${context.policy.name}`,
      `Mandate: ${context.policy.mandate.text}`,
      `Risk caps: concurrency=${context.policy.risk.maxConcurrency}, size=${context.policy.risk.maxActionSize}`,
      `Blacklist: [${context.policy.instruments.blacklist.join(", ") || "none"}]`,
      `Recent decisions: ${context.memory.decisions.slice(0, 5).map(d => `${d.action} ${d.target}→${d.outcome}`).join(" | ") || "none"}`,
      `Current observation: ${context.observation}`,
      `Available instruments: ${context.availableInstruments.join(", ")}`,
      `Output JSON:`,
    ].join("\n");
  }

  private async call(system: string, user: string): Promise<string> {
    const res = await fetch(`${this.options.baseUrl}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.options.model,
        prompt: `${system}\n\n${user}`,
        stream: false,
        options: {
          temperature: this.options.temperature,
          num_predict: this.options.numPredict,
        },
      }),
    });

    if (!res.ok) {
      throw new Error(
        `Ollama error ${res.status}: Is Ollama running? Try: ollama serve\n` +
        `Model '${this.options.model}' may need: ollama pull ${this.options.model}`
      );
    }

    const data = (await res.json()) as { response: string };
    return data.response;
  }

  private async *callStreaming(system: string, user: string): AsyncGenerator<string> {
    const res = await fetch(`${this.options.baseUrl}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.options.model,
        prompt: `${system}\n\n${user}`,
        stream: true,
        options: { temperature: this.options.temperature, num_predict: this.options.numPredict },
      }),
    });

    if (!res.ok) throw new Error(`Ollama stream error ${res.status}`);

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
        if (!line.trim()) continue;
        try {
          const p = JSON.parse(line) as { response?: string; done?: boolean };
          if (p.response) yield p.response;
          if (p.done) return;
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
