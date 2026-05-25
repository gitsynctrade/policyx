import chalk from "chalk";
import fs from "node:fs/promises";
import path from "node:path";

const TEMPLATES: Record<string, string> = {
  "cloud-cost": `# Cloud Cost Saver Policy
name: "Cloud Cost Saver"
owner_id: "devops-team"
mandate: "Shut down idle EC2 instances in staging and development after 48 hours of idle time. Never touch production instances."

risk:
  max_drawdown_pct: 100
  daily_loss_limit: 999999
  max_concurrency: 3
  max_leverage: 1
  max_action_size: 1

constraints:
  - id: "no_production"
    name: "No Production"
    description: "Never act on production resources"
    field: "environment"
    operator: "neq"
    value: "production"
    severity: "error"

instruments:
  whitelist: []
  blacklist:
    - "production"
    - "critical-db"

horizon: "swing"
mode: "interactive"
approval_timeout_ms: 15000
`,
  "email-triage": `# Email Triage Policy
name: "Email Triage"
owner_id: "team"
mandate: "Categorize incoming emails into urgent, important, and low-priority. Draft replies for low-priority. Never send without approval."

risk:
  max_drawdown_pct: 100
  daily_loss_limit: 999999
  max_concurrency: 5
  max_leverage: 1
  max_action_size: 1

constraints:
  - id: "no_auto_send"
    name: "No Auto-Send"
    description: "Never send emails without explicit approval"
    field: "action"
    operator: "neq"
    value: "send"
    severity: "error"
  - id: "vip_escalate"
    name: "VIP Escalation"
    description: "VIP emails must be escalated"
    field: "isVip"
    operator: "eq"
    value: true
    severity: "warn"

instruments:
  whitelist: []
  blacklist:
    - "send"

horizon: "intraday"
mode: "interactive"
approval_timeout_ms: 30000
`,
  "ci-firefighter": `# CI/CD Firefighter Policy
name: "CI/CD Firefighter"
owner_id: "devops-team"
mandate: "Monitor CI/CD pipelines. Auto-rollback deployments with error rate >5%. Never rollback production during business hours."

risk:
  max_drawdown_pct: 100
  daily_loss_limit: 999999
  max_concurrency: 2
  max_leverage: 1
  max_action_size: 1

constraints:
  - id: "no_prod_biz_hours"
    name: "No Production Business Hours"
    description: "No rollbacks Mon-Fri 9-17 UTC on production"
    field: "isBusinessHours"
    operator: "neq"
    value: true
    severity: "error"

instruments:
  whitelist:
    - "staging"
    - "development"
    - "canary"
  blacklist:
    - "production-db"

horizon: "intraday"
mode: "interactive"
approval_timeout_ms: 10000
`,
  "momentum-trader": `# Momentum Trader Policy
name: "Momentum Trader"
owner_id: "trader-1"
mandate: "Trade crypto perpetual futures with momentum bias. Enter when RSI > 60. 3-5x leverage, max 3 concurrent positions."

risk:
  max_drawdown_pct: 20
  daily_loss_limit: 2000
  max_concurrency: 3
  max_leverage: 5
  max_action_size: 50000

constraints:
  - id: "no_btc_weekend"
    name: "No BTC Weekends"
    description: "No BTC trades on weekends"
    field: "instrument"
    operator: "neq"
    value: "BTC"
    severity: "error"

instruments:
  whitelist:
    - "ETH"
    - "SOL"
    - "AVAX"
  blacklist:
    - "BTC"

horizon: "intraday"
mode: "interactive"
approval_timeout_ms: 15000
`,
};

export async function initCommand(outputPath: string, template?: string): Promise<void> {
  const fullPath = path.resolve(outputPath);
  const dir = path.dirname(fullPath);
  await fs.mkdir(dir, { recursive: true });

  try {
    await fs.access(fullPath);
    console.log(chalk.yellow(`⚠  ${fullPath} already exists.`));
    return;
  } catch { /* ok */ }

  const content = template && TEMPLATES[template]
    ? TEMPLATES[template]
    : Object.values(TEMPLATES)[0]!;

  await fs.writeFile(fullPath, content, "utf-8");
  console.log(chalk.green(`✓ Created: ${fullPath}`));
  if (template) console.log(chalk.dim(`  Template: ${template}`));

  if (!template) {
    console.log(chalk.dim("\nAvailable templates:"));
    console.log(chalk.dim("  policyx init --template cloud-cost"));
    console.log(chalk.dim("  policyx init --template email-triage"));
    console.log(chalk.dim("  policyx init --template ci-firefighter"));
    console.log(chalk.dim("  policyx init --template momentum-trader"));
  }

  console.log(chalk.dim("\nNext:"));
  console.log(chalk.dim("  policyx validate policy.yaml"));
  console.log(chalk.dim("  policyx run policy.yaml --max-steps 5"));
}
