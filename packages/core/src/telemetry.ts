/**
 * Observability hooks — pluggable middleware for tracing, metrics, and logging.
 *
 * policyx agents can emit telemetry through these hooks without locking into
 * any specific observability backend. Bring your own OpenTelemetry, Prometheus, or log aggregator.
 *
 * @example
 * ```ts
 * import { Telemetry, ConsoleTelemetry, OpenTelemetryAdapter } from "@policyx/core/telemetry";
 *
 * // Simple: log to console
 * const tel = new ConsoleTelemetry();
 *
 * // Advanced: plug into OpenTelemetry
 * const otel = new OpenTelemetryAdapter(tracer, meter);
 * Telmetry.setGlobal(otel);
 * ```
 */

import type { PolicyxEvent, Intent, Explanation } from "../types";

// ── Telemetry Interface ──

export interface TelemetrySink {
  /** Friendly name for this sink */
  readonly name: string;

  /** Called every tick, before the agent decides */
  onTick?(instanceId: string, tickNumber: number): void;

  /** Called when an intent is proposed */
  onIntentProposed?(intent: Intent, explanation: Explanation): void;

  /** Called when an intent is approved or vetoed */
  onIntentResolved?(intentId: string, approved: boolean, reason?: string): void;

  /** Called when an intent is executed */
  onIntentExecuted?(intentId: string, success: boolean, durationMs: number, error?: string): void;

  /** Called when a constraint blocks an intent */
  onConstraintViolation?(intentId: string, constraintId: string, message: string): void;

  /** Called when risk caps are hit */
  onRiskAlert?(field: string, current: number, limit: number): void;

  /** Called at agent lifecycle changes */
  onLifecycle?(event: "started" | "stopped" | "paused" | "resumed", instanceId: string): void;

  /** Called to flush any buffered telemetry */
  flush?(): Promise<void>;
}

// ── Aggregator ──

export class Telemetry {
  private sinks: TelemetrySink[] = [];
  private static globalInstance: Telemetry;

  static getGlobal(): Telemetry {
    if (!this.globalInstance) this.globalInstance = new Telemetry();
    return this.globalInstance;
  }

  static setGlobal(instance: Telemetry): void {
    this.globalInstance = instance;
  }

  constructor(sinks: TelemetrySink[] = []) {
    this.sinks = sinks;
  }

  addSink(sink: TelemetrySink): this {
    this.sinks.push(sink);
    return this;
  }

  removeSink(name: string): this {
    this.sinks = this.sinks.filter((s) => s.name !== name);
    return this;
  }

  tick(instanceId: string, tickNumber: number): void {
    for (const s of this.sinks) s.onTick?.(instanceId, tickNumber);
  }

  intentProposed(intent: Intent, explanation: Explanation): void {
    for (const s of this.sinks) s.onIntentProposed?.(intent, explanation);
  }

  intentResolved(intentId: string, approved: boolean, reason?: string): void {
    for (const s of this.sinks) s.onIntentResolved?.(intentId, approved, reason);
  }

  intentExecuted(intentId: string, success: boolean, durationMs: number, error?: string): void {
    for (const s of this.sinks) s.onIntentExecuted?.(intentId, success, durationMs, error);
  }

  constraintViolation(intentId: string, constraintId: string, message: string): void {
    for (const s of this.sinks) s.onConstraintViolation?.(intentId, constraintId, message);
  }

  riskAlert(field: string, current: number, limit: number): void {
    for (const s of this.sinks) s.onRiskAlert?.(field, current, limit);
  }

  lifecycle(event: "started" | "stopped" | "paused" | "resumed", instanceId: string): void {
    for (const s of this.sinks) s.onLifecycle?.(event, instanceId);
  }

  async flush(): Promise<void> {
    await Promise.all(this.sinks.map((s) => s.flush?.()));
  }
}

// ── Built-in Sinks ──

/** Simple console logger — good for development */
export class ConsoleTelemetry implements TelemetrySink {
  readonly name = "console";

