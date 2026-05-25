import chalk from "chalk";
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import {
  PolicyBuilder,
  ConstraintEngine,
  MemoryStore,
  parseMandate,
  generateId,
  Telemetry,
  ConsoleTelemetry,
  allTemplates,
} from "@policyx/core";
import type { Policy, Intent, Explanation } from "@policyx/core";

interface RunOptions {
  maxSteps: number;
  intervalMs: number;
  template?: string;
}

export async function runCommand(filePath: string, opts: RunOptions): Promise<void> {
  let policy: Policy;
  let policyName: string;

  // Build from template or file
  if (opts.template) {
    const templateKey = opts.template as keyof typeof allTemplates;
    const builder = allTemplates[templateKey];
    if (!builder) {
      console.error(chalk.red(`Unknown template: ${opts.template}`));
      console.log(chalk.dim("Available: " + Object.keys(allTemplates).join(", ")));
      process.exit(1);
    }
    policy = builder.withOwner("cli-user").build();
    policyName = `${opts.template} (template)`;
  } else {
    const raw = readFileSync(filePath, "utf-8");
    const yaml = parse(raw) as Record<string, unknown>;
    const builder = new PolicyBuilder()
      .withOwner(yaml.owner_id as string)
      .withName(yaml.name as string)
      .withMandate(yaml.mandate as string)
      .withRiskCaps(yaml.risk as Record<string, number>)
      .withInstruments((yaml.instruments as { whitelist: string[]; blacklist: string[] }) ?? {})
      .withHorizon((yaml.horizon as Policy["horizon"]) ?? "swing")
      .withMode((yaml.mode as Policy["mode"]) ?? "interactive")
      .withApprovalTimeoutMs((yaml.approval_timeout_ms as number) ?? 15000);
    const constraints = yaml.constraints as Policy["constraints"];
    if (constraints) builder.withConstraints(constraints);
    policy = builder.build();
    policyName = policy.name;
  }

  const engine = new ConstraintEngine(policy);
  const memory = new MemoryStore("cli-agent");
  const metrics = new ConsoleTelemetry();
  const telemetry = new Telemetry([metrics]);

  console.log("");
  console.log(chalk.bold(`🚀 Running: ${chalk.cyan(policyName)}`));
  console.log(chalk.dim(`   Mandate: ${policy.mandate.text.slice(0, 80)}...`));
  console.log(chalk.dim(`   Mode: ${policy.mode} | Horizon: ${policy.horizon} | Steps: ${opts.maxSteps}`));
  console.log("─".repeat(60));

  telemetry.lifecycle("started", "cli-agent");

  for (let step = 1; step <= opts.maxSteps; step++) {
    await sleep(opts.intervalMs);
    telemetry.tick("cli-agent", step);

    const intent = simulateIntent(policy, step);
    const explanation = simulateExplanation(intent);
    const violations = engine.check(intent);

    console.log("");
    console.log(chalk.bold(`Step ${step}/${opts.maxSteps}`));

    telemetry.intentProposed(intent, explanation);

    if (violations.length > 0) {
      console.log(chalk.red(`  ✗ BLOCKED (${violations.length} violation(s)):`));
      for (const v of violations) {
        console.log(chalk.red(`    • [${v.severity.toUpperCase()}] ${v.errorMessage ?? v.description}`));
        telemetry.constraintViolation(intent.id, v.id, v.errorMessage ?? v.description);
      }
      memory.recordDecision({
        intentId: intent.id, action: intent.action, target: intent.target,
        summary: `Blocked: ${violations.map(v => v.id).join(", ")}`,
        outcome: "failure", timestamp: new Date().toISOString(),
      });
    } else {
      const impact = Math.random() * 200 - 50;
      console.log(chalk.green(`  ✓ ${explanation.summary}`));
      memory.recordDecision({
        intentId: intent.id, action: intent.action, target: intent.target,
        direction: intent.direction, size: intent.size,
        summary: explanation.summary, outcome: "success",
        impact, timestamp: new Date().toISOString(),
      });
    }

    // Risk check
    const riskAlerts = engine.checkRisk(memory.snapshot());
    for (const a of riskAlerts) {
      console.log(chalk.yellow(`  ⚠ ${a.id}: ${a.description}`));
      telemetry.riskAlert(a.field, 0, a.value as number);
    }
  }

  const stats = memory.getStats();
  const wr = memory.getWinRate();
  console.log("");
  console.log("═".repeat(60));
  console.log(chalk.bold("Session Summary:"));
  console.log(`  Actions: ${stats.totalActions} | ✅ ${stats.successfulActions} | ❌ ${stats.failedActions} | 🛑 ${stats.vetoedActions}`);
  console.log(`  Win rate: ${wr != null ? chalk.cyan(`${(wr * 100).toFixed(1)}%`) : chalk.dim("N/A")}`);
  console.log(`  Impact:  ${stats.totalImpact >= 0 ? chalk.green(`+${stats.totalImpact.toFixed(2)}`) : chalk.red(stats.totalImpact.toFixed(2))}`);
  console.log("");

  telemetry.lifecycle("stopped", "cli-agent");
  await telemetry.flush();
}

function simulateIntent(policy: Policy, step: number): Intent {
  const targets = policy.instruments.whitelist.length > 0
    ? policy.instruments.whitelist
    : ["ETH", "SOL", "BTC", "staging-ec2", "dev-cluster"];
  const actions = ["open", "close", "modify", "skip"];
  const directions = ["long", "short", undefined];

  return {
    id: generateId("int"),
    policyId: policy.id,
    instanceId: "cli-agent",
    action: actions[step % actions.length]!,
    target: targets[step % targets.length]!,
    direction: step < 2 ? directions[step % directions.length] : undefined,
    size: Math.round(Math.random() * 5000 + 500),
    multiplier: Math.round(Math.random() * policy.risk.maxLeverage + 1),
    params: {},
    timestamp: new Date().toISOString(),
  };
}

function simulateExplanation(intent: Intent): Explanation {
  const summaries = [
    `Market signal confirmed for ${intent.target}`,
    `Anomaly detected: ${intent.target} threshold crossed`,
    `Policy condition met for ${intent.target} ${intent.action}`,
    `${intent.target} meets criteria for ${intent.action} action`,
    `Idle resource ${intent.target} flagged for ${intent.action}`,
  ];
  return {
    intentId: intent.id,
    summary: summaries[Math.floor(Math.random() * summaries.length)]!,
    reasoning: `Agent evaluated ${intent.target} against policy mandate and determined action.`,
    signals: [{ name: "momentum", value: "0.72", influence: "Signal confirmed" }],
    riskAssessment: { maxLoss: 100, probabilityOfLoss: 0.3, portfolioImpact: "Within risk caps" },
    confidence: 0.75,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
