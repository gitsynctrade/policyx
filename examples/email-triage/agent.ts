/**
 * Example: Email Triage Agent
 *
 * A policy-driven agent that reads emails, categorizes them, drafts replies,
 * and escalates VIP messages — all within hard policy constraints.
 *
 * Run: npx tsx examples/email-triage/agent.ts
 */

import {
  PolicyBuilder,
  ConstraintEngine,
  MemoryStore,
  generateId,
  ConsoleTelemetry,
  Telemetry,
  exportToMarkdown,
  exportSummary,
} from "@policyx/core";
import type { Policy, Intent, Explanation } from "@policyx/core";

// ── Mock inbox ──

interface Email {
  id: string;
  from: string;
  subject: string;
  body: string;
  isVip: boolean;
  hasAttachment: boolean;
  isUrgent: boolean;
  receivedAt: string;
}

const inbox: Email[] = [
  { id: "e1", from: "ceo@company.com", subject: "Q3 revenue numbers?", body: "Can we get a preliminary Q3 report by Friday?", isVip: true, hasAttachment: false, isUrgent: true, receivedAt: new Date().toISOString() },
  { id: "e2", from: "noreply@saas-tool.io", subject: "Your weekly usage report", body: "You used 847 compute hours this week.", isVip: false, hasAttachment: true, isUrgent: false, receivedAt: new Date().toISOString() },
  { id: "e3", from: "investor@vc-fund.com", subject: "Follow-up on our call", body: "Great chatting yesterday. When can we see the deck?", isVip: true, hasAttachment: false, isUrgent: true, receivedAt: new Date().toISOString() },
  { id: "e4", from: "newsletter@tech-news.com", subject: "Daily digest: AI agents are taking over", body: "Top stories: agent frameworks, new LLMs, etc.", isVip: false, hasAttachment: false, isUrgent: false, receivedAt: new Date().toISOString() },
  { id: "e5", from: "ops@company.com", subject: "⚠️ Production alert: DB replication lag", body: "Replication lag is 45s and climbing. Need immediate attention.", isVip: false, hasAttachment: false, isUrgent: true, receivedAt: new Date().toISOString() },
  { id: "e6", from: "hr@company.com", subject: "Benefits enrollment deadline", body: "Reminder: benefits enrollment closes Friday.", isVip: false, hasAttachment: false, isUrgent: false, receivedAt: new Date().toISOString() },
];

// ── Policy ──

const policy = new PolicyBuilder()
  .withOwner("alice@company.com")
  .withName("Email Triage Agent")
  .withMandate(
    "Categorize incoming emails into urgent, important, and low-priority. " +
    "Draft replies for low-priority emails. Never send emails without approval. " +
    "Flag emails from VIP contacts and escalate immediately. " +
    "Never auto-reply to external domains for the first time."
  )
  .withRiskCaps({
    maxConcurrency: 5,
    maxActionSize: 1,
    dailyLossLimit: Infinity,
    maxLeverage: 1,
    maxDrawdownPct: 100,
  })
  .withConstraints([
    {
      id: "no_send_without_approval",
      name: "No Auto-Send",
      description: "Never send emails without explicit user approval",
      field: "action",
      operator: "neq",
      value: "send",
      severity: "error",
    },
    {
      id: "vip_must_escalate",
      name: "VIP Escalation",
      description: "VIP emails must be escalated, not auto-handled",
      field: "isVip",
      operator: "eq",
      value: true,
      severity: "warn",
    },
    {
      id: "no_external_first_contact",
      name: "No External First Contact",
      description: "Don't auto-draft replies to first-time external senders",
      field: "isExternal",
      operator: "eq",
      value: true,
      severity: "warn",
    },
  ])
  .withInstruments({ whitelist: [], blacklist: ["send"] })
  .withHorizon("intraday")
  .withMode("interactive")
  .withApprovalTimeoutMs(30000)
  .build();

// ── Agent simulation ──

const engine = new ConstraintEngine(policy);
const memory = new MemoryStore("email-triage-1");
const metrics = new ConsoleTelemetry();
const telemetry = new Telemetry([metrics]);

function determineAction(email: Email): { action: string; category: string } {
  if (email.isVip || (email.isUrgent && email.subject.includes("⚠️"))) {
    return { action: "escalate", category: "urgent" };
  }
  if (email.isUrgent) {
    return { action: "flag", category: "important" };
  }
  if (email.from.includes("newsletter") || email.from.includes("noreply")) {
    return { action: "archive", category: "low-priority" };
  }
  return { action: "draft", category: "low-priority" };
}

function generateDraft(email: Email): string {
  if (email.from.includes("hr@")) {
    return "Thanks for the reminder! I'll review the benefits options this week.";
  }
  if (email.from.includes("noreply")) {
    return ""; // no draft for no-reply
  }
  return `Hi, thanks for your email about "${email.subject}". I'll review and get back to you soon.`;
}

