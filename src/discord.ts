import { CarListing } from "./types.js";

const DISCORD_API_BASE = "https://discord.com/api/v10";

interface DiscordMessage {
  content?: string;
  embeds?: Array<{
    url?: string;
    description?: string;
  }>;
}

function extractListingIdFromText(text: string): string[] {
  const matches = text.matchAll(/cars\.com\/vehicledetail\/([a-zA-Z0-9-]+)/gi);
  return [...matches].map((match) => match[1]).filter((v): v is string => Boolean(v));
}

async function discordRequest<T>(
  token: string,
  path: string,
  init?: RequestInit
): Promise<T> {
  const response = await fetch(`${DISCORD_API_BASE}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      authorization: `Bot ${token}`,
      ...(init?.headers ?? {})
    }
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(
      `Discord API error (${response.status} ${response.statusText}) on ${path}: ${body}`
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export async function getRecentlyPostedListingIds(
  botToken: string,
  channelId: string
): Promise<Set<string>> {
  const messages = await discordRequest<DiscordMessage[]>(
    botToken,
    `/channels/${channelId}/messages?limit=100`,
    { method: "GET" }
  );

  const seen = new Set<string>();
  for (const message of messages) {
    if (message.content) {
      for (const id of extractListingIdFromText(message.content)) {
        seen.add(id);
      }
    }
    for (const embed of message.embeds ?? []) {
      if (embed.url) {
        for (const id of extractListingIdFromText(embed.url)) {
          seen.add(id);
        }
      }
      if (embed.description) {
        for (const id of extractListingIdFromText(embed.description)) {
          seen.add(id);
        }
      }
    }
  }
  return seen;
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

export async function postListingToDiscord(
  botToken: string,
  channelId: string,
  listing: CarListing
): Promise<void> {
  const payload = {
    content: `New car found: ${listing.url}`,
    embeds: [
      {
        title: listing.title,
        url: listing.url,
        description: [
          `**Price:** ${formatPrice(listing.price)}`,
          `**Mileage:** ${formatMileage(listing.mileage)}`,
          listing.dealerName ? `**Dealer:** ${listing.dealerName}` : undefined,
          listing.location ? `**Location:** ${listing.location}` : undefined
        ]
          .filter(Boolean)
          .join("\n"),
        thumbnail: listing.imageUrl ? { url: listing.imageUrl } : undefined
      }
    ]
  };

  await discordRequest(botToken, `/channels/${channelId}/messages`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}
