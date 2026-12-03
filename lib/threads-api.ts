import { isHiddenStatus, type ConversationReply } from "./today-replies";

const BASE_URL = "https://graph.threads.net/v1.0";
// Token renewal sits outside the versioned graph path.
const AUTH_BASE_URL = "https://graph.threads.net";

// Cap each request so a stalled connection to Threads can't hang forever while
// the sync holds the Postgres advisory lock (freezing all other syncs).
const REQUEST_TIMEOUT_MS = 20_000;

export interface ThreadsUser {
  id: string;
  username: string;
}

export interface ThreadsPost {
  id: string;
  text: string;
  timestamp: string;
  media_type: "TEXT" | "IMAGE" | "VIDEO" | "CAROUSEL_ALBUM" | "AUDIO" | "REPOST_FACADE";
  permalink: string;
}

export interface PostInsights {
  views: number;
  likes: number;
  replies: number;
  reposts: number;
  quotes: number;
  shares: number;
}

export interface UserInsights {
  views: Array<{ end_time: string; value: number }>;
  totalLikes: number;
  totalReplies: number;
  totalReposts: number;
  totalQuotes: number;
}

export type DemographicBreakdown = "country" | "city" | "age" | "gender";

export const DEMOGRAPHIC_BREAKDOWNS: readonly DemographicBreakdown[] = [
  "country",
  "city",
  "age",
  "gender",
];

export interface DemographicEntry {
  key: string;
  value: number;
}

export interface DemographicBreakdownData {
  /**
   * Sum of every entry the API returned, taken before `entries` is truncated —
   * shares must be computed against the real total, not against the stored top
   * slice, or a long tail silently inflates every percentage.
   */
  total: number;
  entries: DemographicEntry[];
}

export type FollowerDemographics = Record<DemographicBreakdown, DemographicBreakdownData>;

/** The API refuses follower_demographics below this follower count. */
export const DEMOGRAPHICS_MIN_FOLLOWERS = 100;

/** Keeps one snapshot's JSON bounded — city/country tails are long and unread. */
const DEMOGRAPHIC_ENTRY_LIMIT = 50;

export class TokenExpiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TokenExpiredError";
  }
}

/** The token was minted without threads_read_replies, so no reply endpoint works. */
export class MissingReplyPermissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MissingReplyPermissionError";
  }
}

/**
 * Raises TokenExpiredError when an error body carries Meta's code 190, which
 * covers an expired token as well as one the user revoked or invalidated by
 * changing their password. Non-JSON and other error codes fall through so the
 * caller can report them as ordinary failures.
 */
function throwIfTokenExpired(body: string): void {
  let parsed: { error?: { code?: number; message?: string } };
  try {
    parsed = JSON.parse(body);
  } catch {
    return;
  }
  if (parsed?.error?.code === 190) {
    throw new TokenExpiredError(
      parsed.error.message ?? "Access token has expired. Please reconnect your Threads account.",
    );
  }
}

async function apiGet<T>(path: string, params: Record<string, string>): Promise<T> {
  const url = new URL(`${BASE_URL}${path}`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!res.ok) {
    const body = await res.text();
    throwIfTokenExpired(body);
    throw new Error(`Threads API error ${res.status} at ${path}: ${body}`);
  }
  return res.json() as Promise<T>;
}

export interface RefreshedToken {
  accessToken: string;
  expiresAt: Date;
}

/**
 * Renews a long-lived token for another 60 days.
 *
 * Threads offers no way to inspect a token, so the `expires_in` returned here
 * is the only authoritative source for how much life one has left — everything
 * else is guesswork from when the token was pasted in. The token must be at
 * least 24 hours old and unexpired; younger ones are rejected, which callers
 * should treat as "try again later" rather than as a bad token.
 */
export async function refreshLongLivedToken(accessToken: string): Promise<RefreshedToken> {
  const url = new URL(`${AUTH_BASE_URL}/refresh_access_token`);
  url.searchParams.set("grant_type", "th_refresh_token");
  url.searchParams.set("access_token", accessToken);

  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  const body = await res.text();

  if (!res.ok) {
    throwIfTokenExpired(body);
    throw new Error(`Threads token refresh failed ${res.status}: ${body}`);
  }

  let data: { access_token?: string; expires_in?: number };
  try {
    data = JSON.parse(body);
  } catch {
    throw new Error(`Threads token refresh returned a non-JSON body: ${body}`);
  }
  if (!data.access_token || typeof data.expires_in !== "number") {
    throw new Error(`Threads token refresh returned an unexpected payload: ${body}`);
  }

  return {
    accessToken: data.access_token,
    expiresAt: new Date(Date.now() + data.expires_in * 1000),
  };
}

