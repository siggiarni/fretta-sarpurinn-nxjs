import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Feed } from "./feeds";

// The feed list each test uses, swapped in place of the real one.
const mock = vi.hoisted(() => ({ feeds: [] as Feed[] }));
vi.mock("./feeds", () => ({ feeds: mock.feeds }));
// cacheLife only works inside a Next.js render; here it only records its calls.
const cacheLife = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ cacheLife }));

import { getArticles } from "./rss";

type Item = { title?: string; link?: string; date?: string };

/** Builds an RSS document. Items without a date get no <pubDate>. */
function rss(items: Item[]): string {
  const xml = items
    .map(
      (i) =>
        "<item>" +
        (i.title !== undefined ? `<title>${i.title}</title>` : "") +
        (i.link !== undefined ? `<link>${i.link}</link>` : "") +
        (i.date ? `<pubDate>${new Date(i.date).toUTCString()}</pubDate>` : "") +
        "</item>",
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>T</title>${xml}</channel></rss>`;
}

const ok = (body: string) => new Response(body, { status: 200 });
const status = (code: number) => new Response("error", { status: code });
const timeout = () => Promise.reject(new DOMException("timed out", "TimeoutError"));

/** A 200 response whose body fails while being read, after the headers arrived. */
const brokenBody = (err: Error) =>
  new Response(new ReadableStream({ start: (controller) => controller.error(err) }), { status: 200 });

type Handler = () => Response | Promise<Response>;

/**
 * Replaces fetch with fake responses per URL. Each URL takes a list of
 * handlers, one per request; the last one repeats.
 */
function serve(routes: Record<string, Handler[]>) {
  const calls: Record<string, number> = {};
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const url = String(input);
    const handlers = routes[url];
    if (!handlers) throw new Error(`Unexpected fetch: ${url}`);
    const n = (calls[url] = (calls[url] ?? 0) + 1);
    return handlers[Math.min(n, handlers.length) - 1]();
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, calls };
}

function setFeeds(...list: Feed[]) {
  mock.feeds.splice(0, mock.feeds.length, ...list);
}

const feedA: Feed = { name: "Feed A", url: "https://a.example/rss", slug: "a" };
const feedB: Feed = { name: "Feed B", url: "https://b.example/rss", slug: "b" };

/** Runs getArticles while skipping the real delay before a retry. */
async function load() {
  const result = getArticles();
  await vi.runAllTimersAsync();
  return result;
}

beforeEach(() => {
  cacheLife.mockClear();
  vi.useFakeTimers();
  // Failed feeds are logged; keep the test output clean.
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("articles", () => {
  it("maps feed items to articles with source, slug and ISO date", async () => {
    setFeeds(feedA);
    serve({
      [feedA.url]: [
        () => ok(rss([{ title: " Fyrirsögn ", link: "https://a.example/1", date: "2026-12-01T10:00:00Z" }])),
      ],
    });

    const { articles, failed } = await load();

    expect(failed).toEqual([]);
    expect(articles).toEqual([
      {
        title: "Fyrirsögn",
        link: "https://a.example/1",
        source: "Feed A",
        slug: "a",
        date: "2026-12-01T10:00:00.000Z",
      },
    ]);
  });

  it("merges all feeds, newest first, with undated articles last", async () => {
    setFeeds(feedA, feedB);
    serve({
      [feedA.url]: [
        () =>
          ok(
            rss([
              { title: "A old", link: "https://a.example/old", date: "2026-12-01T08:00:00Z" },
              { title: "A undated", link: "https://a.example/undated" },
              { title: "A new", link: "https://a.example/new", date: "2026-12-01T12:00:00Z" },
            ]),
          ),
      ],
      [feedB.url]: [
        () => ok(rss([{ title: "B mid", link: "https://b.example/mid", date: "2026-12-01T10:00:00Z" }])),
      ],
    });

    const { articles } = await load();

    expect(articles.map((a) => a.title)).toEqual(["A new", "B mid", "A old", "A undated"]);
  });

  it("uses the link as the title when the title is missing or blank", async () => {
    setFeeds(feedA);
    serve({
      [feedA.url]: [
        () =>
          ok(
            rss([
              { link: "https://a.example/1", date: "2026-12-01T10:00:00Z" },
              { title: "   ", link: "https://a.example/2", date: "2026-12-01T09:00:00Z" },
            ]),
          ),
      ],
    });

    const { articles } = await load();

    expect(articles.map((a) => a.title)).toEqual(["https://a.example/1", "https://a.example/2"]);
  });

  it("handles an empty title with attributes without losing the feed", async () => {
    setFeeds(feedA);
    // The parser returns these titles as objects rather than strings.
    const xml =
      '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>T</title>' +
      '<item><title lang="is"></title><link>https://a.example/1</link></item>' +
      '<item><title type="html"/><link>https://a.example/2</link></item>' +
      "<item><title>Normal</title><link>https://a.example/3</link></item>" +
      "</channel></rss>";
    serve({ [feedA.url]: [() => ok(xml)] });

    const { articles, failed } = await load();

    expect(failed).toEqual([]);
    expect(articles.map((a) => a.title).sort()).toEqual([
      "Normal",
      "https://a.example/1",
      "https://a.example/2",
    ]);
  });

  it("tags articles with the feed's language when it has one", async () => {
    const english: Feed = { ...feedB, lang: "en" };
    setFeeds(feedA, english);
    serve({
      [feedA.url]: [() => ok(rss([{ title: "Frétt", link: "https://a.example/1", date: "2026-12-01T10:00:00Z" }]))],
      [english.url]: [() => ok(rss([{ title: "News", link: "https://b.example/1", date: "2026-12-01T09:00:00Z" }]))],
    });

    const { articles } = await load();

    expect(articles[0]).not.toHaveProperty("lang");
    expect(articles[1].lang).toBe("en");
  });

  it("keeps the 10 newest articles from each feed", async () => {
    setFeeds(feedA, feedB);
    const many = (host: string) =>
      rss(
        Array.from({ length: 15 }, (_, i) => ({
          title: `${host} ${i}`,
          link: `https://${host}/${i}`,
          // Item i is i hours after midnight, so 14 is the newest.
          date: new Date(Date.UTC(2026, 11, 1, i)).toISOString(),
        })),
      );
    serve({ [feedA.url]: [() => ok(many("a.example"))], [feedB.url]: [() => ok(many("b.example"))] });

    const { articles } = await load();

    expect(articles).toHaveLength(20);
    const fromA = articles.filter((a) => a.slug === "a").map((a) => a.link);
    expect(fromA).toHaveLength(10);
    expect(fromA[0]).toBe("https://a.example/14");
    expect(fromA.at(-1)).toBe("https://a.example/5");
  });
});

