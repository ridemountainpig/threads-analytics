// The year-in-review numbers, as a pure function of synced rows so the client
// story, the video it records and the tests all read the same shape.

export interface YearReviewPost {
  id: string;
  text: string;
  timestamp: Date;
  permalink: string;
  views: number;
  likes: number;
  replies: number;
  reposts: number;
  quotes: number;
  shares: number;
}

export interface YearReviewTopPost {
  id: string;
  text: string;
  date: string;
  permalink: string;
  views: number;
  likes: number;
  replies: number;
  reposts: number;
}

export const PERSONAS = [
  "streak",
  "conversation",
  "earlyBird",
  "lunch",
  "afternoon",
  "primeTime",
  "nightOwl",
] as const;
export type Persona = (typeof PERSONAS)[number];

/** A playful one-word read of the year: the streak, the replies, or else the usual hour. */
export function pickPersona(input: {
  longestStreak: number;
  likes: number;
  replies: number;
  topHour: number | null;
}): Persona | null {
  if (input.longestStreak >= STREAK_PERSONA_DAYS) return "streak";
  if (
    input.replies >= CONVERSATION_MIN_REPLIES &&
    input.replies >= input.likes * CONVERSATION_RATIO
  ) {
    return "conversation";
  }
  const hour = input.topHour;
  if (hour === null) return null;
  if (hour >= 5 && hour <= 10) return "earlyBird";
  if (hour >= 11 && hour <= 13) return "lunch";
  if (hour >= 14 && hour <= 17) return "afternoon";
  if (hour >= 18 && hour <= 21) return "primeTime";
  return "nightOwl";
}

export interface YearReview {
  year: number;
  username: string;
  /** False while the year is still running; `through` is then today. */
  isComplete: boolean;
  through: string;
  posts: number;
  activeDays: number;
  longestStreak: number;
  /** Posts per calendar day, January 1 first (365 or 366 entries). */
  daily: number[];
  totals: {
    views: number;
    likes: number;
    replies: number;
    reposts: number;
    quotes: number;
    shares: number;
  };
  /** Likes, replies, reposts and quotes per view, in percent. */
  engagementRate: number | null;
  /** Twelve entries, January first: views of posts published that month, and their count. */
  monthly: Array<{ views: number; posts: number }>;
  /** 1–12, or null without posts. */
  bestMonth: number | null;
  topPosts: YearReviewTopPost[];
  persona: Persona | null;
  habits: {
    hourCounts: number[];
    /** Sunday first, like Date#getDay. */
    weekdayCounts: number[];
    topHour: number | null;
    topWeekday: number | null;
    /** The hour whose posts had the highest median views, once enough posts back it. */
    bestHour: number | null;
  };
  followers: {
    start: number;
    end: number;
    net: number;
    from: string;
    to: string;
    /** Evenly sampled counts from `from` to `to`, for the growth curve. */
    series: number[];
  } | null;
}

const TOP_POSTS = 5;
/** A run this long names the year a streak year, whatever the posting hour. */
const STREAK_PERSONA_DAYS = 30;
/** Replies per like that make the posts read as conversations. */
const CONVERSATION_RATIO = 0.4;
const CONVERSATION_MIN_REPLIES = 50;
const PREVIEW_LENGTH = 160;
const SERIES_POINTS = 60;
/** Posts an hour needs before its median can be called the best. */
const BEST_HOUR_MIN_POSTS = 3;
const BEST_HOUR_MIN_TOTAL = 12;
const MS_PER_DAY = 86_400_000;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const formatters = new Map<string, Intl.DateTimeFormat>();
function localParts(date: Date, tz: string) {
  let format = formatters.get(tz);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    });
    formatters.set(tz, format);
  }
  const parts = Object.fromEntries(format.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    month: Number(parts.month),
    hour: Number(parts.hour) % 24,
    weekday: WEEKDAYS.indexOf(parts.weekday),
  };
}

const preview = (text: string) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > PREVIEW_LENGTH ? `${flat.slice(0, PREVIEW_LENGTH).trimEnd()}…` : flat;
};

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function argMax(values: number[]): number | null {
  let best: number | null = null;
  values.forEach((value, i) => {
    if (value > 0 && (best === null || value > values[best]!)) best = i;
  });
  return best;
}

function longestRun(dateKeys: string[]) {
  const days = [...new Set(dateKeys)].sort().map((key) => Date.parse(`${key}T00:00:00Z`));
  let longest = 0;
  let run = 0;
  days.forEach((day, i) => {
    run = i > 0 && day - days[i - 1]! === MS_PER_DAY ? run + 1 : 1;
    longest = Math.max(longest, run);
  });
  return longest;
}

