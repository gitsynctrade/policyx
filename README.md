# policyx

> **Policy-as-Code Agent Framework** — build AI agents that execute against natural-language policies with explainable decision logs.

[![License](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.6-blue)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20-green)](https://nodejs.org)

`policyx` gives you an agent that *obeys*. You write a policy in plain English — what the agent should do, what it must never do, the risk caps, the constraints. The agent proposes actions, explains every decision, and submits to your veto before executing. Every decision is logged in an append-only, replayable memory.

**No crypto. No blockchain. Just a TypeScript framework you can drop into any Node.js project.**

---

## Why policyx?

| Concern | Without policyx | With policyx |
|---------|----------------|--------------|
| **AI safety** | Prompt injection, no guardrails | Hard constraint engine blocks forbidden actions |
| **Explainability** | "Why did it do that?" | Every decision comes with a structured explanation |
| **Auditability** | Chat logs, hard to replay | Append-only decision log, replayable session |
| **Domain portability** | Rewrite prompts per tool | Swap `instruments` — same policy engine, different domain |
| **Human-in-the-loop** | All-or-nothing automation | Configurable veto window per action |
| **LLM flexibility** | Locked into one provider | 4 adapters: Claude, GPT-4o, OpenRouter (250+ models), Ollama (local) |
| **Observability** | printf debugging | Telemetry hooks: console, metrics collector, bring-your-own OTel |
| **Reporting** | Manual screenshots | Export to CSV, JSON, Markdown, or compact summary |

---

## Architecture

```
┌──────────────────────────────────────────────┐
│                  USER LAYER                   │
│   Policy Builder UI  │  CLI  │  SDK          │
└──────────────────┬───────────────────────────┘
                   │
┌──────────────────▼───────────────────────────┐
│                POLICY ENGINE                  │
│  ┌──────────┐  ┌──────────┐  ┌───────────┐  │
│  │ Mandate  │  │Constraint│  │  Memory   │  │
│  │ Parser   │  │ Engine   │  │  Store    │  │
│  └──────────┘  └──────────┘  └───────────┘  │
│  ┌──────────┐  ┌──────────┐  ┌───────────┐  │
│  │Templates │  │Telemetry │  │  Export   │  │
│  └──────────┘  └──────────┘  └───────────┘  │
└──────────────────┬───────────────────────────┘
                   │
┌──────────────────▼───────────────────────────┐
│              LLM ADAPTERS                     │
│  Claude  │  GPT-4o  │  OpenRouter  │  Ollama │
└──────────────────────────────────────────────┘
```

## Packages

| Package | Description |
|---------|-------------|
| `@policyx/core` | Types, PolicyBuilder, ConstraintEngine, MemoryStore, Templates, Telemetry, Export |
| `@policyx/cli` | Command-line: `init`, `run`, `validate`, `replay`, `explain`, `export`, `chat`, `templates` |
| `@policyx/adapters` | LLM backends: Claude, OpenAI (GPT-4o + streaming), OpenRouter (250+ models), Ollama (local) |

---

## Quick Start

### CLI (fastest path)

```bash
# List available templates
npx @policyx/cli templates

# Create a policy from a template
npx @policyx/cli init --template cloud-cost -o my-policy.yaml

# Validate it
npx @policyx/cli validate my-policy.yaml

# Run the agent in simulation mode
npx @policyx/cli run my-policy.yaml --max-steps 10

# Ask the agent what it would do in a scenario
npx @policyx/cli explain my-policy.yaml "idle staging EC2 instance for 96 hours"

# Chat with your agent
npx @policyx/cli chat my-policy.yaml --adapter claude

# Export decisions
npx @policyx/cli export decisions.json --format md -o report.md
```

### Node.js (programmatic)

```bash
npm install @policyx/core @policyx/adapters
```

```ts
import { PolicyBuilder, ConstraintEngine, MemoryStore, Telemetry, MetricsCollector, exportSummary } from "@policyx/core";
import { ClaudeAdapter } from "@policyx/adapters/anthropic";
// or: import { OpenAIAdapter } from "@policyx/adapters/openai";
// or: import { OpenRouterAdapter } from "@policyx/adapters/openrouter";
// or: import { OllamaAdapter } from "@policyx/adapters/ollama";

// Define a policy (or use a built-in template)
import { cloudCostSaver } from "@policyx/core";
const policy = cloudCostSaver.withOwner("my-team").build();

// Set up the engine
const engine = new ConstraintEngine(policy);
const memory = new MemoryStore("agent-1");
const metrics = new MetricsCollector();
const telemetry = new Telemetry([metrics]);

// Plug in an LLM — swap adapters freely
const llm = new ClaudeAdapter({ model: "claude-sonnet-4-20250514" });

// Agent tick loop
const decision = await llm.decide({
  policy,
  memory: memory.snapshot(),
  observation: "Instance i-003 in staging: 96h uptime, CPU avg 2%, idle=true",
  availableInstruments: ["i-001", "i-002", "i-003"],
});

// Enforce policy
const violations = engine.check(decision.intent);
if (violations.length > 0) {
  console.log("Blocked:", violations.map(v => v.errorMessage));
  for (const v of violations) telemetry.constraintViolation(decision.intent.id, v.id, v.errorMessage!);
} else {
  console.log("Approved:", decision.explanation.summary);
  memory.recordDecision({
    intentId: decision.intent.id,
    action: decision.intent.action,
    target: decision.intent.target,
    summary: decision.explanation.summary,
    outcome: "success",
    timestamp: new Date().toISOString(),
  });
}

// Export results
console.log(exportSummary(memory.snapshot()));
console.log("Metrics:", metrics.dump());
```

---

## LLM Adapters

policyx is model-agnostic. All adapters implement the same interface.

| Adapter | Models | Key Required | Streaming | Best For |
|---------|--------|:---:|:---:|---------|
| **Claude** (`@policyx/adapters/anthropic`) | claude-sonnet-4, claude-opus-4 | ✅ ANTHROPIC_API_KEY | ❌ (coming) | Best reasoning, policy comprehension |
| **OpenAI** (`@policyx/adapters/openai`) | gpt-4o, gpt-4-turbo | ✅ OPENAI_API_KEY | ✅ | Fastest streaming, JSON mode |
| **OpenRouter** (`@policyx/adapters/openrouter`) | 250+ models from all providers | ✅ OPENROUTER_API_KEY | ✅ | Model flexibility, cost comparison |
| **Ollama** (`@policyx/adapters/ollama`) | llama3.1, mistral, phi3, qwen | ❌ (local) | ✅ | Privacy, offline, zero cost |

### Streaming example

```ts
const llm = new OpenAIAdapter({ model: "gpt-4o" });
for await (const chunk of llm.decideStream({ policy, memory, observation, availableInstruments })) {
  process.stdout.write(chunk); // see the agent "think" in real-time
}
```

### OpenRouter — access 250+ models

```ts
import { OpenRouterAdapter } from "@policyx/adapters/openrouter";

// List available models and pricing
const models = await OpenRouterAdapter.listModels();

// Try different models with same code
const claude = new OpenRouterAdapter({ model: "anthropic/claude-sonnet-4" });
const gemini = new OpenRouterAdapter({ model: "google/gemini-2.5-flash" });
const llama = new OpenRouterAdapter({ model: "meta-llama/llama-4-maverick" });
const deepseek = new OpenRouterAdapter({ model: "deepseek/deepseek-chat" });
```

---

## Built-in Policy Templates

Start with one of 6 ready-to-use templates:

| Template | Domain | Key Constraints |
|----------|--------|----------------|
| `cloudCostSaver` | AWS/Cloud | No production, flag expensive instances, no DB auto-shutdown |
| `emailTriage` | Email | No auto-send, VIP escalation, no external first contact |
| `ciFirefighter` | CI/CD | No prod rollback during business hours, max test retries |
| `momentumTrader` | Trading | No BTC weekends, max drawdown 20%, leverage cap |
| `dbMaintainer` | Database | No DDL during peak, no drop without approval |
| `securityAuditor` | Security | No prod firewall changes, severity gate for critical issues |

```ts
import { cloudCostSaver } from "@policyx/core/templates";
const policy = cloudCostSaver.withOwner("team-1").withName("Our Cloud Saver").build();
```

Or via CLI:
```bash
policyx init --template email-triage
policyx run --template ci-firefighter --max-steps 10
```

---

## Observability

Plug into any telemetry backend through the `TelemetrySink` interface.

```ts
import { Telemetry, MetricsCollector, ConsoleTelemetry } from "@policyx/core";

// Simple console logging for development
const tel = new Telemetry([new ConsoleTelemetry()]);

// In-memory metrics for dashboards
const metrics = new MetricsCollector();
tel.addSink(metrics);

// After the agent runs...
console.log(metrics.dump());
// {
//   ticks: 10,
//   intentsProposed: 10,
//   intentsApproved: 8,
//   intentsVetoed: 2,
//   successRate: 0.75,
//   avgIntentDurationMs: 234.5,
//   approvalRate: 0.8
// }

// Build your own sink — implement the TelemetrySink interface
```

---

## Export Formats

```ts
import { exportToCsv, exportToJson, exportToMarkdown, exportSummary } from "@policyx/core";

// CSV — for spreadsheets
const csv = exportToCsv(memory.snapshot());
await fs.writeFile("decisions.csv", csv);

// JSON — for programmatic analysis
const json = exportToJson(memory.snapshot());

// Markdown — for reports, PRs, Notion
const md = exportToMarkdown(memory.snapshot(), policy);
await fs.writeFile("report.md", md);

// Compact summary — for terminal output
console.log(exportSummary(memory.snapshot()));
// ═══ Agent Session Summary ═══
// Instance:  agent-1
// Actions:   10 total | 8 ✅ | 2 ❌ | 0 🛑
// Win rate:  80.0%
// ...
```

CLI:
```bash
policyx export decisions.json --format csv -o decisions.csv
policyx export decisions.json --format md -o report.md
policyx export decisions.json --format summary
```

---

## Interactive Chat

Talk to your agent — ask why it made a decision, what risks it sees, or explain the policy.

```bash
policyx chat my-policy.yaml --log decisions.json --adapter claude
```

In-code:
```ts
const llm = new ClaudeAdapter();
const answer = await llm.chat("Why did you close the ETH position?", {
  policy: { name: policy.name, mandate: { text: policy.mandate.text } },
  memory: memory.snapshot(),
});
```

---

## Examples

### 1. Cloud Cost Optimizer
```
npx tsx examples/cloud-cost-optimizer/agent.ts
```
Scans EC2 instances, shuts down idle ones in staging/dev, never touches production, alerts on expensive instances.

### 2. Email Triage Agent
```
npx tsx examples/email-triage/agent.ts
```
Reads inbox, categorizes emails (urgent/important/low-priority), drafts replies for low-priority, escalates VIP instantly. Never sends without approval.

### 3. CI/CD Firefighter
```
npx tsx examples/ci-firefighter/agent.ts
```
Monitors pipelines, auto-rolls back failed deploys (>5% error rate), re-runs flaky tests, alerts on-call. Never rolls back production during business hours.

---

## Key Concepts

### Policy
A signed document with: **Mandate** (natural language), **Risk caps** (hard limits), **Constraints** (allow/deny rules), **Instruments** (resources), **Horizon**, **Mode** (interactive/autonomous/dry-run), and **Approval timeout**.

### Constraint Engine
Every intent passes through the constraint engine *before* execution. Hard violations (`severity: "error"`) block the action. Warnings are shown but don't block. Supports operators: `gt`, `lt`, `gte`, `lte`, `eq`, `neq`, `in`, `notIn`, `matches` (regex).

### Memory Store
Append-only, serializable log of every decision and observation. Supports TTL on observations, filtering by outcome/date/category, replay, and snapshot/load for persistence.

### Telemetry
Pluggable observability layer. Built-in: `ConsoleTelemetry` (dev logging), `MetricsCollector` (in-memory counters for dashboards), `NoopTelemetry` (disable). Build custom sinks implementing `TelemetrySink`.

### Export
Dump agent sessions to CSV, JSON, Markdown reports, or compact summaries. All formats work from both code and CLI.

---

## Development

```bash
pnpm install
pnpm build
pnpm test                         # 5 test suites, 40+ test cases
pnpm tsx examples/cloud-cost-optimizer/agent.ts
pnpm tsx examples/email-triage/agent.ts
pnpm tsx examples/ci-firefighter/agent.ts
pnpm lint
pnpm format
```

---

## License

Apache 2.0 — use it anywhere, modify it, build on it.

---

---

## GitSync ($GSYNC)

The Private AI Trading Infrastructure for Autonomous Perpetual Markets on Base.

| | |
|---|---|
| 🌐 Website | [gitsync.trade](https://gitsync.trade) |
| 📱 App | [app.gitsync.trade](https://app.gitsync.trade) |
| 📄 Whitepaper | [gitsync.trade/whitepaper](https://gitsync.trade/whitepaper) |
| 📚 Docs | [docs.gitsync.trade](https://docs.gitsync.trade) |
| 💻 GitHub | [github.com/gitsynctrade](https://github.com/gitsynctrade) |
| 🐦 Twitter | [x.com/gitsynctrade](https://x.com/gitsynctrade) |
| 📢 Telegram | [t.me/gitsync](https://t.me/gitsync) |

*policyx powers the private AI agent layer in the GitSync perpetual exchange, but the framework is fully general-purpose and has zero crypto dependencies.*
