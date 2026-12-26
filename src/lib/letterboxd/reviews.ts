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

// Cloudflare-protected fetch helper — sends browser-like headers that
// harbor_fetch (Rust reqwest) uses to bypass Letterboxd's Cloudflare challenge.
// safeFetch already sends a good User-Agent via harbor_fetch, but we add
// Accept-Language and a Referer hint to improve pass-through.
async function fetchWithCloudflareBypass(url: string): Promise<Response> {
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
const slugCache = new Map<string, string>();

function isChallenge(html: string): boolean {
  return html.includes("Just a moment...") || html.includes("__cf_chl_opt");
}

type HtmlResult = { html: string } | { failed: "http" | "challenge" | "network" };

async function fetchLetterboxdPage(url: string): Promise<HtmlResult> {
  try {
    const res = await fetchWithCloudflareBypass(url);
    if (!res.ok) return { failed: "http" };
    const html = await res.text();
    return isChallenge(html) ? { failed: "challenge" } : { html };
  } catch {
    return { failed: "network" };
  }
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
  let slug = slugCache.get(imdbId) ?? null;
  let filmHtml: string | null = null;
  if (!slug) {
    filmHtml = await fetchLetterboxdHtml(filmPage);
    if (!filmHtml) return empty;
    slug = filmHtml.match(/letterboxd\.com\/film\/([^/"'?\s#]+)/)?.[1] ?? null;
    if (slug) slugCache.set(imdbId, slug);
  }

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
        pageFailed = true;
        break;
      }
      const found = parseReviewArticles(result.html, reviewsUrl);
      if (!found.length) break;
      reviews.push(...found);
    }
  }
  const fromServer = reviews.length > 0;
  if (pageFailed) {
    filmHtml ??= await fetchLetterboxdHtml(filmPage);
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
    reviews: reviews.map(strip),
    hasNext: false,
    source,
    partial: fromServer && pageFailed,
    // A blocked later page means film-page reviews may be appended without dates, so the
    // combined newest order is no longer reliable even when page one came from the server.
    sortUnavailable: sortBy === "newest" && pageFailed,
  };
}

// Fetch friends' reviews — uses letterboxd.com/{username}/friends/film/{slug}/reviews/
// which returns 200 (unlike /by/activity/ which is 403'd by Cloudflare).
// Requires the user's Letterboxd username + the film slug.
export async function fetchLetterboxdFriendsReviews(
  username: string,
  imdbId: string,
): Promise<LetterboxdReview[]> {
  // First resolve the film slug from the IMDb redirect page
  const url = `https://letterboxd.com/imdb/${imdbId}/`;
  let html: string;
  try {
    const res = await fetchWithCloudflareBypass(url);
    if (!res.ok) return [];
    html = await res.text();
  } catch {
    return [];
  }
  if (html.includes("Just a moment...") || html.includes("__cf_chl_opt")) return [];

  const slugMatch = html.match(/letterboxd\.com\/film\/([^/"'?\s#]+)/);
  const slug = slugMatch ? slugMatch[1]! : null;
  if (!slug) return [];

  // Now fetch friends reviews
  const friendsUrl = `https://letterboxd.com/${username}/friends/film/${slug}/reviews/`;
  let friendsHtml: string;
  try {
    const res = await fetchWithCloudflareBypass(friendsUrl);
    if (!res.ok) {
      console.warn(`[Letterboxd] friends reviews HTTP ${res.status}`);
      return [];
    }
    friendsHtml = await res.text();
  } catch (e) {
    console.error("[Letterboxd] friends reviews fetch error:", e);
    return [];
  }

  if (friendsHtml.includes("Just a moment...") || friendsHtml.includes("__cf_chl_opt")) {
    console.warn("[Letterboxd] Cloudflare on friends reviews");
    return [];
  }

  const doc = new DOMParser().parseFromString(friendsHtml, "text/html");
  const articles = doc.querySelectorAll("article.production-viewing");
  console.log(`[Letterboxd] found ${articles.length} friends reviews`);

  const reviews: LetterboxdReview[] = [];
  for (const art of articles) {
    const bodyEl = art.querySelector(".js-review-body") as HTMLElement | null;
    if (!bodyEl) continue;
    const text = bodyEl.textContent?.trim() ?? "";
    if (!text) continue;

    const authorEl = art.querySelector(".displayname");
    const author = authorEl?.textContent?.trim() ?? "";
    const authorLink = art.querySelector("a.avatar") as HTMLAnchorElement | null;
    const authorPath = authorLink?.getAttribute("href") ?? "";
    const authorUrl = authorPath
      ? authorPath.startsWith("http")
        ? authorPath
        : `https://letterboxd.com${authorPath}`
      : "";
    const avatarImg = art.querySelector("a.avatar img") as HTMLImageElement | null;
    const avatarSrc = avatarImg?.getAttribute("src") ?? "";
    const avatar = avatarSrc
      ? avatarSrc.startsWith("http")
        ? avatarSrc
        : `https://letterboxd.com${avatarSrc}`
      : null;
    const ratingSvg = art.querySelector(".inline-rating svg") as SVGSVGElement | null;
    const rating = ratingSvg?.getAttribute("aria-label") ?? null;
    const lang = bodyEl.getAttribute("lang") ?? null;
    const dateEl = art.querySelector("time.timestamp") as HTMLElement | null;
    const date = dateEl?.getAttribute("datetime") ?? null;

    reviews.push({ text, author, authorUrl, avatar, rating, lang, date, url: friendsUrl });
  }

  console.log(`[Letterboxd] parsed ${reviews.length} friends reviews`);
  return reviews;
}
