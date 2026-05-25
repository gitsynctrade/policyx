import chalk from "chalk";
import { allTemplates } from "@policyx/core";

export async function templatesCommand(): Promise<void> {
  console.log("");
  console.log(chalk.bold("📋 Available Policy Templates"));
  console.log("─".repeat(60));

  const entries = Object.entries(allTemplates);

  for (const [key, builder] of entries) {
    // Build without owner to inspect
    try {
      const p = builder.withOwner("demo").build();
      const mandate = p.mandate.text.slice(0, 80);
      console.log("");
      console.log(`  ${chalk.cyan(key)}`);
      console.log(`  ${chalk.dim(mandate)}${p.mandate.text.length > 80 ? "..." : ""}`);
      console.log(`  Risk: concurrency=${p.risk.maxConcurrency}, actionSize=${p.risk.maxActionSize}, drawdown=${p.risk.maxDrawdownPct}%`);
      console.log(`  Constraints: ${p.constraints.length} | Blacklist: ${p.instruments.blacklist.length}`);
    } catch {
      console.log(`  ${chalk.yellow(`[skipped — needs owner]`)}`);
    }
  }

  console.log("");
  console.log(chalk.dim("Use a template:"));
  console.log(chalk.dim("  policyx init --template cloud-cost"));
  console.log(chalk.dim("  policyx run --template email-triage --max-steps 5"));
  console.log("");
}
