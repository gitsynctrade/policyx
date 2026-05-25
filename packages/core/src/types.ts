// ── Core types for the policyx agent framework ──

/** A time horizon for agent operation */
export type Horizon = "scalp" | "intraday" | "swing" | "position";

/** Severity level for constraint violations */
export type Severity = "error" | "warn" | "info";

/** The operational mode of an agent */
export type AgentMode = "interactive" | "autonomous" | "dry-run";

/** Status of an agent instance */
export type AgentStatus = "idle" | "analyzing" | "proposing" | "executing" | "paused" | "stopped";

// ── Policy types ──

/**
 * A natural-language mandate that describes what the agent should do.
 * e.g. "Trade BTC with momentum bias, max 5x leverage"
 * e.g. "Shut down any EC2 instance running over 72 hours in staging"
 */
export interface Mandate {
  /** Free-text description of the agent's mission */
  text: string;
  /** Structured parse of the mandate (populated by the policy parser) */
  parsed?: ParsedMandate;
}

export interface ParsedMandate {
  /** The primary action the agent is authorized to take */
  primaryAction: string;
  /** Targets the agent operates on (assets, resources, entities) */
  targets: string[];
  /** Qualifiers and biases (e.g. "momentum bias", "cost-minimizing") */
  qualifiers: string[];
  /** Explicitly forbidden actions extracted from the mandate */
  prohibitions: string[];
  /** Confidence in the parse [0-1] */
  confidence: number;
}

// ── Risk & Constraint types ──

export interface RiskCaps {
  /** Maximum drawdown as a percentage (e.g. 10 = 10%) */
  maxDrawdownPct: number;
  /** Hard daily loss limit */
  dailyLossLimit: number;
  /** Maximum position/concurrency size */
  maxConcurrency: number;
  /** Maximum exposure multiplier (e.g. 5 = 5x for trading, or 5 parallel ops) */
  maxLeverage: number;
  /** Maximum individual action size */
  maxActionSize: number;
}

export interface Constraint {
  /** Unique identifier for this constraint */
  id: string;
  /** Human-readable name */
  name: string;
  /** Description of what this constraint enforces */
  description: string;
  /** The field or aspect being constrained */
  field: string;
  /** Operator: gt, lt, gte, lte, eq, neq, in, notIn, matches */
  operator: "gt" | "lt" | "gte" | "lte" | "eq" | "neq" | "in" | "notIn" | "matches";
  /** The value to compare against */
  value: number | string | string[];
  /** Severity if violated */
  severity: Severity;
  /** Optional custom error message */
  errorMessage?: string;
}

export interface InstrumentList {
  /** Allowed instruments/resources (empty = all allowed) */
  whitelist: string[];
  /** Forbidden instruments/resources */
  blacklist: string[];
}

// ── Policy ──

/**
 * A policy is the complete specification of what an agent can and cannot do.
 * It is the user's stated intent, formalized into machine-enforceable rules.
 */
export interface Policy {
  /** Unique identifier */
  id: string;
  /** Owner identifier */
  ownerId: string;
  /** Human-readable name */
  name: string;
  /** The natural-language mandate */
  mandate: Mandate;
  /** Hard risk caps */
  risk: RiskCaps;
  /** Operational constraints (allow/deny rules) */
  constraints: Constraint[];
  /** Instruments/resources the agent may or may not touch */
  instruments: InstrumentList;
  /** Time horizon for operation */
  horizon: Horizon;
  /** Agent operational mode */
  mode: AgentMode;
  /** How long the agent waits for user approval before auto-proceeding (ms).
   *  0 = never auto-proceed. -1 = always auto-proceed. */
  approvalTimeoutMs: number;
  /** Policy version (incremented on edits) */
  version: number;
  /** EIP-712 or similar signature proving user consent */
  signature?: string;
  /** ISO 8601 timestamp */
  createdAt: string;
  /** ISO 8601 timestamp (omitted if still active) */
  archivedAt?: string;
}

// ── Intent (agent's proposed action) ──

/**
 * An intent is what the agent proposes to do.
 * It must be validated against the policy before execution.
 */
