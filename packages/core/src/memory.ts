import type {
  AgentMemory,
  DecisionRecord,
  ObservationRecord,
  AgentStats,
} from "./types";

/**
 * MemoryStore provides the agent's persistent memory: decisions made, observations noted,
 * and running statistics. This is the agent's "context window" across ticks.
 *
 * The memory is designed to be:
 * - Append-only (immutable history)
 * - Queryable by category, date, outcome
 * - Prunable (TTL on observations, configurable retention on decisions)
 * - Serializable (can be persisted to disk or DB)
 *
 * @example
 * ```ts
 * const mem = new MemoryStore("agent-1");
 * mem.recordDecision({ intentId: "int_1", action: "open", target: "ETH", ... });
 * mem.recordObservation({ category: "market", note: "Funding rate positive", ... });
 * console.log(mem.getStats());
 * ```
 */
export class MemoryStore {
  private memory: AgentMemory;
  private maxDecisions: number;

  constructor(instanceId: string, maxDecisions = 10000) {
    this.maxDecisions = maxDecisions;
    this.memory = {
      instanceId,
      decisions: [],
      observations: [],
      stats: {
        totalActions: 0,
        successfulActions: 0,
        failedActions: 0,
        vetoedActions: 0,
        totalImpact: 0,
      },
      state: {},
    };
  }

  /** Return the full memory snapshot (for serialization) */
  snapshot(): AgentMemory {
    return structuredClone(this.memory);
  }

  /** Load a previously saved snapshot */
  load(snapshot: AgentMemory): void {
    this.memory = structuredClone(snapshot);
  }

  // ── Decisions ──

  recordDecision(record: DecisionRecord): void {
    this.memory.decisions.unshift(record);

    // Trim if over limit
    if (this.memory.decisions.length > this.maxDecisions) {
      this.memory.decisions = this.memory.decisions.slice(0, this.maxDecisions);
    }

    // Update stats
    this.memory.stats.totalActions++;
    if (record.outcome === "success") this.memory.stats.successfulActions++;
    if (record.outcome === "failure") this.memory.stats.failedActions++;
    if (record.impact != null) this.memory.stats.totalImpact += record.impact;
  }

  markVetoed(intentId: string): void {
    this.memory.stats.vetoedActions++;
    const decision = this.memory.decisions.find((d) => d.intentId === intentId);
    if (decision) {
      decision.outcome = "failure";
    }
  }

  getDecisions(options?: {
    category?: string;
    since?: string;
    outcome?: DecisionRecord["outcome"];
    limit?: number;
  }): DecisionRecord[] {
    let results = [...this.memory.decisions];

    if (options?.category) {
      results = results.filter((d) => d.action === options.category);
    }
    if (options?.since) {
      results = results.filter((d) => d.timestamp >= options.since!);
    }
    if (options?.outcome) {
      results = results.filter((d) => d.outcome === options.outcome);
    }

    if (options?.limit) {
      results = results.slice(0, options.limit);
    }

    return results;
  }

  getRecentDecisions(n = 10): DecisionRecord[] {
    return this.memory.decisions.slice(0, n);
  }

  /** Return the cumulative PnL / impact of all decisions */
  getCumulativeImpact(): number {
    return this.memory.stats.totalImpact;
  }

  // ── Observations ──

  recordObservation(obs: Omit<ObservationRecord, "id">): string {
    const id = `obs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    this.memory.observations.unshift({ id, ...obs });

    // Prune expired observations
    this.pruneExpiredObservations();

    return id;
  }

  getObservations(options?: {
    category?: string;
    since?: string;
    limit?: number;
  }): ObservationRecord[] {
    this.pruneExpiredObservations();
    let results = [...this.memory.observations];

    if (options?.category) {
      results = results.filter((o) => o.category === options.category);
    }
    if (options?.since) {
      results = results.filter((o) => o.timestamp >= options.since!);
    }

    if (options?.limit) {
      results = results.slice(0, options.limit);
    }

    return results;
  }

  getActiveObservations(): ObservationRecord[] {
    this.pruneExpiredObservations();
    return this.memory.observations;
  }

  // ── State ──

  setState(key: string, value: unknown): void {
    this.memory.state[key] = value;
  }

  getState<T = unknown>(key: string): T | undefined {
    return this.memory.state[key] as T | undefined;
  }

  deleteState(key: string): void {
    delete this.memory.state[key];
  }

  getAllState(): Record<string, unknown> {
    return { ...this.memory.state };
  }

  // ── Stats ──

  getStats(): AgentStats {
    return { ...this.memory.stats };
  }

  /** Win rate as a fraction [0-1]. Returns null if no completed decisions. */
  getWinRate(): number | null {
    const completed = this.memory.stats.successfulActions + this.memory.stats.failedActions;
    if (completed === 0) return null;
    return this.memory.stats.successfulActions / completed;
  }

  // ── Helpers ──

  private pruneExpiredObservations(): void {
    const now = Date.now();
    this.memory.observations = this.memory.observations.filter(
      (o) => o.ttlMs === 0 || now - new Date(o.timestamp).getTime() < o.ttlMs,
    );
  }

  /** Clear all decisions (for testing or fresh start) */
  clearDecisions(): void {
    this.memory.decisions = [];
  }

  /** Reset everything */
  reset(): void {
    this.memory.decisions = [];
    this.memory.observations = [];
    this.memory.state = {};
    this.memory.stats = {
      totalActions: 0,
      successfulActions: 0,
      failedActions: 0,
      vetoedActions: 0,
      totalImpact: 0,
    };
  }
}