function sample(values: number[], points: number) {
  if (values.length <= points) return values;
  return Array.from(
    { length: points },
    (_, i) => values[Math.round((i * (values.length - 1)) / (points - 1))]!,
  );
}

export function computeYearReview(input: {
  year: number;
  username: string;
  posts: YearReviewPost[];
  /** Daily follower counts keyed by calendar day, sorted by date. */
  snapshots: Array<{ date: string; followers: number }>;
  timezone: string;
  now?: Date;
}): YearReview {
  const { year, timezone: tz } = input;
  const now = input.now ?? new Date();
  const today = localParts(now, tz).date;
  const first = `${year}-01-01`;
  const last = `${year}-12-31`;

  const posts = input.posts
    .map((post) => ({ post, local: localParts(post.timestamp, tz) }))
    .filter(({ local }) => local.date >= first && local.date <= last);

  const totals = { views: 0, likes: 0, replies: 0, reposts: 0, quotes: 0, shares: 0 };
  const monthly = Array.from({ length: 12 }, () => ({ views: 0, posts: 0 }));
  const hourCounts = Array<number>(24).fill(0);
  const weekdayCounts = Array<number>(7).fill(0);
  const viewsByHour = Array.from({ length: 24 }, () => [] as number[]);
  const yearStart = Date.UTC(year, 0, 1);
  const daily = Array<number>((Date.UTC(year + 1, 0, 1) - yearStart) / MS_PER_DAY).fill(0);
  for (const { post, local } of posts) {
    for (const key of Object.keys(totals) as Array<keyof typeof totals>) totals[key] += post[key];
    monthly[local.month - 1]!.views += post.views;
    monthly[local.month - 1]!.posts += 1;
    hourCounts[local.hour]! += 1;
    if (local.weekday >= 0) weekdayCounts[local.weekday]! += 1;
    viewsByHour[local.hour]!.push(post.views);
    daily[(Date.parse(`${local.date}T00:00:00Z`) - yearStart) / MS_PER_DAY]! += 1;
  }

  const engaged = totals.likes + totals.replies + totals.reposts + totals.quotes;
  const hourMedians = viewsByHour.map((views) =>
    views.length >= BEST_HOUR_MIN_POSTS ? median(views) : 0,
  );

  const topPosts = [...posts]
    .sort((a, b) => b.post.views - a.post.views || +a.post.timestamp - +b.post.timestamp)
    .slice(0, TOP_POSTS)
    .map(({ post, local }) => ({
      id: post.id,
      text: preview(post.text),
      date: local.date,
      permalink: post.permalink,
      views: post.views,
      likes: post.likes,
      replies: post.replies,
      reposts: post.reposts,
    }));

  // Each snapshot holds its day's closing count, so the year opens on the one
  // dated the day before it when that sync happened.
  const opening = input.snapshots.filter((s) => s.date < first).at(-1) ?? null;
  const inYear = input.snapshots.filter((s) => s.date >= first && s.date <= last);
  const curve = opening ? [opening, ...inYear] : inYear;
  const followers =
    curve.length >= 2
      ? {
          start: curve[0]!.followers,
          end: curve.at(-1)!.followers,
          net: curve.at(-1)!.followers - curve[0]!.followers,
          from: inYear[0]!.date,
          to: curve.at(-1)!.date,
          series: sample(
            curve.map((s) => s.followers),
            SERIES_POINTS,
          ),
        }
      : null;

  const topHour = argMax(hourCounts);
  const longestStreak = longestRun(posts.map(({ local }) => local.date));

  return {
    year,
    username: input.username,
    isComplete: today > last,
    through: today > last ? last : today,
    posts: posts.length,
    activeDays: new Set(posts.map(({ local }) => local.date)).size,
    longestStreak,
    daily,
    totals,
    engagementRate: totals.views > 0 ? Math.round((engaged / totals.views) * 10_000) / 100 : null,
    monthly,
    bestMonth: (() => {
      const best = argMax(monthly.map((m) => m.views));
      return best === null ? null : best + 1;
    })(),
    topPosts,
    persona: pickPersona({ longestStreak, likes: totals.likes, replies: totals.replies, topHour }),
    habits: {
      hourCounts,
      weekdayCounts,
      topHour,
      topWeekday: argMax(weekdayCounts),
      bestHour: posts.length >= BEST_HOUR_MIN_TOTAL ? argMax(hourMedians) : null,
    },
    followers,
  };
}
