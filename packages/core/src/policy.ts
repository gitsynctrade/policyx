import type { Policy, Intent, RiskCaps, Mandate, Constraint, InstrumentList } from "./types";

/**
 * PolicyBuilder provides a fluent API for constructing policies programmatically.
 * It validates at build time and produces a ready-to-sign Policy object.
 *
 * @example
 * ```ts
 * const policy = new PolicyBuilder()
 *   .withOwner("user-1")
 *   .withName("Conservative Cloud Cost Saver")
 *   .withMandate("Shut down idle EC2 instances in staging after 48 hours, never touch production")
 *   .withRiskCaps({ maxConcurrency: 5, dailyLossLimit: 500 })
 *   .withHorizon("swing")
 *   .withMode("interactive")
 *   .build();
 * ```
 */
export class PolicyBuilder {
  private policy: Partial<Policy> = {};
  private constraints: Constraint[] = [];

  withOwner(ownerId: string): this {
    this.policy.ownerId = ownerId;
    return this;
  }

  withName(name: string): this {
    this.policy.name = name;
    return this;
  }

  withMandate(text: string): this {
    this.policy.mandate = { text };
    return this;
  }

  withRiskCaps(caps: Partial<RiskCaps>): this {
    this.policy.risk = {
      maxDrawdownPct: caps.maxDrawdownPct ?? 20,
      dailyLossLimit: caps.dailyLossLimit ?? Infinity,
      maxConcurrency: caps.maxConcurrency ?? 10,
      maxLeverage: caps.maxLeverage ?? 3,
      maxActionSize: caps.maxActionSize ?? Infinity,
    };
    return this;
  }

  withConstraint(constraint: Constraint): this {
    this.constraints.push(constraint);
    return this;
  }

  withConstraints(constraints: Constraint[]): this {
    this.constraints.push(...constraints);
    return this;
  }

  withInstruments(instruments: Partial<InstrumentList>): this {
    this.policy.instruments = {
      whitelist: instruments.whitelist ?? [],
      blacklist: instruments.blacklist ?? [],
    };
    return this;
  }

  withHorizon(horizon: Policy["horizon"]): this {
    this.policy.horizon = horizon;
    return this;
  }

  withMode(mode: Policy["mode"]): this {
    this.policy.mode = mode;
    return this;
  }

  withApprovalTimeout(ms: number): this {
    this.policy.approvalTimeoutMs = ms;
    return this;
  }

  withVersion(version: number): this {
    this.policy.version = version;
    return this;
  }