describe("links", () => {
  it("resolves relative links against the feed URL", async () => {
    setFeeds(feedA);
    serve({
      [feedA.url]: [
        () => ok(rss([{ title: "Relative", link: "/frettir/1", date: "2026-12-01T10:00:00Z" }])),
      ],
    });

    const { articles } = await load();

    expect(articles[0].link).toBe("https://a.example/frettir/1");
  });

  it("drops items with a missing, non-web or invalid link", async () => {
    setFeeds(feedA);
    serve({
      [feedA.url]: [
        () =>
          ok(
            rss([
              { title: "No link", date: "2026-12-01T10:00:00Z" },
              { title: "Script", link: "javascript:alert(1)", date: "2026-12-01T10:00:00Z" },
              { title: "Data", link: "data:text/html,hi", date: "2026-12-01T10:00:00Z" },
              { title: "Mail", link: "mailto:a@a.example", date: "2026-12-01T10:00:00Z" },
              { title: "Invalid", link: "https://exa mple.com", date: "2026-12-01T10:00:00Z" },
              { title: "Good", link: "http://a.example/ok", date: "2026-12-01T10:00:00Z" },
            ]),
          ),
      ],
    });

    const { articles } = await load();

    expect(articles.map((a) => a.title)).toEqual(["Good"]);
  });

  it("removes duplicate links within a feed, keeping the newest copy", async () => {
    setFeeds(feedA);
    serve({
      [feedA.url]: [
        () =>
          ok(
            rss([
              { title: "Old copy", link: "https://a.example/1", date: "2026-12-01T08:00:00Z" },
              { title: "New copy", link: "https://a.example/1", date: "2026-12-01T12:00:00Z" },
              { title: "Other", link: "https://a.example/2", date: "2026-12-01T10:00:00Z" },
            ]),
          ),
      ],
    });

    const { articles } = await load();

    expect(articles.map((a) => a.title)).toEqual(["New copy", "Other"]);
  });

  it("removes links shared across feeds, keeping the newest copy", async () => {
    setFeeds(feedA, feedB);
    serve({
      [feedA.url]: [
        () => ok(rss([{ title: "From A", link: "https://shared.example/1", date: "2026-12-01T08:00:00Z" }])),
      ],
      [feedB.url]: [
        () => ok(rss([{ title: "From B", link: "https://shared.example/1", date: "2026-12-01T12:00:00Z" }])),
      ],
    });

    const { articles } = await load();

    expect(articles.map((a) => a.source)).toEqual(["Feed B"]);
  });
});

