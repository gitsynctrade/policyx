import { describe, it, expect } from "vitest";
import { MemoryStore } from "../src/memory";

describe("MemoryStore", () => {
  it("starts with empty state", () => {
    const store = new MemoryStore("agent-1");
    expect(store.getDecisions()).toHaveLength(0);
    expect(store.getActiveObservations()).toHaveLength(0);
    expect(store.getStats().totalActions).toBe(0);
  });

  it("records decisions and updates stats", () => {
    const store = new MemoryStore("agent-1");
    store.recordDecision({
      intentId: "int_1",
      action: "open",
      target: "ETH",
      summary: "long ETH",
      outcome: "success",
      impact: 500,
      timestamp: new Date().toISOString(),
    });

    expect(store.getDecisions()).toHaveLength(1);
    expect(store.getStats().totalActions).toBe(1);
    expect(store.getStats().successfulActions).toBe(1);
    expect(store.getCumulativeImpact()).toBe(500);
  });

  it("filters decisions by outcome", () => {
    const store = new MemoryStore("agent-1");
    store.recordDecision({ intentId: "i1", action: "a", target: "t", summary: "s1", outcome: "success", timestamp: now() });
    store.recordDecision({ intentId: "i2", action: "a", target: "t", summary: "s2", outcome: "failure", timestamp: now() });

    expect(store.getDecisions({ outcome: "success" })).toHaveLength(1);
    expect(store.getDecisions({ outcome: "failure" })).toHaveLength(1);
  });

  it("marks vetoed decisions", () => {
    const store = new MemoryStore("agent-1");
    store.recordDecision({ intentId: "i1", action: "a", target: "t", summary: "s", timestamp: now() });
    store.markVetoed("i1");

    expect(store.getStats().vetoedActions).toBe(1);
    expect(store.getDecisions()[0]?.outcome).toBe("failure");
  });

  it("records and prunes observations by TTL", async () => {
    const store = new MemoryStore("agent-1");
    store.recordObservation({
      category: "market",
      note: "Funding rate high",
      data: { rate: 0.05 },
      timestamp: new Date(Date.now() - 10000).toISOString(),
      ttlMs: 5, // expired already
    });
    store.recordObservation({
      category: "market",
      note: "Current price",
      data: { price: 3000 },
      timestamp: new Date().toISOString(),
      ttlMs: 60_000, // still alive
    });

    // getObservations triggers prune
    const active = store.getActiveObservations();
    expect(active).toHaveLength(1);
    expect(active[0]!.note).toBe("Current price");
  });

  it("arbitrary state get/set", () => {
    const store = new MemoryStore("agent-1");
    store.setState("counter", 42);
    expect(store.getState<number>("counter")).toBe(42);

    store.deleteState("counter");
    expect(store.getState("counter")).toBeUndefined();
  });

  it("serializes and deserializes", () => {
    const store = new MemoryStore("agent-1");
    store.recordDecision({ intentId: "i1", action: "a", target: "t", summary: "s", timestamp: now() });
    store.setState("key", "value");

    const snap = store.snapshot();
    const store2 = new MemoryStore("agent-1");
    store2.load(snap);

    expect(store2.getDecisions()).toHaveLength(1);
    expect(store2.getState("key")).toBe("value");
  });

  it("calculates win rate", () => {
    const store = new MemoryStore("agent-1");
    expect(store.getWinRate()).toBeNull();

    store.recordDecision({ intentId: "i1", action: "a", target: "t", summary: "s", outcome: "success", timestamp: now() });
    store.recordDecision({ intentId: "i2", action: "a", target: "t", summary: "s", outcome: "failure", timestamp: now() });
    store.recordDecision({ intentId: "i3", action: "a", target: "t", summary: "s", outcome: "success", timestamp: now() });

    expect(store.getWinRate()).toBeCloseTo(2 / 3);
  });

  it("trims decisions when over max", () => {
    const store = new MemoryStore("agent-1", 3);
    for (let i = 0; i < 5; i++) {
      store.recordDecision({ intentId: `i${i}`, action: "a", target: "t", summary: "s", timestamp: now() });
    }
    expect(store.getDecisions()).toHaveLength(3);
  });
});

function now(): string {
  return new Date().toISOString();
}
