import { safeFetch as fetch } from "@/lib/safe-fetch";

export type LetterboxdReview = {
  text: string;
  author: string;
  authorUrl: string;
  avatar: string | null;
  rating: string | null;
  lang: string | null;
  date: string | null;
  url: string;
};

async function fetchPublicPage(url: string): Promise<Response> {
  const headers: Record<string, string> = {
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
  };
  try {
    const res = await fetch(url, { headers });
    return res;
  } catch (e) {
    console.warn("[Letterboxd] safeFetch failed, trying tauri plugin:", e);
    try {
      const { fetch: tauriFetch } = await import("@tauri-apps/plugin-http");
      const res = await tauriFetch(url, { headers });
      return res;
    } catch (e2) {
      console.error("[Letterboxd] tauriFetch also failed:", e2);
      throw e2;
    }
  }
}

export type LetterboxdReviewSort = "popular" | "newest" | "highest" | "lowest" | "longest";

// Letterboxd's own review orders (/film/{slug}/reviews/by/...). "longest" has no server order:
// it sorts the popular reviews by length.
const SORT_PATH: Record<LetterboxdReviewSort, string> = {
  popular: "by/activity/",
  newest: "by/added/",
  highest: "by/entry-rating/",
  lowest: "by/entry-rating-lowest/",
  longest: "by/activity/",
};
const REVIEW_PAGES = 3; // 12 reviews per page
const FULL_TEXT_CONCURRENCY = 3;
const SLUG_KEY = "harbor.letterboxd.films.v1";
const slugCache = new Map<string, string>();
try {
  const rows = JSON.parse(localStorage.getItem(SLUG_KEY) ?? "[]");
  for (const [id, slug] of rows.slice(-500)) {
    if (/^tt\d+$/.test(id) && typeof slug === "string" && /^[a-zA-Z0-9_-]+$/.test(slug))
      slugCache.set(id, slug);
  }
} catch {}

function rememberFilm(id: string, slug: string | null) {
  slugCache.delete(id);
  if (slug) slugCache.set(id, slug);
  if (slugCache.size > 500) slugCache.delete(slugCache.keys().next().value!);
  try {
    localStorage.setItem(SLUG_KEY, JSON.stringify([...slugCache]));
  } catch {}
}

