import { describe, it, expect } from "vitest";
import { MetricsCollector, ConsoleTelemetry, NoopTelemetry, Telemetry } from "../src/telemetry";
import type { Intent, Explanation } from "../src/types";

function mockIntent(): Intent {
  return {
    id: "int_1", policyId: "pol_1", instanceId: "agent_1",
    action: "open", target: "ETH", direction: "long", size: 1000,
    params: {}, timestamp: new Date().toISOString(),
  };
}

function mockExplanation(): Explanation {
  return {
    intentId: "int_1",
    summary: "Going long ETH",
    reasoning: "Momentum signal",
    signals: [],
    riskAssessment: { maxLoss: 100, probabilityOfLoss: 0.3, portfolioImpact: "low" },
    confidence: 0.8,
  };
}

describe("Telemetry", () => {
  it("aggregates across multiple sinks", () => {
    const m1 = new MetricsCollector();
    const m2 = new MetricsCollector();
    const tel = new Telemetry([m1, m2]);

    tel.intentProposed(mockIntent(), mockExplanation());
    tel.intentResolved("int_1", true);

    expect(m1.intentsProposed).toBe(1);
    expect(m2.intentsProposed).toBe(1);
    expect(m1.intentsApproved).toBe(1);
  });

  it("adds and removes sinks", () => {
    const m = new MetricsCollector();
    const tel = new Telemetry([m]);

    tel.intentProposed(mockIntent(), mockExplanation());
    expect(m.intentsProposed).toBe(1);

    tel.removeSink("metrics");
    tel.intentProposed(mockIntent(), mockExplanation());
    expect(m.intentsProposed).toBe(1); // unchanged
  });
});

describe("MetricsCollector", () => {
  it("tracks all counters", () => {
    const m = new MetricsCollector();
    m.onTick();
    m.onTick();
    m.onIntentProposed();
    m.onIntentProposed();
    m.onIntentResolved("x", true);
    m.onIntentResolved("y", false);
    m.onIntentResolved("z", true);
    m.onIntentExecuted("a", true, 100);
    m.onIntentExecuted("b", false, 200);
    m.onConstraintViolation();
    m.onRiskAlert();

    const d = m.dump();
    expect(d.ticks).toBe(2);
    expect(d.intentsProposed).toBe(2);
    expect(d.intentsApproved).toBe(2);
    expect(d.intentsVetoed).toBe(1);
    expect(d.intentsSucceeded).toBe(1);
    expect(d.intentsFailed).toBe(1);
    expect(d.constraintViolations).toBe(1);
    expect(d.riskAlerts).toBe(1);
    expect(d.avgIntentDurationMs).toBe(150);
    expect(d.approvalRate).toBe(1); // both intents were resolved (2 approved / 2 proposed)
    expect(d.successRate).toBe(0.5); // 1 succeeded / 2 total
  });

  it("resets to zero", () => {
    const m = new MetricsCollector();
    m.onTick();
    expect(m.ticks).toBe(1);
    m.reset();
    expect(m.ticks).toBe(0);
    expect(m.dump().ticks).toBe(0);
  });
});

describe("ConsoleTelemetry", () => {
  it("does not throw on any method", () => {
    const c = new ConsoleTelemetry();
    // Should not throw
    c.onTick("a", 1);
    c.onIntentProposed(mockIntent(), mockExplanation());
    c.onIntentResolved("x", true);
    c.onIntentExecuted("x", true, 50);
    c.onConstraintViolation("x", "c1", "msg");
    c.onRiskAlert("field", 10, 5);
    c.onLifecycle("started", "a");
  });
});

describe("NoopTelemetry", () => {
  it("does nothing", () => {
    const n = new NoopTelemetry();
    n.onTick?.("a", 1);
    // no assertions needed — just shouldn't throw
  });
});
