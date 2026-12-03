"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Dictionary } from "@/lib/i18n";
import type { YearReview } from "@/lib/year-review-core";
import type { ReviewProgress } from "@/lib/year-review-api";
import { TokenExpiredNotice } from "@/components/dashboard/token-expired-notice";
import { cn } from "@/lib/utils";
import WrappedStory from "./wrapped-story";

type Loaded = { years: number[]; year: number; review: YearReview; avatar: string | null };
type State =
  | { status: "loading"; progress: ReviewProgress | null }
  | { status: "done"; result: Loaded }
  | { status: "error"; reason: "token" | "api" };

const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (match, key: string) => String(values[key] ?? match));

/**
 * Reads the year in review from the Threads API through a streamed route, and
 * says which step it is on while it works: listing posts, reading each post's
 * insights, then the follower count and profile picture.
 */
export default function WrappedLoader({
  requestedYear,
  labels,
  dateLocale,
  tokenExpired,
}: {
  requestedYear: number | null;
  labels: Dictionary["wrapped"];
  dateLocale: string;
  tokenExpired: { message: string; help: string; settingsLabel: string };
}) {
  const [state, setState] = useState<State>({ status: "loading", progress: null });

  useEffect(() => {
    const controller = new AbortController();
    const query = requestedYear === null ? "" : `?year=${requestedYear}`;
    (async () => {
      const response = await fetch(`/api/wrapped/review${query}`, { signal: controller.signal });
      if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      let settled = false;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        let newline;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (!line) continue;
          const event = JSON.parse(line) as
            | ({ type: "progress" } & ReviewProgress)
            | ({ type: "done" } & Loaded)
            | { type: "error"; reason: "token" | "api" };
          if (event.type === "progress") {
            const { type: _type, ...progress } = event;
            setState({ status: "loading", progress: progress as ReviewProgress });
          } else if (event.type === "done") {
            settled = true;
            setState({
              status: "done",
              result: {
                years: event.years,
                year: event.year,
                review: event.review,
                avatar: event.avatar,
              },
            });
          } else {
            settled = true;
            setState({ status: "error", reason: event.reason });
          }
        }
      }
      if (!settled) throw new Error("Stream ended early");
    })().catch((err: unknown) => {
      if (controller.signal.aborted) return;
      console.warn("[wrapped] load failed:", err);
      setState({ status: "error", reason: "api" });
    });
    return () => controller.abort();
  }, [requestedYear]);

  if (state.status === "error" && state.reason === "token") {
    return <TokenExpiredNotice {...tokenExpired} />;
  }

  const loaded = state.status === "done" ? state.result : null;
  const header = (
    <div className="space-y-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-[-0.02em]">{labels.title}</h1>
        <p className="text-muted-foreground text-sm">{labels.subtitle}</p>
      </div>
      {/* Right under the title, by the story it switches, so it isn't missed
          at the far edge of a wide window. */}
      {loaded && loaded.years.length > 1 && (
        <nav
          aria-label={labels.year}
          className="bg-muted flex w-fit max-w-full gap-1 overflow-x-auto rounded-full p-1"
        >
          {loaded.years.map((y) => (
            <Link
              key={y}
              href={`/dashboard/wrapped?year=${y}`}
              aria-current={y === loaded.year ? "page" : undefined}
              className={cn(
                "shrink-0 rounded-full px-4 py-1.5 text-sm font-semibold tabular-nums transition-[background-color,color] duration-150 motion-reduce:transition-none pointer-coarse:py-2",
                y === loaded.year
                  ? "bg-segment text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {y}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );

  if (state.status === "error") {
    return (
      <div className="space-y-5 p-4 sm:p-6">
        {header}
        <div className="bg-card rounded-xl border p-8 text-center">
          <p className="font-medium">{labels.apiError}</p>
          <p className="text-muted-foreground mt-1 text-sm">{labels.apiErrorHelp}</p>
        </div>
      </div>
    );
  }

  if (state.status === "loading") {
    return (
      <div className="space-y-5 p-4 sm:p-6">
        {header}
        <LoadingCard progress={state.progress} labels={labels} dateLocale={dateLocale} />
      </div>
    );
  }

  const { review, year, avatar } = state.result;
  const formatDate = (key: string) =>
    new Intl.DateTimeFormat(dateLocale, {
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${key}T00:00:00Z`));
  const notes = [
    !review.isComplete && fill(labels.inProgress, { year, date: formatDate(review.through) }),
    fill(labels.dataNote, { year }),
    review.followers && labels.followersNote,
  ].filter((note): note is string => Boolean(note));

  return (
    <div className="space-y-5 p-4 sm:p-6">
      {header}
      {review.posts === 0 ? (
        <div className="bg-card rounded-xl border p-8 text-center">
          <p className="font-medium">{fill(labels.noPosts, { year })}</p>
          <p className="text-muted-foreground mt-1 text-sm">{labels.noPostsHelp}</p>
        </div>
      ) : (
        <>
          <WrappedStory
            key={`${review.username}-${year}`}
            review={review}
            avatar={avatar}
            labels={labels}
            dateLocale={dateLocale}
          />
          <ul className="text-muted-foreground max-w-3xl list-disc space-y-1 pl-5 text-xs">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** The story's frame while the API answers, with the step in words and a bar. */
function LoadingCard({
  progress,
  labels,
  dateLocale,
}: {
  progress: ReviewProgress | null;
  labels: Dictionary["wrapped"];
  dateLocale: string;
}) {
  const number = (n: number) => new Intl.NumberFormat(dateLocale).format(n);
  // Listing is an unknown number of pages; insights are counted; the last two
  // are single requests. The bar weighs them roughly by how long each takes.
  let message: string = labels.loadingStart;
  let detail: string | null = null;
  let share: number | null = null;
  if (progress?.step === "posts") {
    message = labels.loadingPosts;
    detail =
      progress.count > 0 ? fill(labels.loadingPostsCount, { count: number(progress.count) }) : null;
    share = null;
  } else if (progress?.step === "insights") {
    message = labels.loadingInsights;
    detail = fill(labels.loadingInsightsCount, {
      done: number(progress.done),
      total: number(progress.total),
    });
    share = progress.total === 0 ? 1 : 0.1 + 0.8 * (progress.done / progress.total);
  } else if (progress?.step === "followers") {
    message = labels.loadingFollowers;
    share = 0.92;
  } else if (progress?.step === "profile") {
    message = labels.loadingProfile;
    share = 0.97;
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[auto_minmax(0,1fr)]">
      <div
        role="status"
        aria-live="polite"
        className="bg-card mx-auto flex aspect-[9/16] w-full max-w-[22.5rem] flex-col items-center justify-center gap-4 rounded-[1.75rem] border px-8 text-center lg:mx-0 lg:w-[22.5rem]"
      >
        <span
          aria-hidden
          className="border-muted-foreground/30 border-t-foreground size-8 animate-spin rounded-full border-[3px] motion-reduce:animate-none"
        />
        <div className="space-y-1">
          <p className="text-sm font-medium">{message}</p>
          <p className="text-muted-foreground min-h-4 text-xs tabular-nums">{detail}</p>
        </div>
        <div className="bg-muted h-1.5 w-full max-w-48 overflow-hidden rounded-full">
          {share === null ? (
            <div className="bg-foreground/70 h-full w-1/3 animate-[wrapped-indeterminate_1.2s_ease-in-out_infinite] rounded-full motion-reduce:animate-none" />
          ) : (
            <div
              className="bg-foreground h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `${Math.round(share * 100)}%` }}
            />
          )}
        </div>
        <p className="text-muted-foreground text-xs">{labels.loadingNote}</p>
      </div>
      <div className="bg-muted/70 h-56 animate-pulse rounded-xl motion-reduce:animate-none lg:max-w-md" />
    </div>
  );
}
