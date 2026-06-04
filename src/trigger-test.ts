/**
 * One-shot test trigger for github-trending-digest.
 * Run from the project root so .env is picked up automatically:
 *   npx tsx src/trigger-test.ts
 *
 * Uses the project's TRIGGER_SECRET_KEY from .env via @trigger.dev/sdk.
 */
import { configure, tasks } from "@trigger.dev/sdk/v3";
import { config } from "dotenv";

config(); // load .env

configure({ secretKey: process.env.TRIGGER_SECRET_KEY! });

console.log("Triggering github-trending-digest test run...");

// Construct a minimal scheduled task payload so the task can run on demand.
const now = new Date();
const payload = {
  scheduleId: "manual-test",
  type: "CRON",
  cron: "0 8 * * *",
  timezone: "America/New_York",
  timestamp: now,
  lastTimestamp: undefined,
  upcoming: [],
  run: { id: "test-run-" + Date.now(), isTest: true, tags: [], idempotencyKey: undefined },
};

async function main() {
  const run = await tasks.trigger("github-trending-digest", payload);
  console.log("Triggered run:", run.id);
  console.log("Watch in dev console or dashboard.");
}

main().catch(console.error);
