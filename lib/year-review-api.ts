import "server-only";

import { cachedFresh } from "./fresh-cache";
import { createLimiter } from "./concurrency";
import { decryptToken } from "./crypto";
import { getDateString } from "./analytics";
import { getFollowersCount, getPostInsights, getPosts, type ThreadsPost } from "./threads-api";
import { computeYearReview, type YearReview, type YearReviewPost } from "./year-review-core";
import { parseDateOnlyInTimeZone } from "./time-range";

/**
 * The year in review read live from the Threads API rather than from the
 * synced database: the posts list for the year, then each post's insights.
 * Results are cached for an hour per account and year, so reopening the page
 * or switching layouts doesn't spend hundreds of API calls each time.
 */

const CACHE_SECONDS = 60 * 60;
// A year of daily posting is a few pages; this only stops a runaway cursor.
const MAX_PAGES = 200;
// Insights are one request per post; keep a handful in flight at once.
const INSIGHT_CONCURRENCY = 6;

interface ApiAccount {
  id: string;
  username: string;
  accessToken: string;
}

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

/**
 * Every post on the account, newest first, as the API lists it. Paging stops
 * once a page reaches back past `stopBefore` (ms), when one is given.
 */
async function listPosts(account: ApiAccount, stopBefore?: number): Promise<ThreadsPost[]> {
  const token = decryptToken(account.accessToken);
  const out: ThreadsPost[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const { posts, nextCursor } = await getPosts(account.id, token, cursor);
    out.push(...posts);
    const oldest = posts.at(-1);
    if (!nextCursor) break;
    if (stopBefore !== undefined && oldest && new Date(oldest.timestamp).getTime() < stopBefore) {
      break;
    }
    cursor = nextCursor;
  }
  return out;
}

/** Calendar years, newest first, from the account's first post to this year. */
export async function listReviewYearsFromApi(account: ApiAccount, tz: string, now = new Date()) {
  const timestamps = await cachedFresh(
    async () => (await listPosts(account)).map((post) => post.timestamp),
    ["wrapped-api-years", account.id],
    { ttlSeconds: CACHE_SECONDS, tags: [`wrapped-api:${account.id}`] },
  );
  if (timestamps.length === 0) return [];
  const years = timestamps.map((t) => Number(getDateString(new Date(t), tz).slice(0, 4)));
  const from = Math.min(...years);
  const to = Math.min(Math.max(...years), Number(getDateString(now, tz).slice(0, 4)));
  return Array.from({ length: to - from + 1 }, (_, i) => to - i);
}

async function fetchYearPosts(account: ApiAccount, year: number, tz: string) {
  const since = parseDateOnlyInTimeZone(`${year}-01-01`, tz, false).getTime();
  const until = parseDateOnlyInTimeZone(`${year}-12-31`, tz, true).getTime();
  const listed = (await listPosts(account, since)).filter((post) => {
    const at = new Date(post.timestamp).getTime();
    return at >= since && at <= until;
  });

  const token = decryptToken(account.accessToken);
  const limit = createLimiter(INSIGHT_CONCURRENCY);
  return Promise.all(
    listed.map((post) =>
      limit(async (): Promise<CachedPost> => {
        // A post whose insights can't be read still counts as a post; its
        // figures read as zero rather than failing the whole review.
        const insights = await getPostInsights(post.id, token);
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

/** Everything the year-in-review story shows, read from the Threads API. */
export async function loadYearReviewFromApi(options: {
  account: ApiAccount;
  year: number;
  timezone: string;
  now?: Date;
}): Promise<YearReview> {
  const { account, year, timezone: tz } = options;
  const now = options.now ?? new Date();
  const [posts, followersCount] = await Promise.all([
    cachedFresh(
      () => fetchYearPosts(account, year, tz),
      ["wrapped-api-posts", account.id, String(year), tz],
      { ttlSeconds: CACHE_SECONDS, tags: [`wrapped-api:${account.id}`] },
    ),
    // The API only knows today's total, so the review shows that, not growth.
    cachedFresh(
      () => getFollowersCount(account.id, decryptToken(account.accessToken)),
      ["wrapped-api-followers", account.id],
      { ttlSeconds: CACHE_SECONDS, tags: [`wrapped-api:${account.id}`] },
    ),
  ]);
  return computeYearReview({
    year,
    username: account.username,
    posts: posts.map((post): YearReviewPost => ({ ...post, timestamp: new Date(post.timestamp) })),
    followersCount,
    timezone: tz,
    now,
  });
}
