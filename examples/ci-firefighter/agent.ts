/**
 * Example: CI/CD Firefighter Agent
 *
 * A policy-driven agent that monitors CI/CD pipelines, auto-rolls back failed
 * deployments, re-runs flaky tests, and alerts on-call for critical failures —
 * all within hard policy constraints (no prod rollbacks during business hours).
 *
 * Run: npx tsx examples/ci-firefighter/agent.ts
 */

import {
  PolicyBuilder,
  ConstraintEngine,
  MemoryStore,
  generateId,
  MetricsCollector,
  Telemetry,
  exportSummary,
} from "@policyx/core";
import type { Policy, Intent, Explanation } from "@policyx/core";

// ── Mock CI/CD events ──

interface PipelineEvent {
  id: string;
  project: string;
  environment: "production" | "staging" | "development" | "canary";
  status: "failed" | "flaky" | "degraded" | "healthy";
  errorRate: number;
  testFailures: number;
  flakyTests: number;
  deployDurationMin: number;
  triggeredBy: string;
  timestamp: string;
}

const pipelineEvents: PipelineEvent[] = [
  { id: "pip-01", project: "api-gateway", environment: "staging", status: "failed", errorRate: 12, testFailures: 3, flakyTests: 1, deployDurationMin: 4, triggeredBy: "push", timestamp: new Date().toISOString() },
  { id: "pip-02", project: "user-service", environment: "production", status: "degraded", errorRate: 7, testFailures: 0, flakyTests: 0, deployDurationMin: 12, triggeredBy: "schedule", timestamp: new Date().toISOString() },
  { id: "pip-03", project: "payment-worker", environment: "staging", status: "flaky", errorRate: 2, testFailures: 0, flakyTests: 3, deployDurationMin: 2, triggeredBy: "pr", timestamp: new Date().toISOString() },
  { id: "pip-04", project: "frontend-app", environment: "production", status: "failed", errorRate: 15, testFailures: 8, flakyTests: 2, deployDurationMin: 6, triggeredBy: "release", timestamp: new Date().toISOString() },
  { id: "pip-05", project: "notification-svc", environment: "development", status: "failed", errorRate: 22, testFailures: 5, flakyTests: 0, deployDurationMin: 1, triggeredBy: "push", timestamp: new Date().toISOString() },
  { id: "pip-06", project: "data-pipeline", environment: "canary", status: "degraded", errorRate: 4, testFailures: 1, flakyTests: 0, deployDurationMin: 8, triggeredBy: "schedule", timestamp: new Date().toISOString() },
];

// ── Policy ──

const policy = new PolicyBuilder()
  .withOwner("devops-team")
  .withName("CI/CD Firefighter")
  .withMandate(
    "Monitor CI/CD pipelines. Auto-rollback deployments with error rate >5%. " +
    "Never rollback production during business hours (9am-5pm UTC, Mon-Fri). " +
    "Alert on-call for critical failures. Re-run flaky tests up to 3 times. " +
    "Auto-merge dependabot PRs if all checks pass."
  )
  .withRiskCaps({
    maxConcurrency: 2,
    maxActionSize: 1,
    dailyLossLimit: Infinity,
    maxLeverage: 1,
    maxDrawdownPct: 100,
  })
  .withConstraints([
    {
      id: "no_prod_biz_hours",
      name: "No Production Rollback During Business Hours",
      description: "Production rollbacks are blocked Mon-Fri 9-17 UTC",
      field: "isBusinessHours",
      operator: "neq",
      value: true,
      severity: "error",
    },
    {
      id: "max_test_retries",
      name: "Max Test Retries",
      description: "Re-run flaky tests at most 3 times",
      field: "retryCount",
      operator: "lt",
      value: 3,
      severity: "warn",
    },
    {
      id: "error_rate_threshold",
      name: "Error Rate Threshold",
      description: "Only rollback if error rate >5%",
      field: "errorRate",
      operator: "gt",
      value: 5,
      severity: "info",
    },
  ])
  .withInstruments({
    whitelist: ["staging", "development", "canary"],
    blacklist: ["production-db", "production-secrets"],
  })
  .withHorizon("intraday")
  .withMode("interactive")
  .withApprovalTimeoutMs(10_000)
  .build();

// ── Agent simulation ──

const engine = new ConstraintEngine(policy);
const memory = new MemoryStore("ci-firefighter-1");
const metrics = new MetricsCollector();
const telemetry = new Telemetry([metrics]);

function isBusinessHours(): boolean {
  const now = new Date();
  const hours = now.getUTCHours();
  const day = now.getUTCDay();
  return day >= 1 && day <= 5 && hours >= 9 && hours < 17;
}

function determineAction(event: PipelineEvent): string {
  if (event.status === "flaky") return "retry";
  if (event.errorRate > 5) return "rollback";
  if (event.status === "degraded" && event.errorRate > 3) return "alert";
  if (event.status === "failed" && event.errorRate < 5) return "investigate";
  return "monitor";
}

