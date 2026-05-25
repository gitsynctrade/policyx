/**
 * Example: Cloud Cost Optimizer Agent
 *
 * This is a simulated policy-driven agent that monitors cloud resources
 * and takes cost-saving actions within policy-defined constraints.
 *
 * Run: npx tsx examples/cloud-cost-optimizer/agent.ts
 *
 * This demo uses simulated cloud state. In production, swap `fetchCloudState()`
 * for real AWS/GCP/Azure SDK calls.
 */

import { PolicyBuilder, ConstraintEngine, MemoryStore, generateId } from "@policyx/core";
import type { Policy, Intent, Explanation } from "@policyx/core";

// ── Mock cloud state ──

interface Instance {
  id: string;
  name: string;
  environment: "production" | "staging" | "development";
  region: string;
  type: string;
  costPerHour: number;
  uptimeHours: number;
  cpuAvg: number;
  isIdle: boolean;
}

const mockInstances: Instance[] = [
  { id: "i-001", name: "prod-api-1", environment: "production", region: "us-east-1", type: "t3.large", costPerHour: 0.083, uptimeHours: 720, cpuAvg: 65, isIdle: false },
  { id: "i-002", name: "prod-api-2", environment: "production", region: "us-east-1", type: "t3.large", costPerHour: 0.083, uptimeHours: 720, cpuAvg: 70, isIdle: false },
  { id: "i-003", name: "staging-worker-1", environment: "staging", region: "us-east-1", type: "c5.xlarge", costPerHour: 0.17, uptimeHours: 96, cpuAvg: 2, isIdle: true },
  { id: "i-004", name: "staging-db-replica", environment: "staging", region: "us-west-2", type: "r5.large", costPerHour: 0.126, uptimeHours: 120, cpuAvg: 1, isIdle: true },
  { id: "i-005", name: "dev-playground", environment: "development", region: "us-east-1", type: "t3.medium", costPerHour: 0.042, uptimeHours: 48, cpuAvg: 0, isIdle: true },
  { id: "i-006", name: "prod-cache", environment: "production", region: "us-west-2", type: "r5.xlarge", costPerHour: 0.252, uptimeHours: 2000, cpuAvg: 80, isIdle: false },
];

// ── Policy definition ──

const policy = new PolicyBuilder()
  .withOwner("devops-team")
  .withName("Cloud Cost Saver")
  .withMandate(
    "Shut down idle EC2 instances in staging and development environments after 48 hours of idle time. " +
    "Never touch production instances. For any instance costing more than $0.15/hour, notify the team first. " +
    "Do not shut down database instances without explicit approval."
  )
  .withRiskCaps({
    maxConcurrency: 3,       // max 3 shutdowns at once
    maxActionSize: 1,        // one instance at a time
    dailyLossLimit: Infinity, // no cost limit on savings
    maxLeverage: 1,
    maxDrawdownPct: 100,
  })
  .withConstraints([
    {
      id: "no_production",
      name: "No Production Access",
      description: "Agent must never touch production instances",
      field: "environment",
      operator: "neq",
      value: "production",
      severity: "error",
    },
    {
      id: "no_db_auto_kill",
      name: "No Database Auto-Shutdown",
      description: "Database instances require explicit approval",
      field: "type",
      operator: "matches",
      value: "^r5|^db|^rds",
      severity: "warn",
    },
    {
      id: "max_cost_instance",
      name: "Expensive Instance",
      description: "Instances over $0.15/hr require notification",
      field: "costPerHour",
      operator: "lt",
      value: 0.15,
      severity: "warn",
    },
  ])
  .withInstruments({
    whitelist: [],
    blacklist: ["production"],
  })
  .withHorizon("swing")
  .withMode("interactive")
  .withApprovalTimeoutMs(15000)
  .build();

// ── Agent simulation ──

const engine = new ConstraintEngine(policy);
const memory = new MemoryStore("cloud-saver-1");

