import { formatDate } from "@/lib/format-date";
import type { ArticleList as Props } from "@/lib/rss";

export function ArticleList({ articles, failed }: Pick<Props, "articles" | "failed">) {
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
