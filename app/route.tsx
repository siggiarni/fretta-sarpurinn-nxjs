import { readFileSync } from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";
import { connection } from "next/server";
import { cdnCacheControl } from "@/lib/cdn-cache";
import { getArticles } from "@/lib/rss";
import { ArticleList } from "./article-list";
import { metadata } from "./layout";
import { RssIcon } from "./rss-icon";

// The page is served as plain HTML from a route handler instead of page.tsx:
// it has no interactivity, and a page would make every visitor download and run
// React (about 135 kB of JavaScript) and receive the news list twice.

/** How long to wait for the list before sending the header and a loading message. */
const LOADING_AFTER_MS = 200;

/**
 * Safari shows nothing until a page that is still loading has about 200
 * characters of text, so without this the message would never be seen there.
 * Zero-width spaces count, but take no room.
 */
const SAFARI_PAINT_FILLER = "\u200b".repeat(300);

function Loading() {
  return (
    <p className="loading" role="status">
      Sæki fréttir…
      <span aria-hidden="true">{SAFARI_PAINT_FILLER}</span>
    </p>
  );
}

const css = readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/\s+/g, " ");

export async function GET() {
  // Never prerender: that would freeze the news at deploy time.
  await connection();
  // Next.js refuses a normal import of react-dom/server in app/.
  const { renderToStaticMarkup } = await import("react-dom/server");
  const html = (node: ReactNode) => renderToStaticMarkup(node);

  const top =
    `<!DOCTYPE html><html lang="is"><head>` +
    html(
      <>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{String(metadata.title)}</title>
        <meta name="description" content={metadata.description ?? ""} />
        <link rel="icon" href="/icon.svg" type="image/svg+xml" sizes="any" />
        <link rel="apple-touch-icon" href="/apple-icon.png" />
        <style dangerouslySetInnerHTML={{ __html: css }} />
      </>,
    ) +
    `</head><body>` +
    html(
      <header className="header">
        <h1 className="header__title">
          <RssIcon className="header__icon" />
          Frétta sarpur&shy;inn
        </h1>
      </header>,
    ) +
    `<main class="main">`;
  const bottom = `</main></body></html>`;

  const listPromise = getArticles();
  const list = await Promise.race([
    listPromise,
    new Promise<null>((resolve) => setTimeout(resolve, LOADING_AFTER_MS, null)),
  ]);

  const headers = {
    "Content-Type": "text/html; charset=utf-8",
    // Browsers always ask again, so a reload shows the latest list.
    "Cache-Control": "public, max-age=0, must-revalidate",
  };

  if (list) {
    return new Response(top + html(<ArticleList {...list} />) + bottom, {
      headers: { ...headers, "Vercel-CDN-Cache-Control": cdnCacheControl(list, Date.now()) },
    });
  }

  // The feeds are being fetched. Show the page right away and add the list when
  // it arrives; CSS hides the loading message then. Not cached in the CDN, since
  // the headers are sent before the list's age is known.
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (text: string) => controller.enqueue(encoder.encode(text));
      send(top + html(<Loading />));
      try {
        send(html(<ArticleList {...await listPromise} />) + bottom);
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });
  return new Response(body, { headers: { ...headers, "Vercel-CDN-Cache-Control": "no-store" } });
}