function explainIntent(intent: Intent): Explanation {
  const instance = mockInstances.find((i) => i.id === intent.target);
  const savings = instance ? (instance.costPerHour * 24 * 30).toFixed(2) : "0";

  return {
    intentId: intent.id,
    summary: `${intent.action === "terminate" ? "Shutting down" : "Skipping"} ${intent.target} — estimated monthly savings: $${savings}`,
    reasoning: `Instance ${intent.target} has been idle for ${instance?.uptimeHours ?? "?"}h with CPU avg ${instance?.cpuAvg ?? "?"}%. Environment: ${instance?.environment}. Policy allows shutdown for non-production idle instances.`,
    signals: [
      { name: "cpu_avg", value: `${instance?.cpuAvg ?? "N/A"}%`, influence: "Below idle threshold (<5%)" },
      { name: "uptime_hours", value: `${instance?.uptimeHours ?? "N/A"}h`, influence: "Exceeds 48h idle window" },
      { name: "environment", value: instance?.environment ?? "unknown", influence: instance?.environment === "production" ? "Production — forbidden" : "Non-production — allowed" },
    ],
    riskAssessment: {
      maxLoss: 0,
      probabilityOfLoss: 0,
      portfolioImpact: `Estimated monthly savings: $${savings}`,
    },
    confidence: instance?.isIdle && instance?.environment !== "production" ? 0.95 : 0.3,
  };
}

async function main() {
  console.log("═".repeat(70));
  console.log("  Cloud Cost Optimizer Agent");
  console.log("  Policy:", policy.name);
  console.log("  Mandate:", policy.mandate.text);
  console.log("═".repeat(70));
  console.log("");

  let totalSavings = 0;

  for (const instance of mockInstances) {
    const intent: Intent = {
      id: generateId("int"),
      policyId: policy.id,
      instanceId: "cloud-saver-1",
      action: instance.isIdle && instance.environment !== "production" ? "terminate" : "skip",
      target: instance.id,
      size: 1,
      params: {
        environment: instance.environment,
        type: instance.type,
        costPerHour: instance.costPerHour,
      },
      timestamp: new Date().toISOString(),
    };

    const explanation = explainIntent(intent);
    const violations = engine.check(intent);
    const riskAlerts = engine.checkRisk(memory.snapshot());

    // Display
    console.log(`\n${"─".repeat(60)}`);
    console.log(`📋 Instance: ${instance.name} (${instance.id})`);
    console.log(`   Environment: ${instance.environment} | Type: ${instance.type} | Cost: $${instance.costPerHour}/hr`);
    console.log(`   Idle: ${instance.isIdle ? "Yes" : "No"} | Uptime: ${instance.uptimeHours}h | CPU: ${instance.cpuAvg}%`);

    if (violations.length > 0) {
      console.log(`\n  ❌ BLOCKED — ${violations.length} constraint violation(s):`);
      for (const v of violations) {
        console.log(`     • [${v.severity.toUpperCase()}] ${v.name}: ${v.errorMessage ?? v.description}`);
      }
      memory.recordDecision({
        intentId: intent.id,
        action: intent.action,
        target: intent.target,
        summary: `Blocked: ${violations.map(v => v.id).join(", ")}`,
        outcome: "failure",
        timestamp: new Date().toISOString(),
      });
    } else if (riskAlerts.length > 0 && riskAlerts.some(a => a.severity === "error")) {
      console.log(`\n  ⚠️  RISK ALERT — Action blocked by risk engine:`);
      for (const a of riskAlerts) {
        console.log(`     • [${a.severity.toUpperCase()}] ${a.name}`);
      }
    } else {
      if (intent.action === "terminate") {
        const savings = instance.costPerHour * 24 * 30;
        totalSavings += savings;
        console.log(`\n  ✅ ${explanation.summary}`);
        if (riskAlerts.length > 0) {
          console.log(`  ⚠️  Warnings:`);
          for (const a of riskAlerts) {
            console.log(`     • ${a.name}: ${a.description}`);
          }
        }
        memory.recordDecision({
          intentId: intent.id,
          action: intent.action,
          target: intent.target,
          summary: explanation.summary,
          outcome: "success",
          impact: savings,
          timestamp: new Date().toISOString(),
        });
      } else {
        console.log(`\n  ⏭️  SKIP — ${explanation.summary}`);
      }
    }
  }

  // Final summary
  console.log(`\n${"═".repeat(70)}`);
  console.log("  Session Summary");
  console.log(`${"═".repeat(70)}`);
  const stats = memory.getStats();
  console.log(`  Instances scanned:   ${mockInstances.length}`);
  console.log(`  Actions taken:       ${stats.successfulActions}`);
  console.log(`  Actions blocked:     ${stats.failedActions}`);
  console.log(`  Estimated savings:   $${totalSavings.toFixed(2)}/month`);
  console.log(`  Win rate:            ${((stats.successfulActions / (stats.successfulActions + stats.failedActions)) * 100).toFixed(0)}%`);
  console.log("");
}

main().catch(console.error);
