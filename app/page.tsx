import { Suspense } from "react";
import { connection } from "next/server";
import { formatDate } from "@/lib/format-date";
import { getArticles } from "@/lib/rss";
import { RssIcon } from "./rss-icon";

export default function Home() {
  return (
    <>
      <header className="header">
        <h1 className="header__title">
          <RssIcon className="header__icon" />
          Frétta sarpur&shy;inn
        </h1>
      </header>

      <main className="main">
        <Suspense fallback={<p className="loading">Sæki nýjustu fréttir…</p>}>
          <ArticleList />
        </Suspense>
      </main>
    </>
  );
}

async function ArticleList() {
  // Keep the list out of the prerendered page. Vercel serves the copy built at
  // deploy time when the cached page has expired, which showed old news.
  await connection();
  const { articles, failed } = await getArticles();

  return (
    <>
      {failed.length > 0 && (
        <div className="error-message">
          <p>Ekki tókst að sækja fréttir frá: {failed.join(", ")}</p>
        </div>
      )}

      {articles.length > 0 && (
        <ul className="feeds">
          {articles.map((article) => (
            <li key={article.link} className="item">
              <span className={`badge ${article.slug}`}>
                {article.source}
              </span>
              <div className="item__body">
                <h2 className="item__headline">
                  <a
                    className="item__link"
                    href={article.link}
                    lang={article.lang}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {article.title}
                  </a>
                </h2>
                {article.date && (
                  <time className="item__timestamp" dateTime={article.date}>
                    ({formatDate(article.date)})
                  </time>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
