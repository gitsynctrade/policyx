/**
 * Built-in policy templates — ready-to-use starting points.
 *
 * Import and customize, or use as reference for building your own policies.
 *
 * @example
 * ```ts
 * import { templates } from "@policyx/core/templates";
 * const policy = templates.cloudCostSaver.withOwner("team-1").build();
 * ```
 */

import { PolicyBuilder } from "../policy";
import type { Constraint } from "../types";

// ── Cloud / DevOps ──

export const cloudCostSaver = new PolicyBuilder()
  .withName("Cloud Cost Saver")
  .withMandate(
    "Shut down idle EC2 instances in staging and development after 48 hours. " +
    "Never touch production. Alert on instances costing >$0.15/hr before action."
  )
  .withRiskCaps({ maxConcurrency: 3, maxActionSize: 1, dailyLossLimit: Infinity, maxLeverage: 1, maxDrawdownPct: 100 })
  .withConstraints([
    { id: "no_prod", name: "No Production", description: "Never act on production", field: "environment", operator: "neq", value: "production", severity: "error" },
    { id: "expensive_check", name: "Expensive Instance", description: "Flag instances over $0.15/hr", field: "costPerHour", operator: "lt", value: 0.15, severity: "warn" },
    { id: "no_db_auto", name: "No DB Auto-Shutdown", description: "Database instances need manual approval", field: "type", operator: "matches", value: "^r5|^db|^rds", severity: "warn" },
  ])
  .withInstruments({ whitelist: [], blacklist: ["production"] })
  .withHorizon("swing")
  .withMode("interactive");

// ── Email Triage ──

export const emailTriage = new PolicyBuilder()
  .withName("Email Triage Agent")
  .withMandate(
    "Categorize incoming emails into urgent, important, and low-priority. " +
    "Draft replies for low-priority emails. Never send emails without approval. " +
    "Flag emails from VIP contacts and escalate immediately."
  )
  .withRiskCaps({ maxConcurrency: 5, maxActionSize: 1, dailyLossLimit: Infinity, maxLeverage: 1, maxDrawdownPct: 100 })
  .withConstraints([
    { id: "no_send_without_approval", name: "No Auto-Send", description: "Never send emails without explicit approval", field: "action", operator: "neq", value: "send", severity: "error" },
    { id: "vip_escalate", name: "VIP Escalation", description: "VIP emails must be escalated immediately", field: "isVip", operator: "eq", value: true, severity: "warn" },
  ])
  .withInstruments({ whitelist: [], blacklist: ["send"] })
  .withHorizon("intraday")
  .withMode("interactive");

// ── CI/CD Firefighter ──

export const ciFirefighter = new PolicyBuilder()
  .withName("CI/CD Firefighter")
  .withMandate(
    "Monitor CI/CD pipelines. Auto-rollback deployments with error rate >5%. " +
    "Never rollback production during business hours (9-5 UTC). " +
    "Alert on-call for critical failures. Re-run flaky tests up to 3 times."
  )
  .withRiskCaps({ maxConcurrency: 2, maxActionSize: 1, dailyLossLimit: Infinity, maxLeverage: 1, maxDrawdownPct: 100 })
  .withConstraints([
    { id: "no_prod_biz_hours", name: "No Production During Business Hours", description: "No rollbacks 9-5 UTC on production", field: "environment", operator: "neq", value: "production", severity: "error" },
    { id: "max_retries", name: "Max Test Retries", description: "Re-run tests max 3 times", field: "retryCount", operator: "lt", value: 3, severity: "warn" },
  ])
  .withInstruments({ whitelist: ["staging", "development", "canary"], blacklist: ["production-db"] })
  .withHorizon("intraday")
  .withMode("autonomous");

// ── Trading ──

export const momentumTrader = new PolicyBuilder()
  .withName("Momentum Trader")
  .withMandate(
    "Trade crypto perpetual futures with momentum bias. Enter when RSI > 60 and price above 20 EMA. " +
    "Use 3-5x leverage. Max 3 concurrent positions. Cut losses at -5%. Never trade BTC on weekends."
  )
  .withRiskCaps({ maxConcurrency: 3, maxActionSize: 50000, dailyLossLimit: 2000, maxLeverage: 5, maxDrawdownPct: 20 })
  .withConstraints([
    { id: "no_btc_weekend", name: "No BTC Weekends", description: "No BTC trades on weekends", field: "instrument", operator: "neq", value: "BTC", severity: "error" },
    { id: "max_loss_per_trade", name: "Max Loss Per Trade", description: "Cut loss at -5% per position", field: "pnlPct", operator: "gt", value: -5, severity: "error" },
  ])
  .withInstruments({ whitelist: ["ETH", "SOL", "AVAX", "ARB"], blacklist: ["BTC"] })
  .withHorizon("intraday")
  .withMode("interactive");

// ── Database Maintenance ──

export const dbMaintainer = new PolicyBuilder()
  .withName("Database Maintainer")
  .withMandate(
    "Monitor database health. Run VACUUM on tables with >20% bloat. " +
    "Create indexes on queries appearing >100x/day in slow query log. " +
    "Never run DDL during peak hours. Never drop anything without approval."
  )
  .withRiskCaps({ maxConcurrency: 1, maxActionSize: 1, dailyLossLimit: Infinity, maxLeverage: 1, maxDrawdownPct: 100 })
  .withConstraints([
    { id: "no_ddl_peak", name: "No DDL During Peak", description: "No schema changes during peak (8-18 UTC)", field: "isPeakHours", operator: "neq", value: true, severity: "error" },
    { id: "no_drop", name: "No Drop Without Approval", description: "DROP requires explicit approval", field: "action", operator: "neq", value: "drop", severity: "error" },
    { id: "bloat_threshold", name: "Bloat Threshold", description: "Only vacuum tables >20% bloat", field: "bloatPct", operator: "gt", value: 20, severity: "info" },
  ])
  .withInstruments({ whitelist: ["staging-db", "analytics-db"], blacklist: ["production-db", "master-db"] })
  .withHorizon("swing")
  .withMode("interactive");

// ── Security Auditor ──

export const securityAuditor = new PolicyBuilder()
  .withName("Security Auditor")
  .withMandate(
    "Scan infrastructure daily for security misconfigurations. " +
    "Check for open S3 buckets, exposed ports, expired TLS certs, and unused IAM roles. " +
    "Auto-remediate low-severity issues, escalate high-severity. Never modify production firewall rules."
  )
  .withRiskCaps({ maxConcurrency: 5, maxActionSize: 1, dailyLossLimit: Infinity, maxLeverage: 1, maxDrawdownPct: 100 })
  .withConstraints([
    { id: "no_firewall_prod", name: "No Prod Firewall Changes", description: "Never modify production firewall rules", field: "resource", operator: "neq", value: "production-firewall", severity: "error" },
    { id: "severity_gate", name: "Severity Gate", description: "High severity issues need manual approval", field: "severity", operator: "neq", value: "critical", severity: "error" },
  ])
  .withInstruments({ whitelist: ["s3", "ec2", "iam", "rds", "lambda"], blacklist: ["production-firewall", "production-vpc"] })
  .withHorizon("swing")
  .withMode("interactive");

// ── All templates ──

export const allTemplates = {
  cloudCostSaver,
  emailTriage,
  ciFirefighter,
  momentumTrader,
  dbMaintainer,
  securityAuditor,
} as const;

export type TemplateName = keyof typeof allTemplates;
