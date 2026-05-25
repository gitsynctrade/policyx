import chalk from "chalk";
import { readFileSync } from "node:fs";
import { MemoryStore } from "@policyx/core";
import type { AgentMemory, DecisionRecord } from "@policyx/core";

export async function replayCommand(filePath: string, opts: { since?: string }): Promise<void> {
  let log: AgentMemory;
  try {
    const raw = readFileSync(filePath, "utf-8");
    log = JSON.parse(raw) as AgentMemory;
  } catch (err) {
    console.error(chalk.red(`✗ Failed to read decision log: ${(err as Error).message}`));
    process.exit(1);
  }

  const mem = new MemoryStore(log.instanceId);
  mem.load(log);

  const decisions = mem.getDecisions({ since: opts.since });

  console.log("");
  console.log(chalk.bold(`Replay: ${log.instanceId}`));
  console.log(chalk.dim(`Total decisions: ${decisions.length}`));
  console.log("─".repeat(60));

  if (decisions.length === 0) {
    console.log(chalk.yellow("No decisions found."));
    return;
  }

  for (const d of decisions.reverse()) {
    const outcomeColor =
      d.outcome === "success"
        ? chalk.green
        : d.outcome === "failure"
          ? chalk.red
          : chalk.yellow;

    console.log(
      `  ${chalk.dim(d.timestamp.slice(0, 19))}  ` +
        `${d.action.padEnd(8)} ${d.target.padEnd(10)} ` +
        `${outcomeColor(d.outcome?.padEnd(8) ?? "pending")} ` +
        `${chalk.dim(d.summary)}`,
    );
  }

  const stats = mem.getStats();
  console.log("");
  console.log(chalk.bold("Stats:"));
  console.log(`  Success rate: ${((stats.successfulActions / stats.totalActions) * 100).toFixed(1)}%`);
  console.log(`  Total impact: ${stats.totalImpact.toFixed(2)}`);
}
