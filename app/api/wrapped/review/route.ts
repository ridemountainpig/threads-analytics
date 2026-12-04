import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireApiSession, unauthorizedResponse } from "@/lib/api-auth";
import { getServerTimezone } from "@/lib/server-timezone";
import { TokenExpiredError } from "@/lib/threads-api";
import { loadYearReviewFromApi, type ReviewProgress } from "@/lib/year-review-api";

/**
 * The year in review, read live from the Threads API. The answer streams as
 * newline-delimited JSON: a `progress` line for each step as it runs, so the
 * page can say what it is fetching, then one `done` or `error` line.
 */
export async function GET(request: NextRequest) {
  if (!(await requireApiSession())) return unauthorizedResponse();

  const account = await db.threadsAccount.findFirst({ where: { isActive: true } });
  if (!account) return NextResponse.json({ error: "No active account" }, { status: 404 });

  const yearParam = Number(request.nextUrl.searchParams.get("year"));
  const requestedYear = Number.isInteger(yearParam) && yearParam > 2000 ? yearParam : null;
  const timezone = await getServerTimezone();
  const encoder = new TextEncoder();

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send = (line: object) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
        } catch {
          // The page went away; finish the read so the cache still fills.
          open = false;
        }
      };
      try {
        const result = await loadYearReviewFromApi({
          account,
          requestedYear,
          timezone,
          onProgress: (progress: ReviewProgress) => send({ type: "progress", ...progress }),
        });
        send({ type: "done", ...result });
      } catch (err) {
        const tokenExpired = err instanceof TokenExpiredError;
        if (!tokenExpired) {
          console.warn(
            "[wrapped] Threads API read failed:",
            err instanceof Error ? err.message : err,
          );
        }
        send({ type: "error", reason: tokenExpired ? "token" : "api" });
      } finally {
        if (open) controller.close();
      }
    },
  });

  return new Response(body, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
