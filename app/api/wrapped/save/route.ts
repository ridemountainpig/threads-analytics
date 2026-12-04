import { writeFile } from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { requireApiSession, unauthorizedResponse } from "@/lib/api-auth";
import { isDesktopApp } from "@/lib/runtime-target";

// A 40-second story at 8 Mbps is about 40 MB; anything far past that is not one.
const MAX_BYTES = 200 * 1024 * 1024;
const EXTENSIONS = new Set([".mp4", ".webm", ".png"]);
const EXTENSION_BY_TYPE: Record<string, string> = {
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "image/png": ".png",
};

// The desktop app's year-in-review export: WKWebView can't download the blob
// the page recorded, so the page posts it here with the path the native save
// dialog returned. The custom header forces a CORS preflight, so other pages
// in the browser cannot trigger this write.
export async function POST(request: NextRequest) {
  if (!isDesktopApp) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (request.headers.get("x-desktop-export") !== "1") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!(await requireApiSession())) return unauthorizedResponse();

  const requested = request.nextUrl.searchParams.get("path") ?? "";
  if (!path.isAbsolute(requested)) {
    return NextResponse.json({ error: "Invalid path" }, { status: 400 });
  }
  const type = (request.headers.get("content-type") ?? "").split(";")[0]!.trim();
  const fallback = EXTENSION_BY_TYPE[type];
  if (!fallback) return NextResponse.json({ error: "Unsupported type" }, { status: 415 });
  const extension = path.extname(requested).toLowerCase();
  if (EXTENSIONS.has(extension) && extension !== fallback) {
    return NextResponse.json({ error: "Extension does not match type" }, { status: 400 });
  }
  const target = extension === fallback ? requested : `${requested}${fallback}`;

  // The page posts a Blob, whose size the browser always declares. Without the
  // header a cut body could not be told from a whole one, so require it.
  const declared = Number(request.headers.get("content-length") ?? NaN);
  if (!Number.isSafeInteger(declared) || declared <= 0) {
    return NextResponse.json({ error: "Length required" }, { status: 411 });
  }
  if (declared > MAX_BYTES) return NextResponse.json({ error: "Too large" }, { status: 413 });
  const body = Buffer.from(await request.arrayBuffer());
  // A short body means something upstream cut it; never write a truncated file.
  if (body.length !== declared) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  try {
    await writeFile(target, body);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
  return NextResponse.json({ path: target });
}
