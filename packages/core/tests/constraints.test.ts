import { describe, it, expect } from "vitest";
import { ConstraintEngine } from "../src/constraints";
import { PolicyBuilder } from "../src/policy";
import { MemoryStore } from "../src/memory";
import type { Intent } from "../src/types";

const basePolicy = new PolicyBuilder()
  .withOwner("u")
  .withName("n")
  .withMandate("Trade ETH, max 5x")
  .withInstruments({ blacklist: ["BTC", "XMR"] })
  .withRiskCaps({ maxDrawdownPct: 15, dailyLossLimit: 1000, maxConcurrency: 3, maxActionSize: 10000, maxLeverage: 5 })
  .withConstraint({ id: "c1", name: "Max", description: "x < 100", field: "x", operator: "lt", value: 100, severity: "error" })
  .withConstraint({ id: "c2", name: "Region", description: "region in us", field: "region", operator: "in", value: ["us-east-1", "us-west-2"], severity: "error" })
  .build();

function intent(overrides: Partial<Intent> = {}): Intent {
  return {
    id: "int_test",
    policyId: basePolicy.id,
    instanceId: "agent_1",
    action: "open",
    target: "ETH",
    direction: "long",
    size: 1000,
    multiplier: 2,
    params: { x: 50, region: "us-east-1" },
    timestamp: new Date().toISOString(),
    ...overrides,
  };
}

describe("ConstraintEngine", () => {
  it("passes a fully valid intent", () => {
    const engine = new ConstraintEngine(basePolicy);
    expect(engine.check(intent())).toHaveLength(0);
  });

  it("rejects blacklisted targets", () => {
    const engine = new ConstraintEngine(basePolicy);
    const violations = engine.check(intent({ target: "BTC-PERP" }));
    expect(violations.length).toBeGreaterThan(0);
  });

  it("rejects oversized actions", () => {
    const engine = new ConstraintEngine(basePolicy);
    const violations = engine.check(intent({ size: 20000 }));
    expect(violations.some((v) => v.id === "max_action_size")).toBe(true);
  });

  it("rejects overleveraged intents", () => {
    const engine = new ConstraintEngine(basePolicy);
    const violations = engine.check(intent({ multiplier: 10 }));
    expect(violations.some((v) => v.id === "max_leverage")).toBe(true);
  });

  it("enforces custom numeric constraint", () => {
    const engine = new ConstraintEngine(basePolicy);
    const violations = engine.check(intent({ params: { x: 150 } }));
    expect(violations.some((v) => v.id === "c1")).toBe(true);
  });

  it("enforces 'in' constraint", () => {
    const engine = new ConstraintEngine(basePolicy);
    const violations = engine.check(intent({ params: { region: "eu-west-1" } }));
    expect(violations.some((v) => v.id === "c2")).toBe(true);
  });

  it("checkRisk flags drawdown exceeded", () => {
    const engine = new ConstraintEngine(basePolicy);
    const mem = new MemoryStore("agent_1");
    mem.recordDecision({
      intentId: "int_1", action: "open", target: "ETH",
      summary: "big loss", outcome: "failure", impact: -20,
      timestamp: new Date().toISOString(),
    });

    const alerts = engine.checkRisk(mem.snapshot());
    expect(alerts.some((a) => a.id === "max_drawdown")).toBe(true);
  });

  it("checkRisk flags daily loss limit", () => {
    const strictPolicy = new PolicyBuilder()
      .withOwner("u").withName("n").withMandate("m")
      .withRiskCaps({ dailyLossLimit: 100 })
      .build();

    const engine = new ConstraintEngine(strictPolicy);
    const mem = new MemoryStore("agent_1");
    mem.recordDecision({
      intentId: "int_1", action: "open", target: "ETH",
      summary: "lost money", outcome: "failure", impact: -500,
      timestamp: new Date().toISOString(),
    });

    const alerts = engine.checkRisk(mem.snapshot());
    expect(alerts.some((a) => a.id === "daily_loss_limit")).toBe(true);
  });

  it("checkRisk flags concurrency limit", () => {
    const engine = new ConstraintEngine(basePolicy);
    const mem = new MemoryStore("agent_1");
    for (let i = 0; i < 3; i++) {
      mem.recordDecision({
        intentId: `int_${i}`, action: "open", target: "ETH",
        summary: "active", outcome: "pending",
        timestamp: new Date().toISOString(),
      });
    }

    const alerts = engine.checkRisk(mem.snapshot());
    expect(alerts.some((a) => a.id === "max_concurrency")).toBe(true);
  });
});
