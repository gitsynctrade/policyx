import type {
  Constraint,
  Intent,
  Policy,
  AgentMemory,
  DecisionRecord,
  ObservationRecord,
  AgentStats,
} from "./types";

/**
 * ConstraintEngine enforces hard limits from the policy against agent intents.
 * It can also estimate soft risk based on the agent's current memory state.
 */
export class ConstraintEngine {
  private policy: Policy;

  constructor(policy: Policy) {
    this.policy = policy;
  }

  /** Update the policy (e.g. after user edits) */
  setPolicy(policy: Policy): void {
    this.policy = policy;
  }

  /**
   * Check whether an intent violates any hard constraints.
   * Returns a list of violations. Empty array = intent is valid.
   */
  check(intent: Intent): Constraint[] {
    const violations: Constraint[] = [];

    // 1. Blacklist check
    if (this.policy.instruments.blacklist.length > 0) {
      const match = this.policy.instruments.blacklist.some((b) =>
        intent.target.toLowerCase().includes(b.toLowerCase()),
      );
      if (match) {
        violations.push({
          id: "blacklist",
          name: "Blacklist Violation",
          description: `${intent.target} is in the blacklist`,
          field: "target",
          operator: "notIn",
          value: this.policy.instruments.blacklist,
          severity: "error",
          errorMessage: `${intent.target} is blacklisted and cannot be targeted.`,
        });
      }
    }

    // 2. Whitelist check (only when non-empty)
    if (this.policy.instruments.whitelist.length > 0) {
      const match = this.policy.instruments.whitelist.some((w) =>
        intent.target.toLowerCase().includes(w.toLowerCase()),
      );
      if (!match) {
        violations.push({
          id: "whitelist",
          name: "Whitelist Violation",
          description: `${intent.target} is not in the whitelist`,
          field: "target",
          operator: "in",
          value: this.policy.instruments.whitelist,
          severity: "error",
          errorMessage: `${intent.target} is not in the allowed whitelist.`,
        });
      }
    }

    // 3. Max action size
    if (
      intent.size != null &&
      this.policy.risk.maxActionSize !== Infinity &&
      intent.size > this.policy.risk.maxActionSize
    ) {
      violations.push({
        id: "max_action_size",
        name: "Max Action Size Exceeded",
        description: `Size ${intent.size} > max ${this.policy.risk.maxActionSize}`,
        field: "size",
        operator: "lte",
        value: this.policy.risk.maxActionSize,
        severity: "error",
      });
    }

    // 4. Max leverage / multiplier
    if (
      intent.multiplier != null &&
      this.policy.risk.maxLeverage !== Infinity &&
      intent.multiplier > this.policy.risk.maxLeverage
    ) {
      violations.push({
        id: "max_leverage",
        name: "Max Leverage Exceeded",
        description: `Multiplier ${intent.multiplier} > max ${this.policy.risk.maxLeverage}`,
        field: "multiplier",
        operator: "lte",
        value: this.policy.risk.maxLeverage,
        severity: "error",
      });
    }

    // 5. Custom policy constraints
    for (const constraint of this.policy.constraints) {
      const fieldValue = (intent.params as Record<string, unknown>)?.[constraint.field];
      if (fieldValue === undefined) continue;

      if (this.evaluateConstraint(constraint, fieldValue)) {
        violations.push(constraint);
      }
    }

    return violations;
  }

  /**
   * Check whether the agent has exceeded risk caps given current memory.
   * Returns a list of risk alerts (warnings, not necessarily hard errors).
   */
  checkRisk(memory: AgentMemory): Constraint[] {
    const alerts: Constraint[] = [];
    const { risk } = this.policy;
    const { stats } = memory;

    // Drawdown check
    const impacts = memory.decisions
      .filter((d) => d.impact != null)
      .map((d) => d.impact!);
    const drawdown = this.computeDrawdown(impacts);
    if (drawdown > risk.maxDrawdownPct) {
      alerts.push({
        id: "max_drawdown",
        name: "Max Drawdown Exceeded",
        description: `Current drawdown ${drawdown.toFixed(1)} exceeds max ${risk.maxDrawdownPct}`,
        field: "drawdown",
        operator: "lte",
        value: risk.maxDrawdownPct,
        severity: "error",
      });
    }

    // Daily loss check (simplified: check today's decisions)
    const today = new Date().toISOString().slice(0, 10);
    const todayLoss = memory.decisions
      .filter((d) => d.timestamp.startsWith(today) && (d.impact ?? 0) < 0)
      .reduce((sum, d) => sum + Math.abs(d.impact ?? 0), 0);

    if (risk.dailyLossLimit !== Infinity && todayLoss > risk.dailyLossLimit) {
      alerts.push({
        id: "daily_loss_limit",
        name: "Daily Loss Limit Hit",
        description: `Today's loss ${todayLoss} exceeds limit ${risk.dailyLossLimit}`,
        field: "dailyLoss",
        operator: "lte",
        value: risk.dailyLossLimit,
        severity: "error",
      });
    }

    // Concurrency check
    const activeActions = memory.decisions.filter((d) => d.outcome === "pending").length;
    if (activeActions >= risk.maxConcurrency) {
      alerts.push({
        id: "max_concurrency",
        name: "Max Concurrency Reached",
        description: `${activeActions} active actions, max is ${risk.maxConcurrency}`,
        field: "concurrency",
        operator: "lte",
        value: risk.maxConcurrency,
        severity: "warn",
      });
    }

    return alerts;
  }

  private evaluateConstraint(constraint: Constraint, fieldValue: unknown): boolean {
    const num = Number(fieldValue);
    const str = String(fieldValue);

    switch (constraint.operator) {
      case "gt":
        return num <= Number(constraint.value);
      case "lt":
        return num >= Number(constraint.value);
      case "gte":
        return num < Number(constraint.value);
      case "lte":
        return num > Number(constraint.value);
      case "eq":
        return fieldValue !== constraint.value;
      case "neq":
        return fieldValue === constraint.value;
      case "in":
        return !(constraint.value as string[]).includes(str);
      case "notIn":
        return (constraint.value as string[]).includes(str);
      case "matches":
        return !new RegExp(String(constraint.value)).test(str);
      default:
        return false;
    }
  }

  private computeDrawdown(impacts: number[]): number {
    if (impacts.length === 0) return 0;
    let peak = 0;
    let cumulative = 0;
    let maxDD = 0;
    for (const v of impacts) {
      cumulative += v;
      if (cumulative > peak) peak = cumulative;
      const dd = peak - cumulative;
      if (dd > maxDD) maxDD = dd;
    }
    return maxDD;
  }
}