/** The profile picture's URL on the Threads CDN, or null when there is none. */
export async function getProfilePictureUrl(accessToken: string): Promise<string | null> {
  const data = await apiGet<{ threads_profile_picture_url?: string }>("/me", {
    fields: "threads_profile_picture_url",
    access_token: accessToken,
  });
  return data.threads_profile_picture_url || null;
}

export async function getUser(accessToken: string): Promise<ThreadsUser> {
  const data = await apiGet<{ id: string; username: string }>("/me", {
    fields: "id,username",
    access_token: accessToken,
  });
  return { id: data.id, username: data.username };
}

export async function getPosts(
  userId: string,
  accessToken: string,
  after?: string,
): Promise<{ posts: ThreadsPost[]; nextCursor?: string }> {
  interface PostsResponse {
    data: Array<{
      id: string;
      text?: string;
      timestamp: string;
      media_type: "TEXT" | "IMAGE" | "VIDEO" | "CAROUSEL_ALBUM" | "AUDIO" | "REPOST_FACADE";
      permalink?: string;
    }>;
    paging?: { cursors?: { after?: string }; next?: string };
  }

  const params: Record<string, string> = {
    fields: "id,text,timestamp,media_type,permalink",
    limit: "100",
    access_token: accessToken,
  };
  if (after) params["after"] = after;

  const data = await apiGet<PostsResponse>(`/${userId}/threads`, params);

  const posts: ThreadsPost[] = (data.data ?? [])
    .filter((p) => p.media_type !== "REPOST_FACADE" && Boolean(p.timestamp))
    .map((p) => ({
      id: p.id,
      text: p.text ?? "",
      timestamp: p.timestamp,
      media_type: p.media_type ?? "TEXT",
      permalink: p.permalink ?? "",
    }));

  const nextCursor =
    data.paging?.cursors?.after && data.paging.next ? data.paging.cursors.after : undefined;
  return { posts, nextCursor };
}