async function resolveFilm(imdbId: string) {
  const cached = slugCache.get(imdbId);
  if (cached) return { slug: cached, html: null };
  const page = await fetchLetterboxdPage("https://letterboxd.com/imdb/" + imdbId + "/");
  if (!("html" in page)) return { slug: null, html: null };
  // Related films also appear in the document. Only trust the film's own metadata.
  const filmPath = /^https?:\/\/(?:www\.)?letterboxd\.com\/film\/([a-zA-Z0-9_-]+)\/?(?:[?#].*)?$/i;
  let slug = page.url?.match(filmPath)?.[1] ?? null;
  for (const tag of page.html.match(/<(?:link|meta)\b[^>]*>/gi) ?? []) {
    if (!/\b(?:rel|property)\s*=\s*["'](?:canonical|og:url)["']/i.test(tag)) continue;
    const href = tag.match(/\b(?:href|content)\s*=\s*["']([^"']+)["']/i)?.[1];
    slug = href?.match(filmPath)?.[1] ?? slug;
    if (slug) break;
  }
  if (slug) rememberFilm(imdbId, slug);
  return { slug, html: page.html };
}

function isChallenge(html: string): boolean {
  return html.includes("Just a moment...") || html.includes("__cf_chl_opt");
}

type HtmlResult =
  | { html: string; url?: string }
  | { failed: "http" | "challenge" | "network"; status?: number };

async function fetchLetterboxdPage(url: string, retry = true): Promise<HtmlResult> {
  try {
    const res = await fetchPublicPage(url);
    if (res.ok) {
      const html = await res.text();
      return isChallenge(html) ? { failed: "challenge" } : { html, url: res.url };
    }
    if (!retry || ![500, 502, 503, 504].includes(res.status))
      return { failed: "http", status: res.status };
  } catch {
    if (!retry) return { failed: "network" };
  }
  await new Promise((done) => setTimeout(done, 350));
  return fetchLetterboxdPage(url, false);
}

async function fetchLetterboxdHtml(url: string): Promise<string | null> {
  const result = await fetchLetterboxdPage(url);
  return "html" in result ? result.html : null;
}

type ParsedReview = LetterboxdReview & { fullTextUrl: string | null };

function parseReviewArticles(html: string, pageUrl: string): ParsedReview[] {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const abs = (path: string) => (path.startsWith("http") ? path : `https://letterboxd.com${path}`);
  const reviews: ParsedReview[] = [];
  for (const art of doc.querySelectorAll("article.production-viewing")) {
    // Only articles with a review body (some are plain activity entries).
    const bodyEl = art.querySelector(".js-review-body") as HTMLElement | null;
    const text = bodyEl?.textContent?.trim() ?? "";
    if (!bodyEl || !text) continue;
    const authorPath = art.querySelector("a.avatar")?.getAttribute("href") ?? "";
    const avatarSrc = art.querySelector("a.avatar img")?.getAttribute("src") ?? "";
    reviews.push({
      text,
      author: art.querySelector(".displayname")?.textContent?.trim() ?? "",
      authorUrl: authorPath ? abs(authorPath) : "",
      avatar: avatarSrc ? abs(avatarSrc) : null,
      rating: art.querySelector(".inline-rating svg")?.getAttribute("aria-label") ?? null,
      lang: bodyEl.getAttribute("lang") ?? null,
      date: art.querySelector("time.timestamp")?.getAttribute("datetime") ?? null,
      url: pageUrl,
      fullTextUrl: bodyEl.getAttribute("data-full-text-url"),
    });
  }
  return reviews;
}

/** The full-text URL of a review, only when it is a Letterboxd full-text path. */
export function letterboxdFullTextUrl(path: string | null): string | null {
  if (!path) return null;
  try {
    const url = new URL(path, "https://letterboxd.com");
    if (
      url.origin !== "https://letterboxd.com" ||
      !/^\/s\/full-text\/[\w:-]+\/?$/.test(url.pathname)
    )
      return null;
    return url.href;
  } catch {
    return null;
  }
}

/**
 * The review text in a full-text response: a bare fragment of the review's paragraphs, or a whole
 * page that holds it in its review body. Null when neither shape is there, so the caller keeps
 * the text it had.
 */
export function letterboxdFullText(html: string): string | null {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const paragraphs = (root: Element) =>
    [...root.querySelectorAll("p")].map((p) => p.textContent?.trim() ?? "").filter(Boolean);
  const body = doc.querySelector(".js-review-body, .review .body-text, .body-text");
  if (body) {
    const found = paragraphs(body);
    return found.length ? found.join("\n\n") : body.textContent?.trim() || null;
  }
  // A fragment: nothing but paragraphs (and line breaks) at the top level.
  const top = [...doc.body.children];
  if (top.length && top.every((el) => el.tagName === "P" || el.tagName === "BR")) {
    const found = paragraphs(doc.body);
    return found.length ? found.join("\n\n") : null;
  }
  return null;
}

// Lists cut long reviews short with "…"; each review links its full text.
async function expandTruncated(reviews: ParsedReview[]): Promise<void> {
  const cut = reviews.filter(
    (r) => /(…|\.\.\.)$/.test(r.text) && letterboxdFullTextUrl(r.fullTextUrl),
  );
  let next = 0;
  const worker = async () => {
    while (next < cut.length) {
      const review = cut[next++]!;
      const html = await fetchLetterboxdHtml(letterboxdFullTextUrl(review.fullTextUrl)!);
      const text = html ? letterboxdFullText(html) : null;
      if (text) review.text = text;
    }
  };
  await Promise.all(Array.from({ length: Math.min(FULL_TEXT_CONCURRENCY, cut.length) }, worker));
}

/** Stars as a number ("★★★½" → 3.5), or null when the review has no rating. */
export function letterboxdStars(rating: string | null): number | null {
  if (!rating) return null;
  const stars = (rating.match(/★/g) ?? []).length + (rating.includes("½") ? 0.5 : 0);
  return stars || null;
}

export function sortLetterboxdReviews<T extends LetterboxdReview>(
  reviews: T[],
  sortBy: LetterboxdReviewSort,
): T[] {
  const time = (r: T) => (r.date ? Date.parse(r.date) || 0 : 0);
  const compare: Record<LetterboxdReviewSort, ((a: T, b: T) => number) | null> = {
    popular: null,
    newest: (a, b) => time(b) - time(a),
    // Unrated reviews go last in both rating orders.
    highest: (a, b) => (letterboxdStars(b.rating) ?? -1) - (letterboxdStars(a.rating) ?? -1),
    lowest: (a, b) => (letterboxdStars(a.rating) ?? 6) - (letterboxdStars(b.rating) ?? 6),
    longest: (a, b) => b.text.length - a.text.length,
  };
  const fn = compare[sortBy];
  return fn ? [...reviews].sort(fn) : reviews;
}

const strip = ({ fullTextUrl: _drop, ...review }: ParsedReview): LetterboxdReview => review;
const reviewKey = (r: LetterboxdReview) => `${r.author}\u0000${r.text.slice(0, 80)}`;

export type LetterboxdReviewsResult = {
  filmSlug?: string | null;
  reviews: LetterboxdReview[];
  hasNext: boolean;
  /** "server": Letterboxd's sorted review pages; "film-page": the film page's popular reviews. */
  source: "server" | "film-page" | "none";
  /** Some sorted pages loaded and a later one was blocked; the film page filled in. */
  partial: boolean;
  /** The order asked for could not be applied (the film page has no review dates). */
  sortUnavailable: boolean;
};

// Reviews for a film in one of Letterboxd's review orders. Reads the first few sorted review
// pages one after another (parallel requests get challenged). /reviews/ is often behind
// Cloudflare (403); then it falls back to the popular reviews on the film's main page, which
// is not, and sorts those here.
export async function fetchLetterboxdReviewsDirect(
  imdbId: string,
  _page = 1,
  sortBy: LetterboxdReviewSort = "popular",
): Promise<LetterboxdReviewsResult> {
  const empty: LetterboxdReviewsResult = {
    reviews: [],
    hasNext: false,
    source: "none",
    partial: false,
    sortUnavailable: false,
  };
  // The IMDb redirect page IS the film's main page: it carries the slug and popular reviews.
  const filmPage = `https://letterboxd.com/imdb/${imdbId}/`;
  const { slug, html } = await resolveFilm(imdbId);
  if (!slug && !html) return empty;
  let filmHtml = html;
  empty.filmSlug = slug;

  const reviewsUrl = slug ? `https://letterboxd.com/film/${slug}/reviews/` : filmPage;
  let reviews: ParsedReview[] = [];
  // A failed page (HTTP error, challenge, network) is not the end of the list: an empty page is.
  let pageFailed = !slug;
  if (slug) {
    for (let page = 1; page <= REVIEW_PAGES; page++) {
      const result = await fetchLetterboxdPage(
        `${reviewsUrl}${SORT_PATH[sortBy]}${page > 1 ? `page/${page}/` : ""}`,
      );
      if (!("html" in result)) {
        if (page === 1 && result.status === 404) {
          rememberFilm(imdbId, null);
          if (html === null) return fetchLetterboxdReviewsDirect(imdbId, _page, sortBy);
        }
        pageFailed = true;
        break;
      }
      const found = parseReviewArticles(result.html, reviewsUrl);
      if (!found.length) {
        pageFailed = page === 1;
        break;
      }
      reviews.push(...found);
    }
  }
  const fromServer = reviews.length > 0;
  if (pageFailed) {
    if (filmHtml === null && slug) {
      filmHtml = await fetchLetterboxdHtml("https://letterboxd.com/film/" + slug + "/");
      filmHtml ??= await fetchLetterboxdHtml(filmPage);
    }
    const seen = new Set(reviews.map(reviewKey));
    const extra = filmHtml
      ? parseReviewArticles(filmHtml, reviewsUrl).filter((r) => !seen.has(reviewKey(r)))
      : [];
    reviews.push(...extra);
  }
  if (!reviews.length) return empty;

  await expandTruncated(reviews);
  const source = fromServer ? "server" : "film-page";
  // Server pages are already in order; reviews added from the film page are sorted with them
  // where the order can be computed here (stars, length), and follow them otherwise.
  const sortHere =
    sortBy === "longest" || (pageFailed && (sortBy === "highest" || sortBy === "lowest"));
  if (sortHere) reviews = sortLetterboxdReviews(reviews, sortBy);
  return {
    filmSlug: slug,
    reviews: reviews.map(strip),
    hasNext: false,
    source,
    partial: fromServer && pageFailed,
    // A blocked later page means film-page reviews may be appended without dates, so the
    // combined newest order is no longer reliable even when page one came from the server.
    sortUnavailable: sortBy === "newest" && pageFailed,
  };
}
