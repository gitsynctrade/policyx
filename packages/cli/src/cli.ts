#!/usr/bin/env node

import { Command } from "commander";
import chalk from "chalk";

const program = new Command();

program
  .name("policyx")
  .description("Policy-as-Code Agent Framework — build agents that obey")
  .version("0.1.0");

program
  .command("init")
  .description("Create a new policy configuration file")
  .option("-o, --output <path>", "Output file path", "policy.yaml")
  .option("-t, --template <name>", "Use a built-in template (cloud-cost, email-triage, ci-firefighter, momentum-trader, db-maintainer, security-auditor)")
  .action(async (opts) => {
    const { initCommand } = await import("./commands/init");
    await initCommand(opts.output, opts.template);
  });

program
  .command("validate")
  .description("Validate a policy file")
  .argument("<policy-file>", "Path to the policy JSON/YAML file")
  .action(async (file) => {
    const { validateCommand } = await import("./commands/validate");
    await validateCommand(file);
  });

program
  .command("run")
  .description("Run an agent with a policy (dry-run mode)")
  .argument("<policy-file>", "Path to the policy config file")
  .option("-n, --max-steps <n>", "Maximum number of decision steps", "10")
  .option("--interval <ms>", "Interval between steps in ms", "5000")
  .option("-t, --template <name>", "Use a built-in template instead of a file")
  .action(async (file, opts) => {
    const { runCommand } = await import("./commands/run");
    await runCommand(file, { maxSteps: Number(opts.maxSteps), intervalMs: Number(opts.interval), template: opts.template });
  });

program
  .command("replay")
  .description("Replay an agent session from a decision log")
  .argument("<log-file>", "Path to the decision log JSON file")
  .option("--since <iso-date>", "Replay decisions since this date")
  .action(async (file, opts) => {
    const { replayCommand } = await import("./commands/replay");
    await replayCommand(file, { since: opts.since });
  });

program
  .command("explain")
  .description("Given a policy and a scenario, explain what the agent would do")
  .argument("<policy-file>", "Path to the policy file (or template name)")
  .argument("<scenario>", "Scenario description")
  .action(async (file, scenario) => {
    const { explainCommand } = await import("./commands/explain");
    await explainCommand(file, scenario);
  });

program
  .command("export")
  .description("Export agent decision log to CSV, JSON, or Markdown")
  .argument("<log-file>", "Path to the decision log JSON file")
  .option("-f, --format <fmt>", "Export format: csv, json, md, summary", "md")
  .option("-o, --output <path>", "Output file (defaults to stdout)")
  .action(async (file, opts) => {
    const { exportCommand } = await import("./commands/export");
    await exportCommand(file, opts.format, opts.output);
  });

program
  .command("chat")
  .description("Chat with your agent — ask questions about past decisions")
  .argument("<policy-file>", "Path to the policy file (or template name)")
  .option("-l, --log <path>", "Path to decision log JSON")
  .option("--adapter <name>", "LLM adapter: claude, openai, openrouter, ollama", "claude")
  .option("--model <name>", "Model name for the adapter")
  .action(async (file, opts) => {
    const { chatCommand } = await import("./commands/chat");
    await chatCommand(file, opts);
  });

program
  .command("templates")
  .description("List available built-in policy templates")
  .action(async () => {
    const { templatesCommand } = await import("./commands/templates");
    await templatesCommand();
  });

program.parseAsync().catch((err) => {
  console.error(chalk.red("Fatal error:"), err.message);
  process.exit(1);
});
