/**
 * Anthropic (Claude) adapter for policyx.
 *
 * Uses the Anthropic Messages API. Requires ANTHROPIC_API_KEY env var.
 *
 * @example
 * ```ts
 * import { ClaudeAdapter } from "@policyx/adapters/anthropic";
 * const llm = new ClaudeAdapter({ model: "claude-sonnet-4-20250514" });
 * const decision = await llm.decide({ policy, memory, observation, availableInstruments });
 * ```
 */

import type { LLMAdapter, AgentContext, AgentDecision } from "./types";
import { parseMandate } from "@policyx/core";

export interface ClaudeAdapterOptions {
  /** Model identifier */
  model?: string;
  /** Anthropic API key (defaults to ANTHROPIC_API_KEY env var) */
  apiKey?: string;
  /** Base URL for API (useful for proxies) */
  baseUrl?: string;
  /** Max tokens for generation */
  maxTokens?: number;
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

export class ClaudeAdapter implements LLMAdapter {
  readonly name = "claude";
  private options: Required<ClaudeAdapterOptions>;

  constructor(options: ClaudeAdapterOptions = {}) {
    this.options = {
      model: options.model ?? "claude-sonnet-4-20250514",
      apiKey: options.apiKey ?? process.env.ANTHROPIC_API_KEY ?? "",
      baseUrl: options.baseUrl ?? "https://api.anthropic.com",
      maxTokens: options.maxTokens ?? 1024,
    };
  }

  async decide(context: AgentContext): Promise<AgentDecision> {
    const prompt = this.buildPrompt(context);
    const response = await this.call(prompt);
    return this.parseResponse(response);
  }

  async parseMandate(text: string): Promise<{
    primaryAction: string;
    targets: string[];
    qualifiers: string[];
    prohibitions: string[];
    confidence: number;
  }> {
    // Fall back to deterministic parser if API key not configured
    if (!this.options.apiKey) {
      const result = parseMandate(text);
      return result.parsed ?? {
        primaryAction: "unknown",
        targets: [],
        qualifiers: [],
        prohibitions: [],
        confidence: 0,
      };
    }

    const response = await this.call(
      `Parse this policy mandate into structured form. Output JSON with fields: primaryAction, targets (string[]), qualifiers (string[]), prohibitions (string[]), confidence (0-1).\n\nMandate: ${text}`
    );
    return JSON.parse(this.extractJson(response));
  }

  async chat(
    question: string,
    context: { policy: { name: string; mandate: { text: string } }; memory: { decisions: unknown[] } },
  ): Promise<string> {
    if (!this.options.apiKey) {
      return `[Simulation mode] Policy "${context.policy.name}" with mandate: ${context.policy.mandate.text}. ${context.memory.decisions.length} decisions recorded. In production, Claude would answer: "${question}"`;
    }

    const response = await this.call(
      `You are an AI agent executing the following policy: "${context.policy.mandate.text}".\n\n` +
      `The user asks: ${question}\n\n` +
      `Answer helpfully and concisely.`
    );
    return response;
  }

  // ── Private methods ──

  private buildPrompt(context: AgentContext): string {
    const recentDecisions = context.memory.decisions.slice(0, 5)
      .map((d) => `- ${d.action} ${d.target} → ${d.outcome} (${d.summary})`)
      .join("\n");

    return [
      SYSTEM_PROMPT,
      "",
      "=== POLICY ===",
      `Name: ${context.policy.name}`,
      `Mandate: ${context.policy.mandate.text}`,
      `Mode: ${context.policy.mode}`,
      `Risk Caps: maxConcurrency=${context.policy.risk.maxConcurrency}, maxActionSize=${context.policy.risk.maxActionSize}`,
      `Instruments: whitelist=[${context.policy.instruments.whitelist.join(", ")}] blacklist=[${context.policy.instruments.blacklist.join(", ")}]`,
      "",
      "=== RECENT DECISIONS ===",
      recentDecisions || "(none)",
      "",
      "=== CURRENT OBSERVATION ===",
      context.observation,
      "",
      "=== AVAILABLE INSTRUMENTS ===",
      context.availableInstruments.join(", "),
      "",
      "Propose your next action as JSON:",
    ].join("\n");
  }

  private async call(prompt: string): Promise<string> {
    if (!this.options.apiKey) {
      // Simulation mode — return a placeholder when no API key
      return JSON.stringify({
        intent: {
          action: "skip",
          target: "none",
          direction: null,
          size: 0,
          multiplier: 1,
          params: {},
        },
        explanation: {
          summary: "[Simulation mode — add ANTHROPIC_API_KEY for real AI]",
          reasoning: "No API key configured. Running in simulation mode.",
          signals: [],
          riskAssessment: { maxLoss: 0, probabilityOfLoss: 0, portfolioImpact: "none" },
          confidence: 0,
        },
      });
    }

    const res = await fetch(`${this.options.baseUrl}/v1/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": this.options.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: this.options.model,
        max_tokens: this.options.maxTokens,
        messages: [{ role: "user", content: prompt }],
      }),
    });

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Claude API error ${res.status}: ${err}`);
    }

    const data = (await res.json()) as {
      content: Array<{ type: string; text: string }>;
    };

    return data.content[0]?.text ?? "";
  }

  private parseResponse(text: string): AgentDecision {
    const json = this.extractJson(text);
    try {
      return JSON.parse(json) as AgentDecision;
    } catch {
      // Fallback: if JSON parsing fails, return a skip
      return {
        intent: {
          id: "fallback",
          policyId: "",
          instanceId: "",
          action: "skip",
          target: "none",
          params: {},
          timestamp: new Date().toISOString(),
        },
        explanation: {
          intentId: "fallback",
          summary: "Failed to parse agent response",
          reasoning: `Raw response: ${text.slice(0, 200)}`,
          signals: [],
          riskAssessment: { maxLoss: 0, probabilityOfLoss: 0, portfolioImpact: "none" },
          confidence: 0,
        },
      };
    }
  }

  private extractJson(text: string): string {
    // Try to find JSON between the first { and last }
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start !== -1 && end !== -1) {
      return text.slice(start, end + 1);
    }
    return text;
  }
}
