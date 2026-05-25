import chalk from "chalk";
import { readFileSync } from "node:fs";
import readline from "node:readline";
import { parse } from "yaml";
import { PolicyBuilder, MemoryStore } from "@policyx/core";
import type { AgentMemory } from "@policyx/core";

export async function chatCommand(
  fileOrTemplate: string,
  opts: { log?: string; adapter?: string; model?: string },
): Promise<void> {
  // Build policy from file or template
  let policyText: string;
  try {
    policyText = readFileSync(fileOrTemplate, "utf-8");
    const yaml = parse(policyText) as Record<string, unknown>;
    var policy = new PolicyBuilder()
      .withOwner((yaml.owner_id as string) ?? "cli")
      .withName((yaml.name as string) ?? "policy")
      .withMandate((yaml.mandate as string) ?? "")
      .build();
  } catch {
    // Try as template name
    console.error(chalk.red(`File not found: ${fileOrTemplate}`));
    process.exit(1);
  }

  // Load decision log if provided
  let memory = new MemoryStore("chat-session");
  if (opts.log) {
    try {
      const raw = readFileSync(opts.log, "utf-8");
      const log = JSON.parse(raw) as AgentMemory;
      memory.load(log);
      console.log(chalk.dim(`Loaded ${memory.getDecisions().length} decisions from ${opts.log}`));
    } catch {
      console.log(chalk.yellow(`Could not load log from ${opts.log}. Starting fresh.`));
    }
  }

  console.log("");
  console.log(chalk.bold(`💬 Chatting with: ${chalk.cyan(policy.name)}`));
  console.log(chalk.dim(`   Mandate: ${policy.mandate.text}`));
  console.log(chalk.dim(`   Adapter: ${opts.adapter ?? "claude"} | Model: ${opts.model ?? "default"}`));
  console.log(chalk.dim('   Type "exit" to quit, "stats" for session stats, "recent" for last 5 decisions'));
  console.log("");

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: chalk.cyan("You › "),
  });

  rl.prompt();

  for await (const line of rl) {
    const input = line.trim();
    if (!input) {
      rl.prompt();
      continue;
    }

    if (input.toLowerCase() === "exit" || input.toLowerCase() === "quit") {
      console.log(chalk.dim("Goodbye!"));
      break;
    }

    if (input.toLowerCase() === "stats") {
      const stats = memory.getStats();
      const wr = memory.getWinRate();
      console.log(chalk.yellow("Agent ›"), chalk.dim("─".repeat(40)));
      console.log(`  Actions: ${stats.totalActions} | ✅ ${stats.successfulActions} | ❌ ${stats.failedActions} | 🛑 ${stats.vetoedActions}`);
      console.log(`  Win rate: ${wr != null ? `${(wr * 100).toFixed(1)}%` : "N/A"}`);
      console.log(`  Impact: ${stats.totalImpact.toFixed(2)}`);
      rl.prompt();
      continue;
    }

    if (input.toLowerCase() === "recent") {
      const recent = memory.getRecentDecisions(5);
      console.log(chalk.yellow("Agent ›"), chalk.dim("─".repeat(40)));
      if (recent.length === 0) {
        console.log("  No decisions yet.");
      } else {
        for (const d of recent) {
          const icon = d.outcome === "success" ? "✅" : d.outcome === "failure" ? "❌" : "⏳";
          console.log(`  ${icon} ${d.action} ${d.target} — ${d.summary.slice(0, 60)}`);
        }
      }
      rl.prompt();
      continue;
    }

    // Simulate answer (in production, this calls the LLM adapter)
    console.log(chalk.yellow("Agent ›"), simulateAnswer(input, policy, memory));
    rl.prompt();
  }

  rl.close();
}

function simulateAnswer(
  question: string,
  policy: { name: string; mandate: { text: string } },
  memory: MemoryStore,
): string {
  const decisions = memory.getDecisions().length;

  if (question.toLowerCase().includes("why")) {
    return `Based on the policy "${policy.mandate.text.slice(0, 80)}...", the agent makes decisions by evaluating observations against the mandate and constraints. ${decisions > 0 ? `I've made ${decisions} decisions so far.` : "No decisions recorded yet."}`;
  }

  if (question.toLowerCase().includes("risk") || question.toLowerCase().includes("safe")) {
    return `Safety is enforced by the constraint engine. Every action is checked against: blacklist, whitelist, maxConcurrency, maxActionSize, and custom constraints. Hard violations are blocked. Warnings are shown but don't block. ${decisions > 0 ? `${memory.getStats().vetoedActions} actions were vetoed so far.` : ""}`;
  }

  if (question.toLowerCase().includes("policy")) {
    return `Current policy: "${policy.name}". Mandate: "${policy.mandate.text.slice(0, 100)}${policy.mandate.text.length > 100 ? "..." : ""}"`;
  }

  return `I operate under the policy "${policy.name}". I've recorded ${decisions} decisions. In production mode with an LLM adapter (--adapter claude|openai|openrouter|ollama), I would give a detailed answer. Try "why", "policy", "risk", "stats", or "recent".`;
}
