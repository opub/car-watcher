import { readConfigFromEnv } from "../src/config.js";
import { runMonitor } from "../src/monitor.js";

interface VercelRequestLike {
  headers: Record<string, string | string[] | undefined>;
  method?: string;
}

interface VercelResponseLike {
  status: (code: number) => VercelResponseLike;
  json: (payload: unknown) => void;
}

function getHeader(req: VercelRequestLike, name: string): string | undefined {
  const value = req.headers[name.toLowerCase()];
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

function isAuthorized(req: VercelRequestLike, cronSecret?: string): boolean {
  if (!cronSecret) {
    return true;
  }
  const authHeader = getHeader(req, "authorization");
  return authHeader === `Bearer ${cronSecret}`;
}

export default async function handler(
  req: VercelRequestLike,
  res: VercelResponseLike
): Promise<void> {
  if (!isAuthorized(req, process.env.CRON_SECRET)) {
    res.status(401).json({ ok: false, error: "Unauthorized" });
    return;
  }

  try {
    const config = readConfigFromEnv(process.env);
    const result = await runMonitor(config);
    res.status(200).json({ ok: true, ...result });
  } catch (error: unknown) {
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error"
    });
  }
}
