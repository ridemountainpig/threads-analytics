import { getActiveAccount } from "@/lib/dashboard-data";
import { NoAccountNotice } from "@/components/dashboard/no-account-notice";
import { TokenExpiredNotice } from "@/components/dashboard/token-expired-notice";
import { dateLocales, getDictionary } from "@/lib/i18n-server";
import WrappedLoader from "./wrapped-loader";

interface PageProps {
  searchParams: Promise<{ year?: string }>;
}

export default async function WrappedPage({ searchParams }: PageProps) {
  const { year: yearParam } = await searchParams;
  const [{ locale, t }, account] = await Promise.all([getDictionary(), getActiveAccount()]);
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

  // The story is read live from the Threads API by the loader, which says
  // what it is fetching while it works.
  const requested = Number(yearParam);
  return (
    <WrappedLoader
      key={`${account.id}-${yearParam ?? ""}-${locale}`}
      requestedYear={Number.isInteger(requested) && requested > 2000 ? requested : null}
      labels={labels}
      dateLocale={dateLocales[locale]}
      tokenExpired={{
        message: t.common.tokenExpired,
        help: t.common.tokenExpiredHelp,
        settingsLabel: t.common.settings,
      }}
    />
  );
}