  onTick(instanceId: string, tick: number): void {
    if (tick % 10 === 0) console.log(`[policyx:${instanceId}] tick ${tick}`);
  }

  onIntentProposed(intent: Intent, explanation: Explanation): void {
    console.log(`[policyx] 💡 ${intent.action.toUpperCase()} ${intent.target} — ${explanation.summary}`);
  }

  onIntentResolved(intentId: string, approved: boolean, reason?: string): void {
    console.log(`[policyx] ${approved ? "✅ approved" : "❌ vetoed"} ${intentId}${reason ? ` (${reason})` : ""}`);
  }

  onIntentExecuted(intentId: string, success: boolean, durationMs: number, error?: string): void {
    const icon = success ? "🚀" : "💥";
    console.log(`[policyx] ${icon} executed ${intentId} in ${durationMs}ms${error ? `: ${error}` : ""}`);
  }

  onConstraintViolation(intentId: string, constraintId: string, message: string): void {
    console.warn(`[policyx] 🛑 ${constraintId}: ${message} (intent: ${intentId})`);
  }

  onRiskAlert(field: string, current: number, limit: number): void {
    console.warn(`[policyx] ⚠️ ${field}=${current} exceeds limit=${limit}`);
  }

  onLifecycle(event: string, instanceId: string): void {
    console.log(`[policyx] 🔄 ${event} ${instanceId}`);
  }
}

/** In-memory metric collector — useful for tests and dashboards */
export class MetricsCollector implements TelemetrySink {
  readonly name = "metrics";
  ticks = 0;
  intentsProposed = 0;
  intentsApproved = 0;
  intentsVetoed = 0;
  intentsSucceeded = 0;
  intentsFailed = 0;
  constraintViolations = 0;
  riskAlerts = 0;
  totalIntentDurationMs = 0;
  events: Array<{ ts: string; type: string; data: unknown }> = [];

  onTick(): void { this.ticks++; }
  onIntentProposed(): void { this.intentsProposed++; }
  onIntentResolved(_id: string, approved: boolean): void {
    if (approved) this.intentsApproved++;
    else this.intentsVetoed++;
  }
  onIntentExecuted(_id: string, success: boolean, durationMs: number): void {
    this.totalIntentDurationMs += durationMs;
    if (success) this.intentsSucceeded++;
    else this.intentsFailed++;
  }
  onConstraintViolation(): void { this.constraintViolations++; }
  onRiskAlert(): void { this.riskAlerts++; }

  /** Dump metrics as a plain object */
  dump() {
    return {
      ticks: this.ticks,
      intentsProposed: this.intentsProposed,
      intentsApproved: this.intentsApproved,
      intentsVetoed: this.intentsVetoed,
      intentsSucceeded: this.intentsSucceeded,
      intentsFailed: this.intentsFailed,
      constraintViolations: this.constraintViolations,
      riskAlerts: this.riskAlerts,
      avgIntentDurationMs:
        (this.intentsSucceeded + this.intentsFailed) > 0
          ? this.totalIntentDurationMs / (this.intentsSucceeded + this.intentsFailed)
          : 0,
      approvalRate:
        this.intentsProposed > 0
          ? this.intentsApproved / this.intentsProposed
          : 0,
      successRate:
        (this.intentsSucceeded + this.intentsFailed) > 0
          ? this.intentsSucceeded / (this.intentsSucceeded + this.intentsFailed)
          : 0,
    };
  }

  reset(): void {
    this.ticks = 0; this.intentsProposed = 0; this.intentsApproved = 0;
    this.intentsVetoed = 0; this.intentsSucceeded = 0; this.intentsFailed = 0;
    this.constraintViolations = 0; this.riskAlerts = 0;
    this.totalIntentDurationMs = 0; this.events = [];
  }
}

/** No-op sink — disable telemetry entirely */
export class NoopTelemetry implements TelemetrySink {
  readonly name = "noop";
}
