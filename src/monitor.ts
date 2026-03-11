import { AppConfig } from "./config.js";
import { fetchCarsListings } from "./cars.js";
import { getRecentlyPostedListingIds, postListingToDiscord } from "./discord.js";
import { MonitorResult } from "./types.js";

export interface RunMonitorOptions {
  dryRun?: boolean;
  logger?: (message: string) => void;
}

export async function runMonitor(
  config: AppConfig,
  options: RunMonitorOptions = {}
): Promise<MonitorResult> {
  const logger = options.logger;
  const dryRun = Boolean(options.dryRun);
  logger?.(`Mode: ${dryRun ? "dry-run" : "live"}`);
  logger?.(`Search URL: ${config.searchUrl}`);

  const listings = await fetchCarsListings(config.searchUrl, config.userAgent, {
    timeoutMs: config.requestTimeoutMs,
    browserFallbackEnabled: config.browserFallbackEnabled,
    browserTimeoutMs: config.browserTimeoutMs,
    logger
  });
  logger?.(`Fetched ${listings.length} listing(s) from Cars.com`);

  let existingIds = new Set<string>();
  if (!dryRun) {
    logger?.("Loading recent listing IDs from Discord channel history");
    existingIds = await getRecentlyPostedListingIds(config.discordBotToken, config.discordChannelId);
    logger?.(`Loaded ${existingIds.size} known listing ID(s) from Discord`);
  } else {
    logger?.("Skipping Discord history lookup in dry-run mode");
  }

  const newListings = listings.filter((listing) => !existingIds.has(listing.id));
  logger?.(`Detected ${newListings.length} new listing(s)`);
  const selected = dryRun ? newListings : newListings.slice(0, config.maxNotificationsPerRun);
  logger?.(
    dryRun
      ? `Dry-run will report all ${selected.length} new listing(s) and send none`
      : `Will notify up to ${config.maxNotificationsPerRun}; sending ${selected.length} listing(s)`
  );

  if (!dryRun) {
    for (const listing of selected) {
      logger?.(`Posting listing ${listing.id} -> Discord`);
      await postListingToDiscord(config.discordBotToken, config.discordChannelId, listing);
    }
    logger?.(`Posted ${selected.length} listing(s) to Discord`);
  }

  return {
    checkedAt: new Date().toISOString(),
    totalListings: listings.length,
    totalNewDetected: newListings.length,
    comparedAgainstDiscord: !dryRun,
    newListings: selected,
    notifiedCount: selected.length
  };
}