async function main() {
  console.log("═".repeat(70));
  console.log("  🔥 CI/CD Firefighter Agent");
  console.log("  Policy:", policy.name);
  console.log(`  Business hours now: ${isBusinessHours() ? "✅ Yes (9-17 UTC)" : "🌙 No (after hours)"}`);
  console.log("═".repeat(70));
  console.log("");

  telemetry.lifecycle("started", "ci-firefighter-1");
  let rollbacks = 0;
  let retries = 0;
  let alerts = 0;
  let monitors = 0;

  for (let i = 0; i < pipelineEvents.length; i++) {
    telemetry.tick("ci-firefighter-1", i + 1);
    const event = pipelineEvents[i]!;
    const action = determineAction(event);
    const bizHours = isBusinessHours();
    const isProd = event.environment === "production";

    const intent: Intent = {
      id: generateId("ci"),
      policyId: policy.id,
      instanceId: "ci-firefighter-1",
      action,
      target: event.id,
      size: 1,
      params: {
        project: event.project,
        environment: event.environment,
        errorRate: event.errorRate,
        retryCount: 0,
        isBusinessHours: bizHours && isProd,
        isProduction: isProd,
      },
      timestamp: new Date().toISOString(),
    };

    const explanation: Explanation = {
      intentId: intent.id,
      summary: `${actionIcon(action)} ${action.toUpperCase()}: ${event.project} (${event.environment}) — error rate ${event.errorRate}%`,
      reasoning: [
        `Pipeline **${event.id}** for **${event.project}** in **${event.environment}**.`,
        `Status: ${event.status}, Error rate: ${event.errorRate}%, Test failures: ${event.testFailures}.`,
        isProd && bizHours
          ? "⚠️ Production + business hours — rollback is BLOCKED by policy."
          : action === "rollback"
            ? "Error rate exceeds 5% threshold. Initiating rollback."
            : action === "retry"
              ? "Flaky tests detected. Re-running with retry limit."
              : "Monitoring the situation.",
      ].join("\n"),
      signals: [
        { name: "errorRate", value: `${event.errorRate}%`, influence: event.errorRate > 5 ? "Exceeds 5% threshold" : "Within tolerance" },
        { name: "environment", value: event.environment, influence: isProd ? "Production — requires caution" : "Non-production — safe to auto-act" },
        { name: "businessHours", value: String(bizHours), influence: bizHours && isProd ? "Blocks production rollback" : "After-hours — rollback allowed" },
      ],
      riskAssessment: {
        maxLoss: action === "rollback" ? 5000 : 0,
        probabilityOfLoss: action === "rollback" ? 0.1 : 0,
        portfolioImpact: action === "rollback" ? "Service interruption for rollback duration (~2 min)" : "Minimal — monitoring only",
      },
      confidence: action === "rollback" ? 0.92 : action === "retry" ? 0.8 : 0.95,
    };

    const violations = engine.check(intent);

    console.log(`\n${"─".repeat(60)}`);
    console.log(`🔧 #${i + 1}: ${event.project} (${event.environment}) — ${event.status.toUpperCase()}`);
    console.log(`   Error rate: ${event.errorRate}% | Test failures: ${event.testFailures} | Flaky: ${event.flakyTests}`);

    telemetry.intentProposed(intent, explanation);

    if (violations.length > 0) {
      console.log(`   ❌ BLOCKED by policy:`);
      for (const v of violations) {
        const icon = v.severity === "error" ? "🛑" : "⚠️";
        console.log(`      ${icon} [${v.severity.toUpperCase()}] ${v.errorMessage ?? v.name}`);
        telemetry.constraintViolation(intent.id, v.id, v.errorMessage ?? v.name);
      }
      monitors++;
      memory.recordDecision({
        intentId: intent.id, action: intent.action, target: intent.target,
        summary: `Blocked: ${violations.map(v => v.id).join(", ")}`, outcome: "failure",
        timestamp: new Date().toISOString(),
      });
    } else {
      console.log(`   ✅ ${explanation.summary}`);

      if (action === "rollback") rollbacks++;
      else if (action === "retry") retries++;
      else if (action === "alert") alerts++;
      else monitors++;

      memory.recordDecision({
        intentId: intent.id, action: intent.action, target: intent.target,
        direction: event.environment, summary: explanation.summary,
        outcome: "success", impact: action === "rollback" ? -200 : 0,
        timestamp: new Date().toISOString(),
      });
    }
  }

  // Metrics report
  console.log(`\n${"═".repeat(70)}`);
  console.log("  📊 Session Summary");
  console.log(`${"═".repeat(70)}`);
  const m = metrics.dump();
  console.log(`  Pipelines scanned:   ${pipelineEvents.length}`);
  console.log(`  🔄 Rollbacks:        ${rollbacks}`);
  console.log(`  🔁 Retries:          ${retries}`);
  console.log(`  🚨 Alerts:           ${alerts}`);
  console.log(`  👀 Monitored:        ${monitors}`);
  console.log(`  ❌ Blocked by policy: ${m.constraintViolations}`);
  console.log(`  Approval rate:       ${(m.approvalRate * 100).toFixed(0)}%`);
  console.log("");

  console.log(exportSummary(memory.snapshot()));

  telemetry.lifecycle("stopped", "ci-firefighter-1");
  await telemetry.flush();
}

function actionIcon(action: string): string {
  switch (action) {
    case "rollback": return "🔄";
    case "retry": return "🔁";
    case "alert": return "🚨";
    case "investigate": return "🔍";
    default: return "👀";
  }
}

main().catch(console.error);