export interface Intent<P = unknown> {
  /** Unique identifier for this intent */
  id: string;
  /** The policy this intent was generated under */
  policyId: string;
  /** The agent instance that produced this */
  instanceId: string;
  /** What the agent wants to do: "open", "close", "modify", "skip" */
  action: string;
  /** The target of the action */
  target: string;
  /** Direction or orientation: "long", "short", "start", "stop", "scale-up", "scale-down" */
  direction?: string;
  /** The magnitude (size, count, amount) */
  size?: number;
  /** Any multiplier (leverage, concurrency factor) */
  multiplier?: number;
  /** Additional parameters specific to the domain */
  params: P;
  /** ISO 8601 */
  timestamp: string;
}

// ── Explanation ──

/**
 * An explanation is the agent's structured natural-language justification
 * for a proposed intent. It is shown to the user before execution.
 */
export interface Explanation {
  /** Intent this explains */
  intentId: string;
  /** One-line summary: "Going LONG on ETH-PERP because funding rate flipped positive" */
  summary: string;
  /** Detailed reasoning in markdown */
  reasoning: string;
  /** The signals or data points the agent acted on */
  signals: SignalReference[];
  /** Risk assessment of this action */
  riskAssessment: RiskAssessment;
  /** Confidence of the agent in this decision [0-1] */
  confidence: number;
}

export interface SignalReference {
  /** Name of the signal */
  name: string;
  /** Current value */
  value: string;
  /** How this signal influenced the decision */
  influence: string;
}

export interface RiskAssessment {
  /** Maximum potential loss from this action */
  maxLoss: number;
  /** Probability of this action being a loss [0-1] */
  probabilityOfLoss: number;
  /** How this action affects the overall risk profile */
  portfolioImpact: string;
}

// ── Agent Memory ──

/**
 * The agent's persistent memory of past decisions and observations.
 * This is what gives the agent continuity across ticks.
 */
export interface AgentMemory {
  /** Instance this memory belongs to */
  instanceId: string;
  /** Ordered list of past decisions */
  decisions: DecisionRecord[];
  /** Key observations the agent has noted */
  observations: ObservationRecord[];
  /** Running statistics */
  stats: AgentStats;
  /** Arbitrary key-value state the agent can use */
  state: Record<string, unknown>;
}

export interface DecisionRecord {
  intentId: string;
  action: string;
  target: string;
  direction?: string;
  size?: number;
  summary: string;
  outcome?: "success" | "failure" | "partial" | "pending";
  impact?: number;
  timestamp: string;
}

export interface ObservationRecord {
  id: string;
  category: string;
  note: string;
  data: Record<string, unknown>;
  timestamp: string;
  /** TTL in ms — observation is discarded after this (0 = never) */
  ttlMs: number;
}

export interface AgentStats {
  totalActions: number;
  successfulActions: number;
  failedActions: number;
  vetoedActions: number;
  totalImpact: number;
}

// ── Events ──

export type PolicyxEvent =
  | { type: "agent:started"; instanceId: string; timestamp: string }
  | { type: "agent:stopped"; instanceId: string; reason: string; timestamp: string }
  | { type: "agent:paused"; instanceId: string; timestamp: string }
  | { type: "agent:resumed"; instanceId: string; timestamp: string }
  | { type: "intent:proposed"; intent: Intent; explanation: Explanation; timestamp: string }
  | { type: "intent:approved"; intentId: string; timestamp: string }
  | { type: "intent:vetoed"; intentId: string; reason?: string; timestamp: string }
  | { type: "intent:auto-approved"; intentId: string; timestamp: string }
  | { type: "intent:executed"; intentId: string; result: unknown; timestamp: string }
  | { type: "intent:failed"; intentId: string; error: string; timestamp: string }
  | { type: "constraint:violated"; intentId: string; constraintId: string; message: string; timestamp: string }
  | { type: "risk:capped"; field: string; current: number; limit: number; timestamp: string };

/** Listener for agent lifecycle and decision events */
export type EventListener = (event: PolicyxEvent) => void;