describe("fetching", () => {
  it("identifies the app and sets a timeout on every request", async () => {
    setFeeds(feedA);
    const { fetchMock } = serve({ [feedA.url]: [() => ok(rss([]))] });

    await load();

    const init = fetchMock.mock.calls[0][1]!;
    expect((init.headers as Record<string, string>)["User-Agent"]).toMatch(/^FrettaSarpurinn\//);
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("retries once after a server error and recovers", async () => {
    setFeeds(feedA);
    const { calls } = serve({
      [feedA.url]: [
        () => status(508),
        () => ok(rss([{ title: "Back", link: "https://a.example/1", date: "2026-12-01T10:00:00Z" }])),
      ],
    });

    const { articles, failed } = await load();

    expect(calls[feedA.url]).toBe(2);
    expect(failed).toEqual([]);
    expect(articles.map((a) => a.title)).toEqual(["Back"]);
  });

  it("retries once after a timeout and recovers", async () => {
    setFeeds(feedA);
    const { calls } = serve({
      [feedA.url]: [
        timeout,
        () => ok(rss([{ title: "Back", link: "https://a.example/1", date: "2026-12-01T10:00:00Z" }])),
      ],
    });

    const { failed } = await load();

    expect(calls[feedA.url]).toBe(2);
    expect(failed).toEqual([]);
  });

  it("retries once when the body stalls after the headers and recovers", async () => {
    setFeeds(feedA);
    const { calls } = serve({
      [feedA.url]: [
        () => brokenBody(new DOMException("timed out", "TimeoutError")),
        () => ok(rss([{ title: "Back", link: "https://a.example/1", date: "2026-12-01T10:00:00Z" }])),
      ],
    });

    const { articles, failed } = await load();

    expect(calls[feedA.url]).toBe(2);
    expect(failed).toEqual([]);
    expect(articles.map((a) => a.title)).toEqual(["Back"]);
  });

  it("gives up when the body fails on both attempts", async () => {
    setFeeds(feedA);
    const { calls } = serve({ [feedA.url]: [() => brokenBody(new TypeError("terminated"))] });

    const { failed } = await load();

    expect(calls[feedA.url]).toBe(2);
    expect(failed).toEqual(["Feed A"]);
  });

  it("gives up after two server errors", async () => {
    setFeeds(feedA);
    const { calls } = serve({ [feedA.url]: [() => status(500)] });

    const { failed } = await load();

    expect(calls[feedA.url]).toBe(2);
    expect(failed).toEqual(["Feed A"]);
  });

  it("gives up after two timeouts or network errors", async () => {
    setFeeds(feedA, feedB);
    const { calls } = serve({
      [feedA.url]: [timeout],
      [feedB.url]: [() => Promise.reject(new TypeError("fetch failed"))],
    });

    const { failed } = await load();

    expect(calls[feedA.url]).toBe(2);
    expect(calls[feedB.url]).toBe(2);
    expect(failed).toEqual(["Feed A", "Feed B"]);
  });

  it("does not retry a client error such as 404", async () => {
    setFeeds(feedA);
    const { calls } = serve({ [feedA.url]: [() => status(404)] });

    const { failed } = await load();

    expect(calls[feedA.url]).toBe(1);
    expect(failed).toEqual(["Feed A"]);
  });
});

describe("caching", () => {
  it("refreshes after 10 minutes when every feed loaded", async () => {
    setFeeds(feedA);
    serve({ [feedA.url]: [() => ok(rss([]))] });

    await load();

    expect(cacheLife.mock.calls).toEqual([[{ revalidate: 600, expire: 3600 }]]);
  });

  it.each<[string, Handler]>([
    ["a server error", () => status(503)],
    ["a timeout", timeout],
    ["a network error", () => Promise.reject(new TypeError("fetch failed"))],
    ["a body that fails to download", () => brokenBody(new TypeError("terminated"))],
  ])("refreshes after 2 minutes when a feed failed with %s", async (_, handler) => {
    setFeeds(feedA, feedB);
    serve({ [feedA.url]: [handler], [feedB.url]: [() => ok(rss([]))] });

    await load();

    expect(cacheLife.mock.calls).toEqual([[{ revalidate: 120, expire: 3600 }]]);
  });

  it.each<[string, Handler]>([
    ["is blocked (403)", () => status(403)],
    ["has moved (404)", () => status(404)],
    ["isn't a feed", () => ok("<html><body>Not a feed</body></html>")],
  ])("still refreshes after 10 minutes when a feed %s", async (_, handler) => {
    setFeeds(feedA, feedB);
    serve({ [feedA.url]: [handler], [feedB.url]: [() => ok(rss([]))] });

    const { failed } = await load();

    expect(failed).toEqual(["Feed A"]);
    expect(cacheLife.mock.calls).toEqual([[{ revalidate: 600, expire: 3600 }]]);
  });
});

describe("failures", () => {
  it("lists a failed feed and still shows the others", async () => {
    setFeeds(feedA, feedB);
    serve({
      [feedA.url]: [() => status(403)],
      [feedB.url]: [
        () => ok(rss([{ title: "B works", link: "https://b.example/1", date: "2026-12-01T10:00:00Z" }])),
      ],
    });

    const { articles, failed } = await load();

    expect(failed).toEqual(["Feed A"]);
    expect(articles.map((a) => a.title)).toEqual(["B works"]);
    expect(console.error).toHaveBeenCalledWith("Failed to load feed Feed A:", expect.any(Error));
  });

  it("treats a response that isn't a feed as a failure", async () => {
    setFeeds(feedA, feedB);
    serve({
      [feedA.url]: [() => ok("<html><body>Not a feed</body></html>")],
      [feedB.url]: [() => ok("this is not xml <<<")],
    });

    const { articles, failed } = await load();

    expect(failed).toEqual(["Feed A", "Feed B"]);
    expect(articles).toEqual([]);
  });
});
