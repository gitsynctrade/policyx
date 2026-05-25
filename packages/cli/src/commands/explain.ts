import chalk from "chalk";
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { PolicyBuilder, ConstraintEngine, parseMandate, generateId } from "@policyx/core";
import type { Intent } from "@policyx/core";

export async function explainCommand(filePath: string, scenario: string): Promise<void> {
  const raw = readFileSync(filePath, "utf-8");
  const yaml = parse(raw) as Record<string, unknown>;

  const policy = new PolicyBuilder()
    .withOwner((yaml.owner_id as string) ?? "cli")
    .withName((yaml.name as string) ?? "policy")
    .withMandate((yaml.mandate as string) ?? "")
    .withRiskCaps((yaml.risk as Record<string, number>) ?? {})
    .withInstruments((yaml.instruments as { whitelist: string[]; blacklist: string[] }) ?? {})
    .withConstraints((yaml.constraints as Intent["params"][]) ?? [])
    .build();

  const engine = new ConstraintEngine(policy);
  const mandate = parseMandate(policy.mandate.text);

  // Simulate what the agent would likely do
  const simulatedIntent: Intent = {
    id: generateId("explain"),
    policyId: policy.id,
    instanceId: "explain-cli",
    action: mandate.parsed?.primaryAction ?? "monitor",
    target: scenario.split(" ")[0] ?? "unknown-target",
    size: 1000,
    params: {},
    timestamp: new Date().toISOString(),
  };

  const violations = engine.check(simulatedIntent);

  console.log("");
  console.log(chalk.bold(`Scenario: ${scenario}`));
  console.log("─".repeat(50));
  console.log(chalk.bold("Agent would:"));
  console.log(`  Action:   ${chalk.cyan(simulatedIntent.action.toUpperCase())}`);
  console.log(`  Target:   ${chalk.cyan(simulatedIntent.target)}`);
  console.log(`  Why:      ${chalk.dim(mandate.parsed?.primaryAction ?? "policy mandate")}`);

  if (violations.length > 0) {
    console.log("");
    console.log(chalk.red("  ✗ This would be BLOCKED:"));
    for (const v of violations) {
      console.log(chalk.red(`    • ${v.errorMessage ?? v.description}`));
    }
  } else {
    console.log("");
    console.log(chalk.green("  ✓ This action is allowed under the policy"));
  }

  console.log("");
  console.log(chalk.dim("Note: In production, this uses an LLM to reason about the scenario."));
  console.log(chalk.dim("The current output is a deterministic simulation based on the mandate parse."));
}
