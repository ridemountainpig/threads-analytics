import "server-only";

import { db } from "./db";
import { getDateString } from "./analytics";
import { computeYearReview, type YearReviewPost, type YearReview } from "./year-review-core";
import { parseDateOnlyInTimeZone } from "./time-range";

export * from "./year-review-core";

/** Calendar years, newest first, that have at least one post in `tz`. */
export async function listReviewYears(accountId: string, tz: string, now = new Date()) {
  const where = { accountId, mediaType: { not: "REPOST_FACADE" } };
  const [first, last] = await Promise.all([
    db.post.findFirst({ where, orderBy: { timestamp: "asc" }, select: { timestamp: true } }),
    db.post.findFirst({ where, orderBy: { timestamp: "desc" }, select: { timestamp: true } }),
  ]);
  if (!first || !last) return [];
  const from = Number(getDateString(first.timestamp, tz).slice(0, 4));
  const to = Math.min(
    Number(getDateString(last.timestamp, tz).slice(0, 4)),
    Number(getDateString(now, tz).slice(0, 4)),
  );
  return Array.from({ length: to - from + 1 }, (_, i) => to - i);
}

/** Everything the year-in-review story shows, read from synced data only. */
export async function loadYearReview(options: {
  account: { id: string; username: string };
  year: number;
  timezone: string;
  now?: Date;
}): Promise<YearReview> {
  const { account, year, timezone: tz } = options;
  const now = options.now ?? new Date();
  const since = parseDateOnlyInTimeZone(`${year}-01-01`, tz, false);
  const until = parseDateOnlyInTimeZone(`${year}-12-31`, tz, true);

  const [posts, snapshots] = await Promise.all([
    db.post.findMany({
      where: {
        accountId: account.id,
        mediaType: { not: "REPOST_FACADE" },
        timestamp: { gte: since, lte: until },
      },
      orderBy: { timestamp: "asc" },
      select: {
        id: true,
        text: true,
        timestamp: true,
        permalink: true,
        views: true,
        likes: true,
        replies: true,
        reposts: true,
        quotes: true,
        shares: true,
      },
    }),
    // Snapshot dates are DEFAULT_TZ calendar days; the one dated the day before
    // the year opens it (each holds that day's closing count).
    db.followerSnapshot.findMany({
      where: {
        accountId: account.id,
        date: {
          gte: new Date(`${year - 1}-12-31T00:00:00.000Z`),
          lte: new Date(`${year}-12-31T00:00:00.000Z`),
        },
      },
      orderBy: { date: "asc" },
      select: { date: true, followersCount: true },
    }),
  ]);

  return computeYearReview({
    year,
    username: account.username,
    posts: posts as YearReviewPost[],
    snapshots: snapshots.map((s) => ({
      date: s.date.toISOString().slice(0, 10),
      followers: s.followersCount,
    })),
    timezone: tz,
    now,
  });
}
