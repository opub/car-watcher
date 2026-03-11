const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

export interface AppConfig {
  searchUrl: string;
  discordBotToken: string;
  discordChannelId: string;
  maxNotificationsPerRun: number;
  requestTimeoutMs: number;
  browserFallbackEnabled: boolean;
  browserTimeoutMs: number;
  userAgent: string;
  cronSecret?: string;
}

function parseBooleanEnv(value: string | undefined, defaultValue: boolean): boolean {
  if (!value) {
    return defaultValue;
  }
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) {
    return true;
  }
  if (["0", "false", "no", "off"].includes(normalized)) {
    return false;
  }
  throw new Error(`Invalid boolean value: ${value}`);
}

export function readConfigFromEnv(env: NodeJS.ProcessEnv): AppConfig {
  const searchUrl = env.SEARCH_URL?.trim();
  const discordBotToken = env.DISCORD_BOT_TOKEN?.trim();
  const discordChannelId = env.DISCORD_CHANNEL_ID?.trim();

  if (!searchUrl) {
    throw new Error("Missing required env var: SEARCH_URL");
  }
  if (!discordBotToken) {
    throw new Error("Missing required env var: DISCORD_BOT_TOKEN");
  }
  if (!discordChannelId) {
    throw new Error("Missing required env var: DISCORD_CHANNEL_ID");
  }

  const maxRaw = env.MAX_NOTIFICATIONS_PER_RUN?.trim();
  const maxNotificationsPerRun = Number.parseInt(maxRaw ?? "5", 10);
  if (!Number.isFinite(maxNotificationsPerRun) || maxNotificationsPerRun < 1) {
    throw new Error("MAX_NOTIFICATIONS_PER_RUN must be a positive integer");
  }

  const timeoutRaw = env.REQUEST_TIMEOUT_MS?.trim();
  const requestTimeoutMs = Number.parseInt(timeoutRaw ?? "5000", 10);
  if (!Number.isFinite(requestTimeoutMs) || requestTimeoutMs < 1000) {
    throw new Error("REQUEST_TIMEOUT_MS must be an integer >= 1000");
  }

  const browserTimeoutRaw = env.BROWSER_TIMEOUT_MS?.trim();
  const browserTimeoutMs = Number.parseInt(browserTimeoutRaw ?? "90000", 10);
  if (!Number.isFinite(browserTimeoutMs) || browserTimeoutMs < 1000) {
    throw new Error("BROWSER_TIMEOUT_MS must be an integer >= 1000");
  }

  const browserFallbackEnabled = parseBooleanEnv(env.BROWSER_FALLBACK_ENABLED, true);

  return {
    searchUrl,
    discordBotToken,
    discordChannelId,
    maxNotificationsPerRun,
    requestTimeoutMs,
    browserFallbackEnabled,
    browserTimeoutMs,
    userAgent: env.USER_AGENT?.trim() || DEFAULT_USER_AGENT,
    cronSecret: env.CRON_SECRET?.trim() || undefined
  };
}