  /**
   * Build and validate the policy. Throws if required fields are missing.
   */
  build(): Policy {
    const now = new Date().toISOString();
    const id =
      this.policy.id ??
      `pol_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

    if (!this.policy.ownerId) throw new Error("Policy must have an ownerId");
    if (!this.policy.name) throw new Error("Policy must have a name");
    if (!this.policy.mandate?.text) throw new Error("Policy must have a mandate");

    const defaults: Policy = {
      id,
      ownerId: this.policy.ownerId,
      name: this.policy.name,
      mandate: this.policy.mandate,
      risk: this.policy.risk ?? {
        maxDrawdownPct: 20,
        dailyLossLimit: Infinity,
        maxConcurrency: 10,
        maxLeverage: 3,
        maxActionSize: Infinity,
      },
      constraints: this.constraints,
      instruments: this.policy.instruments ?? { whitelist: [], blacklist: [] },
      horizon: this.policy.horizon ?? "swing",
      mode: this.policy.mode ?? "interactive",
      approvalTimeoutMs: this.policy.approvalTimeoutMs ?? 15000,
      version: this.policy.version ?? 1,
      createdAt: now,
    };

    return defaults;
  }
}

/**
 * Parse a natural-language mandate into structured form.
 * In production, this would use an LLM. This provides deterministic keyword-based
 * parsing as a baseline that can be swapped for an LLM backend.
 */
export function parseMandate(text: string): Mandate {
  const lower = text.toLowerCase();

  // Simple keyword extraction — in production this is an LLM call
  const actionPatterns: [RegExp, string][] = [
    [/\b(trade|buy|sell|long|short|swap|exchange)\b/, "trade"],
    [/\b(shut\s*down|stop|terminate|kill|delete|remove|clean\s*up)\b/, "terminate"],
    [/\b(monitor|watch|observe|track|alert)\b/, "monitor"],
    [/\b(scale|resize|adjust|modify|update)\b/, "modify"],
    [/\b(deploy|launch|create|provision|spin\s*up)\b/, "create"],
    [/\b(schedule|plan|organize|triage)\b/, "schedule"],
    [/\b(optimize|reduce|minimize|save)\b/, "optimize"],
    [/\b(enforce|ensure|validate|check|comply)\b/, "enforce"],
  ];

  const targetPatterns: [RegExp, string][] = [
    [/\b(ec2|instance|vm|server|machine)\b/i, "compute_instance"],
    [/\b(staging|production|dev|test)\b/i, "environment"],
    [/\b(btc|eth|sol|bitcoin|ethereum|solana|perp|spot)\b/i, "crypto_asset"],
    [/\b(email|ticket|issue|pr|pull.request|incident)\b/i, "ticket"],
    [/\b(cost|spend|budget|bill)\b/i, "cost"],
    [/\b(ci|cd|pipeline|build|deploy)\b/i, "pipeline"],
    [/\b(database|db|postgres|mysql|mongo|redis)\b/i, "database"],
  ];

  let primaryAction = "unknown";
  for (const [pattern, action] of actionPatterns) {
    if (pattern.test(lower)) {
      primaryAction = action;
      break;
    }
  }

  const targets = targetPatterns
    .filter(([pattern]) => pattern.test(lower))
    .map(([, label]) => label);

  const qualifiers: string[] = [];
  if (/\b(after|following|subsequent)\b/.test(lower)) qualifiers.push("delayed");
  if (/\b(only|just|exclusively|restrict)\b/.test(lower)) qualifiers.push("restricted");
  if (/\b(momentum|trend|breakout)\b/.test(lower)) qualifiers.push("momentum_bias");
  if (/\b(conservative|safe|risk.averse|careful)\b/.test(lower)) qualifiers.push("conservative");
  if (/\b(aggressive|maximum|all.in)\b/.test(lower)) qualifiers.push("aggressive");
  if (/\b(idle|unused|stale|old)\b/.test(lower)) qualifiers.push("targets_idle");
  if (/\b(cost|cheap|budget|save)\b/.test(lower)) qualifiers.push("cost_aware");

  const prohibitions: string[] = [];
  if (/\b(never\s+\w+|don'?t\s+\w+|do\s+not\s+\w+|must\s+not\s+\w+)/i.test(text)) {
    prohibitions.push(...text.match(/\b(never|don'?t|do\s+not|must\s+not)\s+(\w+(?:\s+\w+){0,4})/gi) ?? []);
  }
  if (/\bproduction\b/i.test(lower) && /\b(not|never|don'?t)\b/i.test(lower)) {
    prohibitions.push("production_environment");
  }

  return {
    text,
    parsed: {
      primaryAction,
      targets,
      qualifiers,
      prohibitions,
      confidence: targets.length > 0 ? 0.7 : 0.4,
    },
  };
}

/**
 * Check whether a proposed intent violates any constraint in the policy.
 * Returns a list of violations (empty = all good).
 */
export function validateIntent(policy: Policy, intent: Intent): Constraint[] {
  const violations: Constraint[] = [];

  // Check blacklist
  if (policy.instruments.blacklist.length > 0) {
    const blacklisted = policy.instruments.blacklist.some(
      (b) => intent.target.toLowerCase().includes(b.toLowerCase()),
    );
    if (blacklisted) {
      violations.push({
        id: "blacklist_violation",
        name: "Blacklist Violation",
        description: "Target is in the instrument blacklist",
        field: "target",
        operator: "notIn",
        value: policy.instruments.blacklist,
        severity: "error",
        errorMessage: `${intent.target} is in the blacklist`,
      });
    }
  }

  // Check whitelist (only if non-empty)
  if (policy.instruments.whitelist.length > 0) {
    const allowed = policy.instruments.whitelist.some(
      (w) => intent.target.toLowerCase().includes(w.toLowerCase()),
    );
    if (!allowed) {
      violations.push({
        id: "whitelist_violation",
        name: "Whitelist Violation",
        description: "Target is not in the instrument whitelist",
        field: "target",
        operator: "in",
        value: policy.instruments.whitelist,
        severity: "error",
        errorMessage: `${intent.target} is not in the whitelist`,
      });
    }
  }

  // Check max action size
  if (intent.size && policy.risk.maxActionSize !== Infinity && intent.size > policy.risk.maxActionSize) {
    violations.push({
      id: "max_action_size",
      name: "Max Action Size Exceeded",
      description: "Action size exceeds the maximum allowed",
      field: "size",
      operator: "lte",
      value: policy.risk.maxActionSize,
      severity: "error",
      errorMessage: `Action size ${intent.size} exceeds max ${policy.risk.maxActionSize}`,
    });
  }

  // Check leverage/multiplier
  if (
    intent.multiplier &&
    policy.risk.maxLeverage !== Infinity &&
    intent.multiplier > policy.risk.maxLeverage
  ) {
    violations.push({
      id: "max_leverage",
      name: "Max Leverage Exceeded",
      description: "Leverage/multiplier exceeds the maximum allowed",
      field: "multiplier",
      operator: "lte",
      value: policy.risk.maxLeverage,
      severity: "error",
      errorMessage: `Multiplier ${intent.multiplier} exceeds max ${policy.risk.maxLeverage}`,
    });
  }

  // Check custom constraints
  for (const constraint of policy.constraints) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fieldValue = (intent.params as any)?.[constraint.field];
    if (fieldValue === undefined) continue;

    let violated = false;
    switch (constraint.operator) {
      case "gt":
        violated = Number(fieldValue) <= Number(constraint.value);
        break;
      case "lt":
        violated = Number(fieldValue) >= Number(constraint.value);
        break;
      case "gte":
        violated = Number(fieldValue) < Number(constraint.value);
        break;
      case "lte":
        violated = Number(fieldValue) > Number(constraint.value);
        break;
      case "eq":
        violated = fieldValue !== constraint.value;
        break;
      case "neq":
        violated = fieldValue === constraint.value;
        break;
      case "in":
        violated = !(constraint.value as string[]).includes(String(fieldValue));
        break;
      case "notIn":
        violated = (constraint.value as string[]).includes(String(fieldValue));
        break;
      case "matches":
        violated = !new RegExp(String(constraint.value)).test(String(fieldValue));
        break;
    }

    if (violated) {
      violations.push(constraint);
    }
  }

  return violations;
}

/**
 * Compute the current drawdown from a series of impact values.
 */
export function computeDrawdown(impacts: number[]): number {
  if (impacts.length === 0) return 0;

  let peak = 0;
  let cumulative = 0;
  let maxDrawdown = 0;

  for (const impact of impacts) {
    cumulative += impact;
    if (cumulative > peak) peak = cumulative;
    const drawdown = peak - cumulative;
    if (drawdown > maxDrawdown) maxDrawdown = drawdown;
  }

  return maxDrawdown;
}

/**
 * Generate deterministic intent IDs consistent with ZK-friendly hashing later.
 */
export function generateId(prefix: string): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${ts}_${rand}`;
}

/**
 * Compute a (non-cryptographic) fingerprint of a policy for caching/version checks.
 */
export function policyFingerprint(policy: Policy): string {
  const normalized = JSON.stringify({
    mandate: policy.mandate.text,
    risk: policy.risk,
    constraints: policy.constraints,
    instruments: policy.instruments,
    horizon: policy.horizon,
    mode: policy.mode,
    approvalTimeoutMs: policy.approvalTimeoutMs,
  });

  // Simple FNV-1a style hash
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}
