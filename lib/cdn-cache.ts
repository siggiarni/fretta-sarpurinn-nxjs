import type { ArticleList } from "./rss";

/**
 * Cache-Control value for Vercel's CDN, so it can answer visits without running
 * the function. Counts the time the list has already spent in the data cache:
 * the copy in the CDN goes stale and expires when the list itself does, and a
 * visitor never gets a list older than its `expire`.
 */
export function cdnCacheControl(
  { fetchedAt, revalidate, expire }: Pick<ArticleList, "fetchedAt" | "revalidate" | "expire">,
  now: number,
): string {
  const age = Math.ceil((now - fetchedAt) / 1000);
  const left = expire - age;
  if (left <= 0) return "no-store";
  // At least 1 s, so a burst of visits during a refresh is still served by the CDN.
  const fresh = Math.min(left, Math.max(1, revalidate - age));
  return `max-age=${fresh}, stale-while-revalidate=${left - fresh}`;
}
