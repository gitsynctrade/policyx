import chalk from "chalk";
import { readFileSync, writeFileSync } from "node:fs";
import { exportToCsv, exportToJson, exportToMarkdown, exportSummary } from "@policyx/core";
import type { AgentMemory } from "@policyx/core";

export async function exportCommand(
  filePath: string,
  format: string,
  output?: string,
): Promise<void> {
  let log: AgentMemory;
  try {
    const raw = readFileSync(filePath, "utf-8");
    log = JSON.parse(raw) as AgentMemory;
  } catch (err) {
    console.error(chalk.red(`✗ Failed to read decision log: ${(err as Error).message}`));
    process.exit(1);
  }

  let result: string;
  let ext: string;

  switch (format) {
    case "csv":
      result = exportToCsv(log);
      ext = ".csv";
      break;
    case "json":
      result = exportToJson(log);
      ext = ".json";
      break;
    case "md":
    case "markdown":
      result = exportToMarkdown(log);
      ext = ".md";
      break;
    case "summary":
      result = exportSummary(log);
      ext = ".txt";
      break;
    default:
      console.error(chalk.red(`Unknown format: ${format}. Use: csv, json, md, summary`));
      process.exit(1);
  }

  if (output) {
    writeFileSync(output, result, "utf-8");
    console.log(chalk.green(`✓ Exported to: ${output}`));
    console.log(chalk.dim(`  Format: ${format} | ${result.length} bytes`));
  } else {
    console.log(result);
  }
}
