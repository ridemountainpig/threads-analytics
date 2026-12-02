import Link from "next/link";
import { getActiveAccount } from "@/lib/dashboard-data";
import { NoAccountNotice } from "@/components/dashboard/no-account-notice";
import { TokenExpiredNotice } from "@/components/dashboard/token-expired-notice";
import { FirstSyncNotice } from "@/components/dashboard/first-sync-notice";
import { dateLocales, getDictionary } from "@/lib/i18n-server";
import { getServerTimezone } from "@/lib/server-timezone";
import { getDateString } from "@/lib/analytics";
import { listReviewYears, loadYearReview } from "@/lib/year-review";
import { cn } from "@/lib/utils";
import WrappedStory from "./wrapped-story";

interface PageProps {
  searchParams: Promise<{ year?: string }>;
}

export default async function WrappedPage({ searchParams }: PageProps) {
  const { year: yearParam } = await searchParams;
  const [{ locale, t }, account, tz] = await Promise.all([
    getDictionary(),
    getActiveAccount(),
    getServerTimezone(),
  ]);
  const labels = t.wrapped;

  if (!account) {
    return (
      <NoAccountNotice
        message={t.common.noAccount}
        help={t.common.noAccountHelp}
        settingsLabel={t.common.settings}
      />
    );
  }

  if (account.expiresAt < new Date()) {
    return (
      <TokenExpiredNotice
        message={t.common.tokenExpired}
        help={t.common.tokenExpiredHelp}
        settingsLabel={t.common.settings}
      />
    );
  }

  if (!account.syncState?.lastSyncedAt) {
    return (
      <FirstSyncNotice
        labels={{
          message: t.common.notSynced,
          help: t.common.notSyncedHelp,
          syncNow: t.common.syncNow,
          syncing: t.sync.syncing,
          inProgress: t.sync.inProgress,
          tokenExpired: t.sync.tokenExpired,
          failed: t.sync.failed,
          synced: t.sync.synced,
        }}
      />
    );
  }

  const now = new Date();
  const currentYear = Number(getDateString(now, tz).slice(0, 4));
  const years = await listReviewYears(account.id, tz, now);
  const requested = Number(yearParam);
  const year = years.includes(requested) ? requested : (years[0] ?? currentYear);
  const review = await loadYearReview({ account, year, timezone: tz, now });

  const dateLocale = dateLocales[locale];
  const formatDate = (key: string) =>
    new Intl.DateTimeFormat(dateLocale, {
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${key}T00:00:00Z`));
  const fill = (template: string, values: Record<string, string | number>) =>
    template.replace(/\{(\w+)\}/g, (match, key: string) => String(values[key] ?? match));

  const notes = [
    !review.isComplete && fill(labels.inProgress, { year, date: formatDate(review.through) }),
    fill(labels.dataNote, { year }),
    review.followers
      ? review.followers.from > `${year}-01-01` &&
        fill(labels.followersNote, { date: formatDate(review.followers.from) })
      : fill(labels.noFollowersNote, { year }),
  ].filter((note): note is string => Boolean(note));

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-[-0.02em]">{labels.title}</h1>
          <p className="text-muted-foreground text-sm">{labels.subtitle}</p>
        </div>
        {years.length > 1 && (
          <nav aria-label={labels.year} className="bg-muted flex gap-0.5 rounded-full p-0.5">
            {years.map((y) => (
              <Link
                key={y}
                href={`/dashboard/wrapped?year=${y}`}
                aria-current={y === year ? "page" : undefined}
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-medium tabular-nums transition-[background-color,color] duration-150 motion-reduce:transition-none pointer-coarse:py-1.5",
                  y === year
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

      {review.posts === 0 ? (
        <div className="bg-card rounded-xl border p-8 text-center">
          <p className="font-medium">{fill(labels.noPosts, { year })}</p>
          <p className="text-muted-foreground mt-1 text-sm">{labels.noPostsHelp}</p>
        </div>
      ) : (
        <>
          <WrappedStory
            key={`${account.id}-${year}-${locale}`}
            review={review}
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