export async function getPostInsights(
  postId: string,
  accessToken: string,
): Promise<PostInsights | null> {
  interface InsightsResponse {
    data: Array<{
      name: string;
      values?: Array<{ value: number }>;
      total_value?: { value: number };
    }>;
  }

  try {
    const data = await apiGet<InsightsResponse>(`/${postId}/insights`, {
      metric: "views,likes,replies,reposts,quotes,shares",
      access_token: accessToken,
    });

    const getValue = (name: string): number => {
      const item = (data.data ?? []).find((d) => d.name === name);
      if (!item) return 0;
      if (item.total_value !== undefined) return item.total_value.value ?? 0;
      if (item.values && item.values.length > 0) return item.values[0]?.value ?? 0;
      return 0;
    };

    return {
      views: getValue("views"),
      likes: getValue("likes"),
      replies: getValue("replies"),
      reposts: getValue("reposts"),
      quotes: getValue("quotes"),
      shares: getValue("shares"),
    };
  } catch (err) {
    if (err instanceof TokenExpiredError) throw err;
    console.warn(
      `[threads-api] getPostInsights failed for ${postId}:`,
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}

export async function getFollowersCount(
  userId: string,
  accessToken: string,
): Promise<number | null> {
  interface FollowersResponse {
    data: Array<{ name: string; total_value?: { value: number } }>;
  }

  try {
    const data = await apiGet<FollowersResponse>(`/${userId}/threads_insights`, {
      metric: "followers_count",
      access_token: accessToken,
    });
    const metric = (data.data ?? []).find((d) => d.name === "followers_count");
    return metric?.total_value?.value ?? null;
  } catch (err) {
    if (err instanceof TokenExpiredError) throw err;
    console.warn(
      `[threads-api] getFollowersCount failed for ${userId}:`,
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}

/**
 * Fetches follower_demographics once per breakdown — the API takes exactly one
 * `breakdown` value per call. Returns null when every breakdown fails (most
 * often: the profile is under DEMOGRAPHICS_MIN_FOLLOWERS), and otherwise
 * whatever subset came back, so one bad dimension can't discard the rest.
 */
export async function getFollowerDemographics(
  userId: string,
  accessToken: string,
): Promise<FollowerDemographics | null> {
  interface DemographicsResponse {
    data: Array<{
      name: string;
      total_value?: {
        breakdowns?: Array<{
          dimension_keys?: string[];
          results?: Array<{ dimension_values?: string[]; value?: number }>;
        }>;
      };
    }>;
  }

  const fetchBreakdown = async (
    breakdown: DemographicBreakdown,
  ): Promise<DemographicBreakdownData | null> => {
    try {
      const data = await apiGet<DemographicsResponse>(`/${userId}/threads_insights`, {
        metric: "follower_demographics",
        breakdown,
        access_token: accessToken,
      });
      const metric = (data.data ?? []).find((d) => d.name === "follower_demographics");
      const results = metric?.total_value?.breakdowns?.[0]?.results ?? [];
      const all = results
        // One breakdown per request means one dimension value per result, but
        // joining keeps multi-dimension responses readable instead of dropping
        // everything past the first.
        .map((r) => ({ key: (r.dimension_values ?? []).join(", "), value: r.value ?? 0 }))
        .filter((entry) => entry.key !== "")
        .sort((a, b) => b.value - a.value);
      return {
        total: all.reduce((sum, entry) => sum + entry.value, 0),
        entries: all.slice(0, DEMOGRAPHIC_ENTRY_LIMIT),
      };
    } catch (err) {
      if (err instanceof TokenExpiredError) throw err;
      console.warn(
        `[threads-api] getFollowerDemographics(${breakdown}) failed for ${userId}:`,
        err instanceof Error ? err.message : err,
      );
      return null;
    }
  };

  const results = await Promise.all(DEMOGRAPHIC_BREAKDOWNS.map(fetchBreakdown));
  if (results.every((entries) => entries === null)) return null;

  const demographics = {} as FollowerDemographics;
  DEMOGRAPHIC_BREAKDOWNS.forEach((breakdown, i) => {
    demographics[breakdown] = results[i] ?? { total: 0, entries: [] };
  });
  return demographics;
}

export interface ThreadsReply {
  id: string;
  username: string;
  text: string;
  timestamp: string;
  permalink: string;
}

function isMissingReplyPermission(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.message.includes("threads_read_replies") || /"code":10\b/.test(err.message))
  );
}

export interface ThreadsUserReply {
  id: string;
  text: string;
  timestamp: string;
  media_type: string;
  permalink: string;
  // Null under another account's post: Threads leaves root_post and replied_to out there.
  rootPostId: string | null;
  repliedToId: string | null;
}

/**
 * One page of every reply the user has written — under their own posts and
 * under anyone else's. Sorting them into thread continuations is the caller's
 * job (see lib/thread-replies.ts). `since` is a unix timestamp in seconds.
 */
export async function getUserReplies(
  userId: string,
  accessToken: string,
  options: { since?: number; after?: string } = {},
): Promise<{ replies: ThreadsUserReply[]; nextCursor?: string }> {
  interface RepliesResponse {
    data: Array<{
      id: string;
      text?: string;
      timestamp?: string;
      media_type?: string;
      permalink?: string;
      root_post?: { id?: string };
      replied_to?: { id?: string };
    }>;
    paging?: { cursors?: { after?: string }; next?: string };
  }

  const params: Record<string, string> = {
    fields: "id,text,timestamp,media_type,permalink,root_post,replied_to",
    limit: "100",
    access_token: accessToken,
  };
  if (options.since !== undefined) params["since"] = String(options.since);
  if (options.after) params["after"] = options.after;

  let data: RepliesResponse;
  try {
    data = await apiGet<RepliesResponse>(`/${userId}/replies`, params);
  } catch (err) {
    if (isMissingReplyPermission(err))
      throw new MissingReplyPermissionError((err as Error).message);
    throw err;
  }

  const replies: ThreadsUserReply[] = [];
  for (const r of data.data ?? []) {
    if (!r.timestamp) continue;
    replies.push({
      id: r.id,
      text: r.text ?? "",
      timestamp: r.timestamp,
      media_type: r.media_type ?? "TEXT_POST",
      permalink: r.permalink ?? "",
      rootPostId: r.root_post?.id ?? null,
      repliedToId: r.replied_to?.id ?? null,
    });
  }

  const nextCursor =
    data.paging?.cursors?.after && data.paging.next ? data.paging.cursors.after : undefined;
  return { replies, nextCursor };
}

// 100 pages × limit 100 ≈ 10k replies; past that a giveaway draw is stale data
// anyway and the loop must not spin on the rate limit.
const REPLY_PAGE_LIMIT = 100;

interface ConversationItem {
  id: string;
  username?: string;
  text?: string;
  timestamp?: string;
  permalink?: string;
  replied_to?: { id?: string };
  is_reply_owned_by_me?: boolean;
  hide_status?: string;
}

async function fetchConversation(
  mediaId: string,
  accessToken: string,
  fields: string,
  maxPages: number,
): Promise<{ items: ConversationItem[]; truncated: boolean }> {
  interface ConversationResponse {
    data: ConversationItem[];
    paging?: { cursors?: { after?: string }; next?: string };
  }

  const items: ConversationItem[] = [];
  let after: string | undefined;

  for (let page = 0; page < maxPages; page++) {
    const params: Record<string, string> = { fields, limit: "100", access_token: accessToken };
    if (after) params["after"] = after;

    let data: ConversationResponse;
    try {
      data = await apiGet<ConversationResponse>(`/${mediaId}/conversation`, params);
    } catch (err) {
      if (isMissingReplyPermission(err))
        throw new MissingReplyPermissionError((err as Error).message);
      throw err;
    }

    items.push(...(data.data ?? []));
    after = data.paging?.cursors?.after && data.paging.next ? data.paging.cursors.after : undefined;
    if (!after) return { items, truncated: false };
  }

  return { items, truncated: true };
}

/**
 * Fetches every reply (all nesting depths) under one of the user's own root
 * posts via /{media_id}/conversation. Replies from private profiles come back
 * without a username and are dropped — they can't be credited to an entrant.
 */
export async function getAllReplies(
  mediaId: string,
  accessToken: string,
): Promise<{ replies: ThreadsReply[]; truncated: boolean }> {
  const { items, truncated } = await fetchConversation(
    mediaId,
    accessToken,
    "id,username,text,timestamp,permalink",
    REPLY_PAGE_LIMIT,
  );
  const replies: ThreadsReply[] = [];
  for (const r of items) {
    if (!r.username || !r.timestamp) continue;
    replies.push({
      id: r.id,
      username: r.username,
      text: r.text ?? "",
      timestamp: r.timestamp,
      permalink: r.permalink ?? "",
    });
  }
  return { replies, truncated };
}

// Keeps a viral post from paging through the rate limit on every load.
const CONVERSATION_PAGE_LIMIT = 10;

export async function getConversation(
  mediaId: string,
  accessToken: string,
): Promise<{ replies: ConversationReply[]; truncated: boolean }> {
  const { items, truncated } = await fetchConversation(
    mediaId,
    accessToken,
    "id,username,text,timestamp,permalink,replied_to,is_reply_owned_by_me,hide_status",
    CONVERSATION_PAGE_LIMIT,
  );
  const replies: ConversationReply[] = [];
  for (const r of items) {
    // Threads writes "+0000" offsets, which some browsers can't parse.
    const time = r.timestamp ? new Date(r.timestamp) : null;
    if (!time || isNaN(time.getTime())) continue;
    replies.push({
      id: r.id,
      username: r.username ?? null,
      text: r.text ?? "",
      timestamp: time.toISOString(),
      permalink: r.permalink ?? "",
      repliedToId: r.replied_to?.id ?? null,
      ownedByMe: r.is_reply_owned_by_me === true,
      hidden: isHiddenStatus(r.hide_status),
    });
  }
  return { replies, truncated };
}

export async function getUserInsights(
  userId: string,
  accessToken: string,
  since: number,
  until: number,
): Promise<UserInsights> {
  interface InsightsResponse {
    data: Array<{
      name: string;
      period: string;
      values?: Array<{ end_time: string; value: number }>;
      total_value?: { value: number };
      title: string;
    }>;
  }

  const data = await apiGet<InsightsResponse>("/me/threads_insights", {
    metric: "views,likes,replies,reposts,quotes",
    since: String(since),
    until: String(until),
    period: "day",
    access_token: accessToken,
  });

  const getMetric = (name: string) => (data.data ?? []).find((d) => d.name === name);
  // Threads also returns the daily bucket that ends before `since`; it belongs to
  // the previous range, and counting it would give adjacent ranges a shared day.
  const inRange = (v: { end_time: string }) => new Date(v.end_time).getTime() > since * 1000;

  const viewsMetric = getMetric("views");
  const views: Array<{ end_time: string; value: number }> =
    viewsMetric?.values?.filter(inRange).map((v) => ({ end_time: v.end_time, value: v.value })) ??
    [];

  const sumMetric = (name: string): number => {
    const m = getMetric(name);
    if (!m) return 0;
    if (m.total_value !== undefined) return m.total_value.value ?? 0;
    return (m.values ?? []).filter(inRange).reduce((acc, v) => acc + (v.value ?? 0), 0);
  };

  return {
    views,
    totalLikes: sumMetric("likes"),
    totalReplies: sumMetric("replies"),
    totalReposts: sumMetric("reposts"),
    totalQuotes: sumMetric("quotes"),
  };
}
