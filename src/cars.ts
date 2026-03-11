import { CarListing } from "./types.js";
import { access } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";

export interface FetchCarsListingsOptions {
  timeoutMs: number;
  browserFallbackEnabled: boolean;
  browserTimeoutMs: number;
  logger?: (message: string) => void;
}

interface SearchConstraints {
  maxDistanceMiles?: number;
  minPrice?: number;
  maxPrice?: number;
  maxMileage?: number;
  minYear?: number;
  maxYear?: number;
}

function walkJson(value: unknown, visit: (node: Record<string, unknown>) => void): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      walkJson(item, visit);
    }
    return;
  }

  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    visit(obj);
    for (const child of Object.values(obj)) {
      walkJson(child, visit);
    }
  }
}

function toAbsoluteCarsUrl(raw: string): string {
  if (raw.startsWith("http://") || raw.startsWith("https://")) {
    return raw;
  }
  if (raw.startsWith("/")) {
    return `https://www.cars.com${raw}`;
  }
  return `https://www.cars.com/${raw}`;
}

function toNumber(input: unknown): number | undefined {
  if (typeof input === "number" && Number.isFinite(input)) {
    return input;
  }
  if (typeof input === "string") {
    const sanitized = input.replace(/[^0-9.]/g, "");
    if (!sanitized) {
      return undefined;
    }
    const parsed = Number.parseFloat(sanitized);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  if (input && typeof input === "object") {
    const maybeValue = (input as Record<string, unknown>).value;
    return toNumber(maybeValue);
  }
  return undefined;
}

function extractListingId(url: string): string {
  const detailMatch = url.match(/\/vehicledetail\/([a-zA-Z0-9-]+)/);
  if (detailMatch?.[1]) {
    return detailMatch[1];
  }
  const idQuery = url.match(/[?&](listing_id|stock_type_id|vehicle_id)=([a-zA-Z0-9-]+)/);
  if (idQuery?.[2]) {
    return idQuery[2];
  }
  return Buffer.from(url).toString("base64url");
}

function getString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function extractAttr(tag: string, attrName: string): string | undefined {
  const regex = new RegExp(`${attrName}="([^"]*)"`, "i");
  const match = tag.match(regex);
  if (!match?.[1]) {
    return undefined;
  }
  return decodeHtmlEntities(match[1]);
}

function findPrimaryResultsBoundary(html: string): number | undefined {
  const candidates = [
    html.indexOf("You've seen all"),
    html.indexOf("You&#39;ve seen all"),
    html.indexOf("cars available within")
  ].filter((index) => index >= 0);

  if (candidates.length === 0) {
    return undefined;
  }
  return Math.min(...candidates);
}

function parseSparkCardListings(html: string, logger?: (message: string) => void): CarListing[] {
  const listings = new Map<string, CarListing>();
  const cardRegex = /<spark-card\b[\s\S]*?<\/spark-card>/gi;
  const primaryBoundary = findPrimaryResultsBoundary(html);
  if (typeof primaryBoundary === "number") {
    logger?.("Detected Cars.com 'broadened results' marker; ignoring cards after primary results");
  }

  let match = cardRegex.exec(html);
  while (match) {
    const card = match[0];
    if (typeof primaryBoundary === "number" && match.index >= primaryBoundary) {
      break;
    }

    const openTagMatch = card.match(/<spark-card\b[^>]*>/i);
    const openTag = openTagMatch?.[0];
    if (!openTag) {
      match = cardRegex.exec(html);
      continue;
    }

    const detailsRaw = extractAttr(openTag, "data-vehicle-details");
    const listingIdFromAttr = extractAttr(openTag, "data-listing-id");
    const cardLinkRaw = extractAttr(card, "card-link");
    const url = cardLinkRaw ? toAbsoluteCarsUrl(cardLinkRaw) : undefined;
    if (!url || !url.includes("/vehicledetail/")) {
      match = cardRegex.exec(html);
      continue;
    }

    let details: Record<string, unknown> | undefined;
    if (detailsRaw) {
      try {
        details = JSON.parse(detailsRaw) as Record<string, unknown>;
      } catch {
        details = undefined;
      }
    }

    const textCard = decodeHtmlEntities(card).replace(/\s+/g, " ");
    const distanceMatch = textCard.match(/\((\d+(?:\.\d+)?)\s*mi\)/i);
    const locationMatch = textCard.match(/([A-Za-z.'\-\s]+,\s*[A-Z]{2})\s*\(\d+(?:\.\d+)?\s*mi\)/);
    const imageAlt = extractAttr(card, "alt");
    const detailsTitle = [
      getString(details?.year),
      getString(details?.make),
      getString(details?.model),
      getString(details?.trim)
    ]
      .filter(Boolean)
      .join(" ");

    const listingId = listingIdFromAttr || extractListingId(url);
    const title = imageAlt || detailsTitle || `Listing ${listingId}`;
    listings.set(listingId, {
      id: listingId,
      title,
      url,
      year: toNumber(details?.year),
      price: toNumber(details?.price),
      mileage: toNumber(details?.mileage),
      distanceMiles: toNumber(distanceMatch?.[1]),
      dealerName: undefined,
      location: locationMatch?.[1]?.trim(),
      imageUrl: getString(details?.primaryThumbnail)
    });

    match = cardRegex.exec(html);
  }

  return [...listings.values()];
}

function listingFromNode(node: Record<string, unknown>): CarListing | undefined {
  const rawUrl =
    getString(node.url) ||
    getString(node["canonical_url"]) ||
    getString(node["vehicle_url"]) ||
    getString(node["listing_url"]);

  if (!rawUrl) {
    return undefined;
  }

  const url = toAbsoluteCarsUrl(rawUrl);
  if (!url.includes("cars.com") || !url.includes("/vehicledetail/")) {
    return undefined;
  }

  const offers = (node.offers ?? node["price_data"]) as Record<string, unknown> | undefined;
  const mileage =
    toNumber(node["mileageFromOdometer"]) ||
    toNumber(node.mileage) ||
    toNumber(node["miles_from_odometer"]) ||
    toNumber(node["miles"]);

  const seller = node.seller as Record<string, unknown> | undefined;
  const address = node.address as Record<string, unknown> | undefined;
  const location =
    getString(node["location"]) ||
    getString(node["dealer_location"]) ||
    [getString(address?.addressLocality), getString(address?.addressRegion)]
      .filter(Boolean)
      .join(", ") ||
    undefined;

  const title =
    getString(node.name) ||
    getString(node["title"]) ||
    getString(node["vehicle_name"]) ||
    getString(node["listing_name"]);
  if (!title) {
    return undefined;
  }

  return {
    id: extractListingId(url),
    title,
    url,
    year: toNumber(node["vehicleModelDate"]) || toNumber(node["modelDate"]) || toNumber(node["year"]),
    price: toNumber(offers?.price) || toNumber(node.price) || toNumber(node["list_price"]),
    mileage,
    distanceMiles: toNumber(node["distance"]) || toNumber(node["distance_from_origin"]),
    dealerName: getString(seller?.name) || getString(node["dealer_name"]),
    location,
    imageUrl: getString(node.image)
  };
}

function extractJsonLdBlocks(html: string): string[] {
  const blocks: string[] = [];
  const regex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null = regex.exec(html);
  while (match) {
    if (match[1]?.trim()) {
      blocks.push(match[1].trim());
    }
    match = regex.exec(html);
  }
  return blocks;
}

function extractNextDataBlock(html: string): string | undefined {
  const match = html.match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  return match?.[1]?.trim();
}

function parseListingsFromJson(value: unknown): CarListing[] {
  const listings = new Map<string, CarListing>();
  walkJson(value, (node) => {
    const listing = listingFromNode(node);
    if (listing) {
      listings.set(listing.id, listing);
    }
  });
  return [...listings.values()];
}

function parseNumberParam(params: URLSearchParams, key: string): number | undefined {
  const raw = params.get(key);
  if (!raw) {
    return undefined;
  }
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseSearchConstraints(searchUrl: string): SearchConstraints {
  try {
    const params = new URL(searchUrl).searchParams;
    return {
      maxDistanceMiles: parseNumberParam(params, "maximum_distance"),
      minPrice: parseNumberParam(params, "list_price_min"),
      maxPrice: parseNumberParam(params, "list_price_max"),
      maxMileage: parseNumberParam(params, "mileage_max"),
      minYear: parseNumberParam(params, "year_min"),
      maxYear: parseNumberParam(params, "year_max")
    };
  } catch {
    return {};
  }
}

function applySearchConstraints(
  listings: CarListing[],
  searchUrl: string,
  logger?: (message: string) => void
): CarListing[] {
  const constraints = parseSearchConstraints(searchUrl);
  const removedByRule: Record<string, number> = {};

  const filtered = listings.filter((listing) => {
    if (
      typeof constraints.maxDistanceMiles === "number" &&
      typeof listing.distanceMiles === "number" &&
      listing.distanceMiles > constraints.maxDistanceMiles
    ) {
      removedByRule.distance = (removedByRule.distance ?? 0) + 1;
      return false;
    }
    if (
      typeof constraints.minPrice === "number" &&
      typeof listing.price === "number" &&
      listing.price < constraints.minPrice
    ) {
      removedByRule.minPrice = (removedByRule.minPrice ?? 0) + 1;
      return false;
    }
    if (
      typeof constraints.maxPrice === "number" &&
      typeof listing.price === "number" &&
      listing.price > constraints.maxPrice
    ) {
      removedByRule.maxPrice = (removedByRule.maxPrice ?? 0) + 1;
      return false;
    }
    if (
      typeof constraints.maxMileage === "number" &&
      typeof listing.mileage === "number" &&
      listing.mileage > constraints.maxMileage
    ) {
      removedByRule.maxMileage = (removedByRule.maxMileage ?? 0) + 1;
      return false;
    }
    if (
      typeof constraints.minYear === "number" &&
      typeof listing.year === "number" &&
      listing.year < constraints.minYear
    ) {
      removedByRule.minYear = (removedByRule.minYear ?? 0) + 1;
      return false;
    }
    if (
      typeof constraints.maxYear === "number" &&
      typeof listing.year === "number" &&
      listing.year > constraints.maxYear
    ) {
      removedByRule.maxYear = (removedByRule.maxYear ?? 0) + 1;
      return false;
    }
    return true;
  });

  const removed = listings.length - filtered.length;
  if (removed > 0) {
    const reasonSummary = Object.entries(removedByRule)
      .map(([name, count]) => `${name}=${count}`)
      .join(", ");
    logger?.(`Applied URL filters: removed ${removed} listing(s) (${reasonSummary})`);
  } else {
    logger?.("Applied URL filters: no listings removed");
  }
  return filtered;
}

function parseListingsFromHtml(html: string, searchUrl: string, logger?: (message: string) => void): CarListing[] {
  const sparkListings = parseSparkCardListings(html, logger);
  if (sparkListings.length > 0) {
    logger?.(`Parsed ${sparkListings.length} listing(s) from spark-card HTML`);
    return applySearchConstraints(sparkListings, searchUrl, logger);
  }

  const allListings = new Map<string, CarListing>();
  const jsonLdBlocks = extractJsonLdBlocks(html);
  logger?.(`Found ${jsonLdBlocks.length} JSON-LD blocks`);
  for (const block of jsonLdBlocks) {
    try {
      const parsed = JSON.parse(block) as unknown;
      for (const listing of parseListingsFromJson(parsed)) {
        allListings.set(listing.id, listing);
      }
    } catch {
      // Ignore malformed JSON-LD and continue.
    }
  }

  if (allListings.size === 0) {
    logger?.("No listings from JSON-LD, trying __NEXT_DATA__ fallback");
    const nextData = extractNextDataBlock(html);
    if (nextData) {
      try {
        const parsed = JSON.parse(nextData) as unknown;
        for (const listing of parseListingsFromJson(parsed)) {
          allListings.set(listing.id, listing);
        }
      } catch {
        // Ignore malformed block and continue with whatever we have.
      }
    }
  }

  return applySearchConstraints([...allListings.values()], searchUrl, logger);
}

async function fetchHtmlWithHttp(searchUrl: string, userAgent: string, timeoutMs: number, logger?: (message: string) => void): Promise<string> {
  logger?.(`Starting Cars.com request (timeout=${timeoutMs}ms)`);
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(searchUrl, {
      headers: {
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "en-US,en;q=0.9",
        "user-agent": userAgent
      },
      signal: controller.signal
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(`Cars.com request timed out after ${timeoutMs}ms`);
    }
    throw error;
  } finally {
    clearTimeout(timeoutHandle);
  }

  if (!response.ok) {
    throw new Error(`Cars.com request failed: ${response.status} ${response.statusText}`);
  }
  logger?.(`Cars.com request succeeded (${response.status})`);
  return response.text();
}

async function fetchHtmlWithBrowser(searchUrl: string, userAgent: string, timeoutMs: number, logger?: (message: string) => void): Promise<string> {
  logger?.(`Starting browser fallback request (timeout=${timeoutMs}ms)`);

  const chromiumModule = await import("@sparticuz/chromium");
  const puppeteerModule = await import("puppeteer-core");
  const chromium = chromiumModule.default;
  const puppeteer = puppeteerModule.default;

  const executablePathFromEnv = process.env.PUPPETEER_EXECUTABLE_PATH?.trim();
  async function canExecute(path: string): Promise<boolean> {
    try {
      await access(path, fsConstants.X_OK);
      return true;
    } catch {
      return false;
    }
  }

  async function resolveLocalExecutablePath(): Promise<string | undefined> {
    const candidates =
      process.platform === "darwin"
        ? [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
            "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
          ]
        : [
            "/usr/bin/google-chrome-stable",
            "/usr/bin/google-chrome",
            "/opt/google/chrome/chrome",
            "/usr/bin/chromium-browser",
            "/usr/bin/chromium",
            "/snap/bin/chromium"
          ];

    for (const candidate of candidates) {
      if (await canExecute(candidate)) {
        return candidate;
      }
    }
    return undefined;
  }

  const localExecutablePath = await resolveLocalExecutablePath();
  let executablePath: string | undefined;
  let launchArgs: string[] = [];

  if (executablePathFromEnv) {
    if (!(await canExecute(executablePathFromEnv))) {
      throw new Error(
        `PUPPETEER_EXECUTABLE_PATH is not executable: ${executablePathFromEnv}`
      );
    }
    executablePath = executablePathFromEnv;
    logger?.(`Using browser executable from PUPPETEER_EXECUTABLE_PATH`);
  } else if (localExecutablePath) {
    executablePath = localExecutablePath;
    logger?.(`Using local browser executable at ${localExecutablePath}`);
  } else {
    executablePath = await chromium.executablePath();
    launchArgs = chromium.args;
    logger?.("Using @sparticuz/chromium executable");
  }

  if (!executablePath) {
    throw new Error(
      "Could not resolve browser executable for fallback. Set PUPPETEER_EXECUTABLE_PATH to your Chrome/Chromium binary."
    );
  }

  const browser = await puppeteer.launch({
    args: launchArgs,
    executablePath,
    headless: true
  });

  try {
    const page = await browser.newPage();
    await page.setUserAgent(userAgent);
    await page.setExtraHTTPHeaders({
      "accept-language": "en-US,en;q=0.9"
    });
    await page.setViewport({ width: 1440, height: 1024 });
    await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    await page.waitForSelector("spark-card[data-listing-id]", {
      timeout: Math.min(timeoutMs, 20_000)
    });
    const html = await page.content();
    logger?.("Browser fallback request succeeded");
    return html;
  } finally {
    await browser.close();
  }
}

export async function fetchCarsListings(
  searchUrl: string,
  userAgent: string,
  options: FetchCarsListingsOptions
): Promise<CarListing[]> {
  const { timeoutMs, browserFallbackEnabled, browserTimeoutMs, logger } = options;

  let html: string | undefined;
  try {
    html = await fetchHtmlWithHttp(searchUrl, userAgent, timeoutMs, logger);
  } catch (error) {
    if (!browserFallbackEnabled) {
      throw error;
    }
    logger?.(`Direct request failed (${error instanceof Error ? error.message : "unknown error"}), using browser fallback`);
    html = await fetchHtmlWithBrowser(searchUrl, userAgent, browserTimeoutMs, logger);
  }

  let listings = parseListingsFromHtml(html, searchUrl, logger);
  if (listings.length === 0 && browserFallbackEnabled) {
    logger?.("No listings parsed from direct response, retrying extraction with browser fallback");
    const browserHtml = await fetchHtmlWithBrowser(searchUrl, userAgent, browserTimeoutMs, logger);
    listings = parseListingsFromHtml(browserHtml, searchUrl, logger);
  }

  logger?.(`Extracted ${listings.length} total listing(s)`);
  return listings;
}
