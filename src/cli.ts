import "dotenv/config";

import { readConfigFromEnv } from "./config.js";
import { runMonitor } from "./monitor.js";
import { CarListing } from "./types.js";

function parseArgs(argv: string[]): { dryRun: boolean } {
  return {
    dryRun: argv.includes("--dry-run")
  };
}

function timestamp(): string {
  return new Date().toISOString();
}

function logStep(message: string): void {
  console.log(`[${timestamp()}] ${message}`);
}

function formatPrice(price: number | undefined): string {
  if (typeof price !== "number") {
    return "N/A";
  }
  return `$${Math.round(price).toLocaleString("en-US")}`;
}

function formatMileage(mileage: number | undefined): string {
  if (typeof mileage !== "number") {
    return "N/A";
  }
  return `${Math.round(mileage).toLocaleString("en-US")} mi`;
}

function formatDistance(distanceMiles: number | undefined): string {
  if (typeof distanceMiles !== "number") {
    return "N/A";
  }
  return `${distanceMiles.toLocaleString("en-US")} mi away`;
}

function printListings(label: string, listings: CarListing[], limit = 25): void {
  if (listings.length === 0) {
    logStep(`${label}: none`);
    return;
  }

  const capped = listings.slice(0, limit);
  logStep(`${label}: showing ${capped.length}/${listings.length}`);
  for (const listing of capped) {
    console.log(JSON.stringify(listing, null, 2));
  }
  if (listings.length > limit) {
    logStep(`${label}: truncated ${listings.length - limit} additional listing(s)`);
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const config = readConfigFromEnv(process.env);
  logStep(`Starting monitor (${args.dryRun ? "dry-run" : "live"})`);
  logStep(`Using timeout ${config.requestTimeoutMs}ms`);

  const heartbeat = setInterval(() => {
    logStep("Run still in progress...");
  }, 10_000);

  let result: Awaited<ReturnType<typeof runMonitor>>;
  try {
    result = await runMonitor(config, {
      dryRun: args.dryRun,
      logger: (message) => logStep(message)
    });
  } finally {
    clearInterval(heartbeat);
  }

  const mode = args.dryRun ? "DRY RUN" : "LIVE";
  logStep(`[${mode}] checkedAt=${result.checkedAt}`);
  logStep(`[${mode}] totalListings=${result.totalListings}`);
  logStep(`[${mode}] comparedAgainstDiscord=${result.comparedAgainstDiscord}`);
  logStep(`[${mode}] totalNewDetected=${result.totalNewDetected}`);
  logStep(`[${mode}] notified=${result.notifiedCount}`);

  if (result.newListings.length > 0) {
    printListings(`[${mode}] new listings`, result.newListings);
  } else {
    logStep(`[${mode}] No new listings found`);
  }
}

main().catch((error: unknown) => {
  logStep("Monitor failed");
  console.error("Monitor failed:", error);
  process.exitCode = 1;
});
