import assert from "node:assert/strict";
import test from "node:test";
import { computeYearReview, pickPersona } from "../lib/year-review-core.ts";

const TZ = "Asia/Taipei";
const NOW = new Date("2026-12-02T04:00:00.000Z");

function post(id, timestamp, views, fields = {}) {
  return {
    id,
    text: `post ${id}`,
    timestamp: new Date(timestamp),
    permalink: `https://www.threads.com/@someone/post/${id}`,
    views,
    likes: views / 10,
    replies: views / 100,
    reposts: 0,
    quotes: 0,
    shares: 0,
    ...fields,
  };
}

const review = (posts, snapshots = [], options = {}) =>
  computeYearReview({
    year: 2026,
    username: "someone",
    posts,
    snapshots,
    timezone: TZ,
    now: NOW,
    ...options,
  });

test("posts count by their local calendar day, so the year's edges follow the time zone", () => {
  const result = review([
    // 31 December 2025 at 23:30 in Taipei: last year.
    post("old", "2025-12-31T15:30:00Z", 100),
    // 1 January 2026 at 00:30 in Taipei, still 2025 in UTC.
    post("first", "2025-12-31T16:30:00Z", 200),
    post("mid", "2026-06-15T01:00:00Z", 1000),
  ]);
  assert.equal(result.posts, 2);
  assert.equal(result.totals.views, 1200);
  assert.equal(result.monthly[0].posts, 1);
  assert.equal(result.monthly[5].views, 1000);
  assert.equal(result.bestMonth, 6);
  assert.equal(result.daily.length, 365);
  assert.equal(result.daily[0], 1);
  assert.equal(result.isComplete, false);
  assert.equal(result.through, "2026-12-02");
});

test("streaks, active days and top posts", () => {
  const result = review([
    post("a", "2026-03-01T01:00:00Z", 10),
    post("b", "2026-03-02T01:00:00Z", 30),
    post("c", "2026-03-02T05:00:00Z", 20),
    post("d", "2026-03-03T01:00:00Z", 50),
    post("e", "2026-03-10T01:00:00Z", 40),
  ]);
  assert.equal(result.activeDays, 4);
  assert.equal(result.longestStreak, 3);
  assert.deepEqual(
    result.topPosts.map((p) => p.id),
    ["d", "e", "b", "c", "a"],
  );
  assert.equal(result.topPosts[0].date, "2026-03-03");
});

test("posting habits read the hour and weekday in the dashboard's zone", () => {
  // 01:00 UTC is 9 AM in Taipei; 2026-03-02 is a Monday.
  const posts = Array.from({ length: 12 }, (_, i) =>
    post(`p${i}`, new Date(Date.UTC(2026, 2, 2 + i * 7, 1)), i < 3 ? 10 : 100),
  );
  posts.push(post("late", "2026-03-04T13:00:00Z", 5000));
  const result = review(posts);
  assert.equal(result.habits.topHour, 9);
  assert.equal(result.habits.topWeekday, 1);
  assert.equal(result.habits.hourCounts[21], 1);
  // A single 9 PM post can't beat an hour backed by enough posts.
  assert.equal(result.habits.bestHour, 9);
});

test("too few posts leave the best hour unclaimed", () => {
  assert.equal(review([post("a", "2026-03-01T01:00:00Z", 10)]).habits.bestHour, null);
});

test("follower growth opens on the snapshot from the day before the year", () => {
  const result = review(
    [post("a", "2026-03-01T01:00:00Z", 10)],
    [
      { date: "2025-12-30", followers: 90 },
      { date: "2025-12-31", followers: 100 },
      { date: "2026-01-01", followers: 110 },
      { date: "2026-12-01", followers: 250 },
    ],
  );
  assert.deepEqual(
    { start: result.followers.start, end: result.followers.end, net: result.followers.net },
    { start: 100, end: 250, net: 150 },
  );
  assert.equal(result.followers.from, "2026-01-01");
  assert.deepEqual(result.followers.series, [100, 110, 250]);
});

test("one synced day is not a growth curve", () => {
  const result = review(
    [post("a", "2026-03-01T01:00:00Z", 10)],
    [{ date: "2026-11-01", followers: 5 }],
  );
  assert.equal(result.followers, null);
});

test("a finished year runs through December 31", () => {
  const result = review([post("a", "2025-03-01T01:00:00Z", 10)], [], { year: 2025 });
  assert.equal(result.isComplete, true);
  assert.equal(result.through, "2025-12-31");
});

test("a year without posts has nothing to rank", () => {
  const result = review([]);
  assert.equal(result.posts, 0);
  assert.equal(result.bestMonth, null);
  assert.equal(result.engagementRate, null);
  assert.equal(result.habits.topHour, null);
});

test("the persona reads the streak first, then the replies, then the usual hour", () => {
  const base = { longestStreak: 3, likes: 1000, replies: 10, topHour: 9 };
  assert.equal(pickPersona({ ...base, longestStreak: 30 }), "streak");
  assert.equal(pickPersona({ ...base, replies: 400 }), "conversation");
  // A handful of replies is not a conversation, however few the likes.
  assert.equal(pickPersona({ ...base, likes: 2, replies: 5 }), "earlyBird");
  assert.equal(pickPersona({ ...base, topHour: 12 }), "lunch");
  assert.equal(pickPersona({ ...base, topHour: 15 }), "afternoon");
  assert.equal(pickPersona({ ...base, topHour: 20 }), "primeTime");
  assert.equal(pickPersona({ ...base, topHour: 2 }), "nightOwl");
  assert.equal(pickPersona({ ...base, topHour: null }), null);
});