async function main() {
  console.log("═".repeat(70));
  console.log("  📧 Email Triage Agent");
  console.log("  Policy:", policy.name);
  console.log("═".repeat(70));
  console.log("");

  let urgentCount = 0;
  let importantCount = 0;
  let lowPriorityCount = 0;

  telemetry.lifecycle("started", "email-triage-1");

  for (let i = 0; i < inbox.length; i++) {
    telemetry.tick("email-triage-1", i + 1);
    const email = inbox[i]!;
    const { action, category } = determineAction(email);

    const intent: Intent = {
      id: generateId("email"),
      policyId: policy.id,
      instanceId: "email-triage-1",
      action,
      target: email.id,
      size: 1,
      params: {
        from: email.from,
        subject: email.subject,
        isVip: email.isVip,
        isUrgent: email.isUrgent,
        isExternal: !email.from.includes("company.com"),
      },
      timestamp: new Date().toISOString(),
    };

    const draft = action === "draft" ? generateDraft(email) : undefined;
    const explanation: Explanation = {
      intentId: intent.id,
      summary: `${action === "escalate" ? "🚨" : action === "flag" ? "🏷️" : action === "draft" ? "✍️" : "📦"} ${action.toUpperCase()}: "${email.subject}"`,
      reasoning: `Email from ${email.from}. VIP: ${email.isVip}, Urgent: ${email.isUrgent}. Categorized as ${category}.${draft ? `\n\nDraft reply:\n> ${draft}` : ""}`,
      signals: [
        { name: "isVip", value: String(email.isVip), influence: email.isVip ? "Immediate escalation required" : "No VIP flag" },
        { name: "isUrgent", value: String(email.isUrgent), influence: email.isUrgent ? "Priority handling" : "Standard processing" },
        { name: "sender", value: email.from, influence: email.from.includes("company.com") ? "Internal — safe to handle" : "External — caution" },
      ],
      riskAssessment: {
        maxLoss: 0,
        probabilityOfLoss: 0,
        portfolioImpact: action === "escalate" ? "Requires human attention immediately" : "Low risk — informational",
      },
      confidence: email.isVip ? 0.98 : 0.85,
    };

    const violations = engine.check(intent);

    console.log(`\n${"─".repeat(60)}`);
    console.log(`📨 #${i + 1}: ${email.from} — "${email.subject}"`);
    console.log(`   VIP: ${email.isVip ? "⭐ Yes" : "No"} | Urgent: ${email.isUrgent ? "🔴 Yes" : "No"}`);

    telemetry.intentProposed(intent, explanation);

    if (violations.length > 0) {
      console.log(`   ❌ BLOCKED:`);
      for (const v of violations) {
        console.log(`      • [${v.severity.toUpperCase()}] ${v.errorMessage ?? v.name}`);
        telemetry.constraintViolation(intent.id, v.id, v.errorMessage ?? v.name);
      }
      memory.recordDecision({
        intentId: intent.id, action: intent.action, target: intent.target,
        summary: `Blocked: ${violations.map(v => v.id).join(",")}`, outcome: "failure",
        timestamp: new Date().toISOString(),
      });
    } else {
      // Check for VIP escalation warnings
      const riskAlerts = engine.checkRisk(memory.snapshot());
      if (riskAlerts.length > 0) {
        console.log(`   ⚠️  Warnings:`);
        for (const a of riskAlerts) {
          console.log(`      • ${a.name}`);
          telemetry.riskAlert(a.field, 0, a.value as number);
        }
      }

      console.log(`   ✅ ${explanation.summary}`);
      if (draft) {
        console.log(`   💬 Draft: "${draft.slice(0, 80)}${draft.length > 80 ? "..." : ""}"`);
      }

      if (category === "urgent") urgentCount++;
      else if (category === "important") importantCount++;
      else lowPriorityCount++;

      memory.recordDecision({
        intentId: intent.id, action: intent.action, target: intent.target,
        summary: explanation.summary, outcome: "success",
        timestamp: new Date().toISOString(),
      });
    }
  }

  // Final report
  console.log(`\n${"═".repeat(70)}`);
  console.log("  📊 Session Summary");
  console.log(`${"═".repeat(70)}`);
  console.log(`  Emails processed:   ${inbox.length}`);
  console.log(`  🚨 Urgent/escalated: ${urgentCount}`);
  console.log(`  🏷️  Important/flagged: ${importantCount}`);
  console.log(`  📦 Low priority:     ${lowPriorityCount}`);
  console.log(`  📝 Drafts created:   ${memory.getDecisions({ outcome: "success" }).filter(d => d.action === "draft").length}`);

  console.log("");
  console.log(exportSummary(memory.snapshot()));

  // Optional: write full markdown report
  const md = exportToMarkdown(memory.snapshot(), policy);
  console.log(`\n💾 Markdown report available (${md.length} chars). Use exportToMarkdown() to save.`);

  telemetry.lifecycle("stopped", "email-triage-1");
  await telemetry.flush();
}

main().catch(console.error);
