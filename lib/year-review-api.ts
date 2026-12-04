import "server-only";

import { cachedFresh } from "./fresh-cache";
import { createLimiter } from "./concurrency";
import { decryptToken } from "./crypto";
import { getDateString } from "./analytics";
import {
  getFollowersCount,
  getPostInsights,
  getPosts,
  getProfilePictureUrl,
  TokenExpiredError,
  type ThreadsPost,
} from "./threads-api";
import { computeYearReview, type YearReview } from "./year-review-core";
import { parseDateOnlyInTimeZone } from "./time-range";

/**
 * The year in review read live from the Threads API rather than from the
 * synced database: the account's posts list, then each of the year's posts'
 * insights, then today's follower count. Each read is cached for an hour, so
 * reopening the page or switching years doesn't spend hundreds of API calls.
 */

const CACHE_SECONDS = 60 * 60;
// A long history is a few dozen pages; this only stops a runaway cursor.
const MAX_PAGES = 200;
// Insights are one request per post; keep a handful in flight at once.
const INSIGHT_CONCURRENCY = 6;

export interface ApiAccount {
  id: string;
  username: string;
  accessToken: string;
}

/** What the loader is doing, for a progress display while it works. */
export type ReviewProgress =
  | { step: "posts"; count: number }
  | { step: "insights"; done: number; total: number }
  | { step: "followers" }
  | { step: "profile" };

interface CachedPost {
  id: string;
  text: string;
  timestamp: string;
  permalink: string;
  views: number;
  likes: number;
  replies: number;
  reposts: number;
  quotes: number;
  shares: number;
}

const tags = (account: ApiAccount) => [`wrapped-api:${account.id}`];

/** Every post on the account, newest first, as the API lists it. */
async function listPosts(
  account: ApiAccount,
  onPage: (count: number) => void,
): Promise<ThreadsPost[]> {
  const token = decryptToken(account.accessToken);
  const out: ThreadsPost[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const { posts, nextCursor } = await getPosts(account.id, token, cursor);
    out.push(...posts);
    onPage(out.length);
    if (!nextCursor) break;
    cursor = nextCursor;
  }
  return out;
}

async function readInsights(
  account: ApiAccount,
  posts: ThreadsPost[],
  onPost: (done: number) => void,
): Promise<CachedPost[]> {
  const token = decryptToken(account.accessToken);
  const limit = createLimiter(INSIGHT_CONCURRENCY);
  let done = 0;
  return Promise.all(
    posts.map((post) =>
      limit(async (): Promise<CachedPost> => {
        // A post whose insights can't be read still counts as a post; its
        // figures read as zero rather than failing the whole review.
        const insights = await getPostInsights(post.id, token);
        onPost(++done);
        return {
          id: post.id,
          text: post.text,
          timestamp: post.timestamp,
          permalink: post.permalink,
          views: insights?.views ?? 0,
          likes: insights?.likes ?? 0,
          replies: insights?.replies ?? 0,
          reposts: insights?.reposts ?? 0,
          quotes: insights?.quotes ?? 0,
          shares: insights?.shares ?? 0,
        };
      }),
    ),
  );
}

// A profile picture is a small square; anything far larger is not one.
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

/**
 * The profile picture as a data URL. The story draws it on a canvas that is
 * then exported, and an image from the Threads CDN would taint that canvas,
 * so the server fetches the bytes and hands them over inline. A picture that
 * can't be read leaves the story on its monogram.
 */
async function readAvatar(account: ApiAccount): Promise<string | null> {
  try {
    const url = await getProfilePictureUrl(decryptToken(account.accessToken));
    if (!url || !url.startsWith("https://")) return null;
    const response = await fetch(url);
    const type = (response.headers.get("content-type") ?? "").split(";")[0]!.trim();
    if (!response.ok || !type.startsWith("image/")) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > MAX_AVATAR_BYTES) return null;
    return `data:${type};base64,${bytes.toString("base64")}`;
  } catch (err) {
    if (err instanceof TokenExpiredError) throw err;
    console.warn("[wrapped] profile picture failed:", err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Loads the review for `requestedYear`, or for the newest year with posts
 * when that year has none. Reports each step through `onProgress`; a step
 * served from the cache reports nothing.
 */
export async function loadYearReviewFromApi(options: {
  account: ApiAccount;
  requestedYear: number | null;
  timezone: string;
  now?: Date;
  onProgress?: (progress: ReviewProgress) => void;
}): Promise<{ years: number[]; year: number; review: YearReview; avatar: string | null }> {
  const { account, timezone: tz } = options;
  const now = options.now ?? new Date();
  const report = options.onProgress ?? (() => {});

  report({ step: "posts", count: 0 });
  const listed = await cachedFresh(
    () => listPosts(account, (count) => report({ step: "posts", count })),
    ["wrapped-api-list", account.id],
    { ttlSeconds: CACHE_SECONDS, tags: tags(account) },
  );

  const currentYear = Number(getDateString(now, tz).slice(0, 4));
  const yearOf = (post: ThreadsPost) =>
    Number(getDateString(new Date(post.timestamp), tz).slice(0, 4));
  const postYears = listed.map(yearOf);
  const years =
    postYears.length === 0
      ? []
      : Array.from(
          { length: Math.min(Math.max(...postYears), currentYear) - Math.min(...postYears) + 1 },
          (_, i) => Math.min(Math.max(...postYears), currentYear) - i,
        );
  const requested = options.requestedYear;
  const year =
    requested !== null && years.includes(requested) ? requested : (years[0] ?? currentYear);

  const since = parseDateOnlyInTimeZone(`${year}-01-01`, tz, false).getTime();
  const until = parseDateOnlyInTimeZone(`${year}-12-31`, tz, true).getTime();
  const inYear = listed.filter((post) => {
    const at = new Date(post.timestamp).getTime();
    return at >= since && at <= until;
  });

  report({ step: "insights", done: 0, total: inYear.length });
  const posts = await cachedFresh(
    () =>
      readInsights(account, inYear, (done) =>
        report({ step: "insights", done, total: inYear.length }),
      ),
    ["wrapped-api-insights", account.id, String(year), tz],
    { ttlSeconds: CACHE_SECONDS, tags: tags(account) },
  );

  // The API only knows today's total, so the review shows that, not growth.
  report({ step: "followers" });
  const followersCount = await cachedFresh(
    () => getFollowersCount(account.id, decryptToken(account.accessToken)),
    ["wrapped-api-followers", account.id],
    { ttlSeconds: CACHE_SECONDS, tags: tags(account) },
  );

  report({ step: "profile" });
  const avatar = await cachedFresh(() => readAvatar(account), ["wrapped-api-avatar", account.id], {
    ttlSeconds: CACHE_SECONDS,
    tags: tags(account),
  });

  const review = computeYearReview({
    year,
    username: account.username,
    posts: posts.map((post) => ({ ...post, timestamp: new Date(post.timestamp) })),
    followersCount,
    timezone: tz,
    now,
  });
  return { years, year, review, avatar };
}
