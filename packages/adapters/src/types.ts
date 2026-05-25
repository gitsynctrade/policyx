/**
 * LLM Adapter Interface — all LLM backends implement this.
 *
 * policyx is model-agnostic. Swap backends by changing the adapter.
 */

import type { Intent, Explanation, Policy, AgentMemory } from "@policyx/core";

/**
 * Context passed to the LLM at each agent tick.
 */
export interface AgentContext {
  /** The user's policy */
  policy: Policy;
  /** Current agent memory (past decisions, observations) */
  memory: AgentMemory;
  /** Current market/environment observation */
  observation: string;
  /** Available instruments/resources the agent can act on */
  availableInstruments: string[];
}

/**
 * Structured output the LLM must produce at each tick.
 */
export interface AgentDecision {
  /** Proposed action */
  intent: Intent;
  /** Structured plain-language explanation */
  explanation: Explanation;
}

/**
 * Interface that all LLM backends must satisfy.
 */
export interface LLMAdapter {
  /** A human-readable name for this adapter */
  readonly name: string;

  /** Generate the next agent decision given the current context */
  decide(context: AgentContext): Promise<AgentDecision>;

  /** Parse a natural-language mandate into structured form */
  parseMandate(text: string): Promise<{
    primaryAction: string;
    targets: string[];
    qualifiers: string[];
    prohibitions: string[];
    confidence: number;
  }>;

  /** Answer a user's question about a past decision (chat interface) */
  chat(
    question: string,
    context: { policy: Policy; memory: AgentMemory },
  ): Promise<string>;
}
