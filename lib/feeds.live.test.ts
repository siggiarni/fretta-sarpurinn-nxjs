/**
 * Live check against the real feeds, run with `npm run test:feeds`.
 * Not part of `npm test`: it needs the internet and fails when a site is down
 * or blocks the request, which says nothing about the code.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheLife: () => {} }));

import { feeds } from "./feeds";
import { fetchFeed } from "./rss";

describe("live feeds", () => {
  it.each(feeds.map((feed) => [feed.name, feed] as const))(
    "%s responds with recent articles",
    async (_name, feed) => {
      const articles = await fetchFeed(feed);

      expect(articles.length).toBeGreaterThan(0);
      for (const article of articles) {
        expect(article.link).toMatch(/^https?:\/\//);
        expect(article.title).not.toBe("");
      }

      // A feed whose newest article is months old has probably been
      // abandoned, like Veðurstofan's old feed.
      const newest = articles.find((a) => a.date)?.date;
      expect(newest, "no dated articles").toBeDefined();
      const ageDays = (Date.now() - Date.parse(newest!)) / 86_400_000;
      expect(ageDays, `newest article is from ${newest}`).toBeLessThan(60);
    },
    // Two tries of 10 s each plus the 1 s pause between them.
    30_000,
  );
});
