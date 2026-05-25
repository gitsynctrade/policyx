import { describe, it, expect } from "vitest";
import { exportToCsv, exportToJson, exportToMarkdown, exportSummary } from "../src/export";
import { MemoryStore } from "../src/memory";
import { PolicyBuilder } from "../src/policy";

describe("exportToCsv", () => {
  it("exports decisions as CSV", () => {
    const mem = new MemoryStore("agent-1");
    mem.recordDecision({
      intentId: "int_1", action: "open", target: "ETH",
      summary: "Long ETH", outcome: "success", impact: 500,
      timestamp: "2026-05-25T10:00:00Z",
    });

    const csv = exportToCsv(mem.snapshot());
    expect(csv).toContain("timestamp,action,target");
    expect(csv).toContain("Long ETH");
  });

  it("escapes double quotes in summary", () => {
    const mem = new MemoryStore("agent-1");
    mem.recordDecision({
      intentId: "int_1", action: "open", target: "ETH",
      summary: 'He said "buy now"', outcome: "success",
      timestamp: "2026-05-25T10:00:00Z",
    });

    const csv = exportToCsv(mem.snapshot());
    expect(csv).toContain('"He said ""buy now"""');
  });
});

describe("exportToJson", () => {
  it("exports as valid JSON", () => {
    const mem = new MemoryStore("agent-1");
    mem.recordDecision({
      intentId: "int_1", action: "open", target: "ETH",
      summary: "test", outcome: "success",
      timestamp: "2026-05-25T10:00:00Z",
    });

    const json = exportToJson(mem.snapshot());
    const parsed = JSON.parse(json);
    expect(parsed.instanceId).toBe("agent-1");
    expect(parsed.decisions).toHaveLength(1);
  });
});

describe("exportToMarkdown", () => {
  it("generates a markdown report", () => {
    const mem = new MemoryStore("agent-1");
    mem.recordDecision({
      intentId: "int_1", action: "open", target: "ETH",
      summary: "Long ETH position", outcome: "success", impact: 500,
      timestamp: "2026-05-25T10:00:00Z",
    });

    const policy = new PolicyBuilder()
      .withOwner("u").withName("Test").withMandate("Trade ETH").build();

    const md = exportToMarkdown(mem.snapshot(), policy);
    expect(md).toContain("# Agent Session Report");
    expect(md).toContain("Long ETH");
    expect(md).toContain("Test"); // policy name
  });
});

describe("exportSummary", () => {
  it("produces compact summary", () => {
    const mem = new MemoryStore("agent-1");
    mem.recordDecision({
      intentId: "int_1", action: "open", target: "ETH",
      summary: "Long ETH", outcome: "success", impact: 500,
      timestamp: "2026-05-25T10:00:00Z",
    });

    const s = exportSummary(mem.snapshot());
    expect(s).toContain("agent-1");
    expect(s).toContain("Long ETH");
    expect(s).toContain("100.0%");
  });
});
