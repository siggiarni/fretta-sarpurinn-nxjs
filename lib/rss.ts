import Parser from "rss-parser";
import { cacheLife } from "next/cache";
import { feeds, type Feed } from "./feeds";

export type Article = {
  title: string;
  link: string;
  source: string;
  slug: string;
  /** Language of the article, if it differs from the page (Icelandic). */
  lang?: string;
  date: string | null;
};

/** Refresh the feeds in the background when the cached list is older than this. */
const REVALIDATE_SECONDS = 240;
/**
 * Same, but when a feed had a temporary failure: refresh sooner so its articles
 * return quickly. Every feed is refetched, so lasting failures (4xx, not a
 * feed) don't use this; they would keep polling all the sites this often.
 */
const REVALIDATE_AFTER_TRANSIENT_FAILURE_SECONDS = 120;
/**
 * Never serve a list older than this: the next visitor waits for fresh feeds
 * instead, so opening the site shows the latest news without a reload. Must be
 * longer than REVALIDATE_SECONDS.
 */
const EXPIRE_SECONDS = 300;
/**
 * Newest articles taken from each feed. There is no overall cap, so every
 * source always appears and the page holds at most feeds × this many items.
 */
const MAX_PER_FEED = 10;
/** Give up on a feed that hasn't answered in time, so one slow site can't stall the page. */
const FEED_TIMEOUT_MS = 10_000;
/** Total tries per feed: one retry after a server error (5xx), timeout or network failure. */
const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 1_000;

/**
 * Identify the app to feed servers instead of sending Node's generic default,
 * which bot filters tend to block.
 */
const USER_AGENT =
  "FrettaSarpurinn/1.0 (+https://github.com/siggiarni/fretta-sarpurinn-nxjs)";

const parser = new Parser();

const byNewest = (a: Article, b: Article) => (b.date ?? "").localeCompare(a.date ?? "");

/**
 * Resolve a feed item's link against the feed URL (so relative links work)
 * and accept only http(s) links. Returns null for anything else.
 */
function safeLink(link: string | undefined, base: string): string | null {
  if (!link) return null;
  try {
    const url = new URL(link.trim(), base);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** Keep the first article for each link; input order decides which one wins. */
function uniqueByLink(articles: Article[]): Article[] {
  const seen = new Set<string>();
  return articles.filter((a) => !seen.has(a.link) && seen.add(a.link));
}

/** A failure likely to pass by itself: a server error (5xx), timeout or network failure. */
class TransientFeedError extends Error {}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Download a feed's text, retrying once on a server error (5xx), timeout or
 * network failure, including one that happens while the body downloads — the
 * kind of blip a busy host recovers from. Each attempt has its own timeout
 * covering both the headers and the body. Client errors (4xx) are returned
 * as-is, since retrying won't change them. Throws a TransientFeedError if the
 * last attempt times out or hits a network failure.
 */
async function fetchFeedText(url: string): Promise<{ status: number; ok: boolean; text: string }> {
  for (let attempt = 1; ; attempt++) {
    const isLastAttempt = attempt >= MAX_ATTEMPTS;
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.8",
        },
        signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
      });
      if (res.status >= 500 && !isLastAttempt) {
        await res.body?.cancel();
      } else {
        return { status: res.status, ok: res.ok, text: await res.text() };
      }
    } catch (err) {
      if (isLastAttempt) throw new TransientFeedError(`${url}: ${err}`, { cause: err });
    }
    await sleep(RETRY_DELAY_MS);
  }
}

/** Exported for the live feed check (lib/feeds.live.test.ts). */
export async function fetchFeed(feed: Feed): Promise<Article[]> {
  const { ok, status, text } = await fetchFeedText(feed.url);
  if (!ok) {
    const message = `${feed.name}: HTTP ${status}`;
    throw status >= 500 ? new TransientFeedError(message) : new Error(message);
  }
  const parsed = await parser.parseString(text);

  const articles: Article[] = [];
  for (const item of parsed.items) {
    const link = safeLink(item.link, feed.url);
    if (!link) continue;
    articles.push({
      // Usually a string, but the parser returns an object for an empty
      // title with attributes, like <title lang="is"></title>.
      title: (typeof item.title === "string" ? item.title.trim() : "") || link,
      link,
      source: feed.name,
      slug: feed.slug,
      ...(feed.lang && { lang: feed.lang }),
      date: item.isoDate ?? null,
    });
  }

  return uniqueByLink(articles.sort(byNewest)).slice(0, MAX_PER_FEED);
}

export type ArticleList = {
  articles: Article[];
  /** Names of the feeds that couldn't be loaded. */
  failed: string[];
  /** When the feeds were fetched (ms since epoch). */
  fetchedAt: number;
  /** Seconds after fetchedAt until the list should be refreshed in the background. */
  revalidate: number;
  /** Seconds after fetchedAt until the list must not be shown any more. */
  expire: number;
};

export async function getArticles(): Promise<ArticleList> {
  // "remote" shares the list between Vercel's server instances; plain
  // "use cache" is per instance, so most visits would refetch every feed.
  "use cache: remote";
  // Taken before fetching, so the list's age is never underestimated.
  const fetchedAt = Date.now();
  const results = await Promise.allSettled(feeds.map(fetchFeed));

  const articles: Article[] = [];
  const failed: string[] = [];
  let hasTransientFailure = false;

  results.forEach((result, i) => {
    if (result.status === "fulfilled") {
      articles.push(...result.value);
    } else {
      console.error(`Failed to load feed ${feeds[i].name}:`, result.reason);
      failed.push(feeds[i].name);
      if (result.reason instanceof TransientFeedError) hasTransientFailure = true;
    }
  });

  const revalidate = hasTransientFailure
    ? REVALIDATE_AFTER_TRANSIENT_FAILURE_SECONDS
    : REVALIDATE_SECONDS;
  cacheLife({ revalidate, expire: EXPIRE_SECONDS });

  // Drop links shared across feeds (keeping the newest copy) so each story
  // shows once and list keys stay unique.
  return {
    articles: uniqueByLink(articles.sort(byNewest)),
    failed,
    fetchedAt,
    revalidate,
    expire: EXPIRE_SECONDS,
  };
}
