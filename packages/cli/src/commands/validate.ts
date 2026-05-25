import chalk from "chalk";
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { parseMandate, policyFingerprint } from "@policyx/core";

interface PolicyYaml {
  name: string;
  owner_id: string;
  mandate: string;
  risk: {
    max_drawdown_pct: number;
    daily_loss_limit: number;
    max_concurrency: number;
    max_leverage: number;
    max_action_size: number;
  };
  constraints: Array<{
    id: string;
    name: string;
    description: string;
    field: string;
    operator: string;
    value: unknown;
    severity: string;
  }>;
  instruments: {
    whitelist: string[];
    blacklist: string[];
  };
  horizon: string;
  mode: string;
  approval_timeout_ms: number;
}

export async function validateCommand(filePath: string): Promise<void> {
  let yaml: PolicyYaml;
  try {
    const raw = readFileSync(filePath, "utf-8");
    yaml = parse(raw) as PolicyYaml;
  } catch (err) {
    console.error(chalk.red(`✗ Failed to read/parse ${filePath}:`), (err as Error).message);
    process.exit(1);
  }

  const errors: string[] = [];
  const warnings: string[] = [];

  // Required fields
  if (!yaml.name) errors.push("name is required");
  if (!yaml.owner_id) errors.push("owner_id is required");
  if (!yaml.mandate) errors.push("mandate is required");

  // Risk caps
  const risk = yaml.risk ?? {};
  if (risk.max_drawdown_pct > 100) warnings.push("max_drawdown_pct > 100% is unusual");
  if (risk.max_leverage < 1) errors.push("max_leverage must be >= 1");

  // Constraints
  const validOps = ["gt", "lt", "gte", "lte", "eq", "neq", "in", "notIn", "matches"];
  for (const c of yaml.constraints ?? []) {
    if (!c.id) errors.push("constraint missing id");
    if (!validOps.includes(c.operator)) {
      errors.push(`constraint '${c.id}' has invalid operator: ${c.operator}`);
    }
  }

  // Horizon
  const validHorizons = ["scalp", "intraday", "swing", "position"];
  if (yaml.horizon && !validHorizons.includes(yaml.horizon)) {
    errors.push(`horizon must be one of: ${validHorizons.join(", ")}`);
  }

  // Parse mandate
  const mandate = parseMandate(yaml.mandate ?? "");

  console.log("");
  console.log(chalk.bold("Policy Validation"));
  console.log("─".repeat(50));

  if (errors.length > 0) {
    console.log(chalk.red(`\n✗ ${errors.length} error(s):`));
    for (const e of errors) console.log(chalk.red(`  • ${e}`));
    process.exit(1);
  }

  if (warnings.length > 0) {
    console.log(chalk.yellow(`\n⚠ ${warnings.length} warning(s):`));
    for (const w of warnings) console.log(chalk.yellow(`  • ${w}`));
  }

  console.log(chalk.green("\n✓ Policy is valid"));

  console.log(chalk.bold("\nParsed Mandate:"));
  console.log(chalk.dim(`  Primary action: ${mandate.parsed?.primaryAction ?? "unknown"}`));
  console.log(chalk.dim(`  Targets:        ${mandate.parsed?.targets.join(", ") ?? "none"}`));
  console.log(chalk.dim(`  Qualifiers:     ${mandate.parsed?.qualifiers.join(", ") ?? "none"}`));
  console.log(chalk.dim(`  Confidence:     ${((mandate.parsed?.confidence ?? 0) * 100).toFixed(0)}%`));
}
