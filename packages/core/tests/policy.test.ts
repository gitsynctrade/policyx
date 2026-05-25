import { describe, it, expect } from "vitest";
import { PolicyBuilder, parseMandate, validateIntent, policyFingerprint } from "../src/policy";
import type { Intent } from "../src/types";

describe("PolicyBuilder", () => {
  it("builds a valid policy with minimal fields", () => {
    const policy = new PolicyBuilder()
      .withOwner("user-1")
      .withName("Test Policy")
      .withMandate("Shut down idle instances in staging")
      .build();

    expect(policy.ownerId).toBe("user-1");
    expect(policy.name).toBe("Test Policy");
    expect(policy.mandate.text).toBe("Shut down idle instances in staging");
    expect(policy.risk.maxDrawdownPct).toBe(20); // default
    expect(policy.horizon).toBe("swing"); // default
    expect(policy.mode).toBe("interactive"); // default
    expect(policy.version).toBe(1);
  });

  it("throws if required fields are missing", () => {
    expect(() => new PolicyBuilder().build()).toThrow();
    expect(() => new PolicyBuilder().withOwner("x").build()).toThrow();
    expect(() => new PolicyBuilder().withOwner("x").withName("n").build()).toThrow();
  });

  it("accepts custom risk caps", () => {
    const policy = new PolicyBuilder()
      .withOwner("user-1")
      .withName("Risky")
      .withMandate("YOLO")
      .withRiskCaps({ maxDrawdownPct: 50, maxLeverage: 10, maxConcurrency: 100, maxActionSize: 10_000 })
      .build();

    expect(policy.risk.maxDrawdownPct).toBe(50);
    expect(policy.risk.maxLeverage).toBe(10);
    expect(policy.risk.maxConcurrency).toBe(100);
    expect(policy.risk.maxActionSize).toBe(10_000);
    expect(policy.risk.dailyLossLimit).toBe(Infinity); // not overridden
  });

  it("applies instruments and constraints", () => {
    const policy = new PolicyBuilder()
      .withOwner("u")
      .withName("n")
      .withMandate("m")
      .withInstruments({ whitelist: ["ETH"], blacklist: ["BTC"] })
      .withConstraint({ id: "c1", name: "Max", description: "d", field: "x", operator: "lt", value: 100, severity: "error" })
      .build();

    expect(policy.instruments.whitelist).toEqual(["ETH"]);
    expect(policy.instruments.blacklist).toEqual(["BTC"]);
    expect(policy.constraints).toHaveLength(1);
  });
});

describe("parseMandate", () => {
  it("detects trade action", () => {
    const result = parseMandate("Trade ETH with momentum bias");
    expect(result.parsed?.primaryAction).toBe("trade");
    expect(result.parsed?.qualifiers).toContain("momentum_bias");
  });

  it("detects terminate action", () => {
    const result = parseMandate("Shut down idle EC2 instances in staging");
    expect(result.parsed?.primaryAction).toBe("terminate");
    expect(result.parsed?.targets).toContain("compute_instance");
    expect(result.parsed?.targets).toContain("environment");
  });

  it("extracts prohibitions", () => {
    const result = parseMandate(
      "Shut down idle instances but never touch production, do not delete databases"
    );
    expect(result.parsed?.prohibitions.length).toBeGreaterThan(0);
    expect(result.parsed?.prohibitions.some(p => p.includes("production"))).toBe(true);
  });

  it("returns lower confidence when no targets found", () => {
    const result = parseMandate("do something vague");
    expect(result.parsed?.targets).toHaveLength(0);
    expect(result.parsed!.confidence).toBeLessThan(0.5);
  });
});

describe("validateIntent", () => {
  const basePolicy = new PolicyBuilder()
    .withOwner("u")
    .withName("n")
    .withMandate("Trade ETH")
    .withInstruments({ blacklist: ["BTC"] })
    .withRiskCaps({ maxActionSize: 5000, maxLeverage: 5 })
    .build();

  function makeIntent(overrides: Partial<Intent> = {}): Intent {
    return {
      id: "int_1",
      policyId: basePolicy.id,
      instanceId: "agent_1",
      action: "open",
      target: "ETH",
      direction: "long",
      size: 1000,
      multiplier: 3,
      params: {},
      timestamp: new Date().toISOString(),
      ...overrides,
    };
  }

  it("passes a valid intent", () => {
    const violations = validateIntent(basePolicy, makeIntent());
    expect(violations).toHaveLength(0);
  });

  it("rejects a blacklisted target", () => {
    const violations = validateIntent(basePolicy, makeIntent({ target: "BTC" }));
    expect(violations.length).toBeGreaterThan(0);
    expect(violations[0]!.id).toBe("blacklist_violation");
  });

  it("rejects oversized action", () => {
    const violations = validateIntent(basePolicy, makeIntent({ size: 10000 }));
    expect(violations.some((v) => v.id === "max_action_size")).toBe(true);
  });

  it("rejects overleveraged action", () => {
    const violations = validateIntent(basePolicy, makeIntent({ multiplier: 10 }));
    expect(violations.some((v) => v.id === "max_leverage")).toBe(true);
  });

  it("enforces custom constraints", () => {
    const policy = new PolicyBuilder()
      .withOwner("u")
      .withName("n")
      .withMandate("m")
      .withConstraint({
        id: "max_qty",
        name: "Max Quantity",
        description: "Qty must be under 50",
        field: "qty",
        operator: "lt",
        value: 50,
        severity: "error",
      })
      .build();

    const violations = validateIntent(policy, makeIntent({ params: { qty: 100 } }));
    expect(violations).toHaveLength(1);
    expect(violations[0]!.id).toBe("max_qty");
  });
});

describe("policyFingerprint", () => {
  it("produces different fingerprints for different policies", () => {
    const p1 = new PolicyBuilder().withOwner("u").withName("n").withMandate("Trade ETH").build();
    const p2 = new PolicyBuilder().withOwner("u").withName("n").withMandate("Trade BTC").build();
    expect(policyFingerprint(p1)).not.toBe(policyFingerprint(p2));
  });

  it("produces the same fingerprint for identical policies", () => {
    const p1 = new PolicyBuilder().withOwner("u").withName("n").withMandate("Trade ETH").build();
    const p2 = new PolicyBuilder().withOwner("u").withName("n").withMandate("Trade ETH").build();
    expect(policyFingerprint(p1)).toBe(policyFingerprint(p2));
  });
});
