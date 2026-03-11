# Cars.com -> Discord watcher (TypeScript)

Monitors a Cars.com search URL and posts new listing alerts to a Discord channel.

- Local: `pnpm dev` or `pnpm dry-run`
- Hosted: Vercel cron daily at noon EST (`0 17 * * *`, UTC-based, Hobby-compatible)

## Current behavior

- Fetches Cars.com results with a direct HTTP request first.
- Uses a short direct timeout (`REQUEST_TIMEOUT_MS`, default `5000` ms).
- Falls back to headless browser fetch when blocked/timed out (`puppeteer-core` + `@sparticuz/chromium`).
- Extracts listings primarily from rendered `spark-card` blocks.
- Ignores Cars.com broadened/recommended section after the "You've seen all..." marker.
- Applies URL-derived constraints (distance/price/mileage/year) to keep true matches only.
- De-duplicates by listing ID against recent messages in Discord channel history (last 100 messages).

## Prerequisites

- Node.js 20+
- `pnpm`
- Discord application + bot token
- Target Discord channel ID

## Setup

```bash
pnpm install
cp .env.example .env
```

Required env vars:

- `SEARCH_URL`
- `DISCORD_BOT_TOKEN`
- `DISCORD_CHANNEL_ID`

Optional env vars:

- `MAX_NOTIFICATIONS_PER_RUN` (default `5`)
- `REQUEST_TIMEOUT_MS` (default `5000`)
- `BROWSER_FALLBACK_ENABLED` (default `true`)
- `BROWSER_TIMEOUT_MS` (default `90000`)
- `PUPPETEER_EXECUTABLE_PATH` (optional explicit browser binary path)
- `CRON_SECRET` (optional bearer token for `/api/cron`)
- `USER_AGENT` (optional override)

## Discord bot setup (required)

Create app + bot in the [Discord Developer Portal](https://discord.com/developers/applications), then invite the bot to your server using `bot` scope.

Minimum channel permissions:

- `View Channels`
- `Read Message History`
- `Send Messages`
- `Embed Links`

If using threads/forum channels, also grant:

- `Send Messages in Threads`

## Run locally

Dry run (no Discord reads/writes):

```bash
pnpm dry-run
```

Dry run still fetches/parses listings, logs progress, and prints listing objects to the console.

Live run (reads channel history + posts alerts):

```bash
pnpm dev
```

## Deploy to Vercel

`vercel.json` schedules `/api/cron` once per day at noon EST (`17:00` UTC) for Vercel Hobby limits.

1. Push this repository to GitHub.
2. Import the repo in Vercel.
3. Add env vars from `.env` to Vercel (Production).
4. Deploy.
5. If using `CRON_SECRET`, call `/api/cron` with `Authorization: Bearer <CRON_SECRET>`.

## Troubleshooting

- `Discord API error 403 Missing Access`: bot token is valid but bot cannot access `DISCORD_CHANNEL_ID`. Verify bot is actually in the server and has channel permissions.
- `spawn ENOEXEC` during browser fallback: set `PUPPETEER_EXECUTABLE_PATH` to a valid local Chrome/Chromium binary.
- Zero or extra matches: Cars.com markup may have changed; adjust extraction logic in `src/cars.ts`.
