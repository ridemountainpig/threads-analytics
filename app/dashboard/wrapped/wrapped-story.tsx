"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ImageDown,
  Loader2,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  buildStory,
  renderStory,
  slideAt,
  storyPalettes,
  type Story,
  type StoryFormat,
} from "@/components/wrapped/story-renderer";
import {
  pickVideoType,
  recordStory,
  recordingSeconds,
  renderSummaryImage,
  saveBlob,
} from "@/components/wrapped/export";
import { hourLabeler } from "@/lib/hour-label";
import type { Dictionary } from "@/lib/i18n";
import type { YearReview } from "@/lib/year-review-core";

// Canvas text falls back glyph by glyph, so CJK posts still render after Geist.
const CJK_FALLBACK =
  '"PingFang TC", "Hiragino Sans", "Noto Sans CJK TC", "Noto Sans TC", "Noto Sans JP", "Microsoft JhengHei", "Yu Gothic", sans-serif';
const PREVIEW_SCALE = 2 / 3;
/** How far before a slide's end its settled frame is drawn (past the fade-out). */
const FRAME_BEFORE_END = 0.35;

function useStoryFormat(locale: string): StoryFormat {
  return useMemo(() => {
    const number = new Intl.NumberFormat(locale);
    const compact = new Intl.NumberFormat(locale, {
      notation: "compact",
      maximumFractionDigits: 1,
    });
    const percent = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
    const month = new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" });
    const narrow = new Intl.DateTimeFormat(locale, { month: "narrow", timeZone: "UTC" });
    const weekday = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });
    const date = new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
    const words =
      typeof Intl.Segmenter === "function"
        ? new Intl.Segmenter(locale, { granularity: "word" })
        : null;
    const hour = hourLabeler(locale);
    // 2023-01-01 was a Sunday, so day 0 lands on it.
    return {
      number: (n) => number.format(n),
      compact: (n) => compact.format(n),
      percent: (n) => `${percent.format(n)}%`,
      month: (m) => month.format(new Date(Date.UTC(2023, m - 1, 1))),
      monthNarrow: (m) => narrow.format(new Date(Date.UTC(2023, m - 1, 1))),
      hour,
      weekday: (d) => weekday.format(new Date(Date.UTC(2023, 0, 1 + d))),
      date: (key) => date.format(new Date(`${key}T00:00:00Z`)),
      segments: (text) => {
        if (!words) return Array.from(text);
        // Punctuation rides on the segment before it, so no line starts with "." or "，".
        const out: string[] = [];
        for (const { segment, isWordLike } of words.segment(text)) {
          if (!isWordLike && /^\p{P}/u.test(segment) && out.length) {
            out[out.length - 1] += segment;
          } else {
            out.push(segment);
          }
        }
        return out;
      },
    };
  }, [locale]);
}

/** The story's theme follows the dashboard's resolved light or dark mode. */
function useResolvedTheme() {
  const [dark, setDark] = useState<boolean | null>(null);
  useEffect(() => {
    const root = document.documentElement;
    const read = () => setDark(root.classList.contains("dark"));
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return dark;
}

/** The page's own sans stack, once its weights have loaded for the canvas. */
function useCanvasFont() {
  const [font, setFont] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const family = getComputedStyle(document.body).fontFamily || "sans-serif";
    Promise.all(
      [400, 500, 600, 700].map((weight) =>
        document.fonts.load(`${weight} 64px ${family}`).catch(() => []),
      ),
    ).then(() => {
      if (live) setFont(`${family}, ${CJK_FALLBACK}`);
    });
    return () => {
      live = false;
    };
  }, []);
  return font;
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const read = () => setReduced(query.matches);
    read();
    query.addEventListener("change", read);
    return () => query.removeEventListener("change", read);
  }, []);
  return reduced;
}

export default function WrappedStory({
  review,
  labels,
  dateLocale,
}: {
  review: YearReview;
  labels: Dictionary["wrapped"];
  dateLocale: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const format = useStoryFormat(dateLocale);
  const dark = useResolvedTheme();
  const font = useCanvasFont();
  const reducedMotion = usePrefersReducedMotion();

  const story = useMemo<Story | null>(() => {
    if (dark === null || font === null) return null;
    return buildStory({
      review,
      labels: labels.slides,
      format,
      palette: storyPalettes[dark ? "dark" : "light"],
      font,
    });
  }, [review, labels.slides, format, dark, font]);

  const timeRef = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [slide, setSlide] = useState(0);
  const [recording, setRecording] = useState<number | null>(null);
  const [videoSupported, setVideoSupported] = useState(true);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => setVideoSupported(pickVideoType() !== null), []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!story || !ctx) return;
    renderStory(ctx, story, timeRef.current);
    setSlide(slideAt(story, timeRef.current));
  }, [story]);

  // Autoplay once ready, unless motion is reduced: then each slide shows settled.
  useEffect(() => {
    if (!story) return;
    if (reducedMotion) {
      timeRef.current = Math.min(timeRef.current, story.duration);
      setPlaying(false);
    } else {
      setPlaying(true);
    }
    draw();
  }, [story, reducedMotion, draw]);

  useEffect(() => {
    if (!playing || !story) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      timeRef.current = Math.min(story.duration, timeRef.current + (now - last) / 1000);
      last = now;
      draw();
      if (timeRef.current >= story.duration) {
        setPlaying(false);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, story, draw]);

  const seekSlide = useCallback(
    (index: number) => {
      if (!story) return;
      const target = Math.max(0, Math.min(story.slides.length - 1, index));
      // With reduced motion, jump to the slide's settled state instead of its start.
      timeRef.current = reducedMotion
        ? story.starts[target]! + story.slides[target]!.duration - FRAME_BEFORE_END
        : story.starts[target]!;
      if (!reducedMotion) setPlaying(true);
      draw();
    },
    [story, reducedMotion, draw],
  );

  const restart = () => {
    timeRef.current = 0;
    if (reducedMotion) seekSlide(0);
    else setPlaying(true);
    draw();
  };

  const togglePlay = () => {
    if (!story) return;
    if (!playing && timeRef.current >= story.duration) timeRef.current = 0;
    setPlaying(!playing);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowRight") seekSlide(slide + 1);
    else if (event.key === "ArrowLeft") seekSlide(slide - 1);
    else if (event.key === " ") {
      event.preventDefault();
      togglePlay();
    } else return;
    event.preventDefault();
  };

  const filename = (extension: string) => `threads-${review.year}-in-review.${extension}`;

  const downloadVideo = async () => {
    if (!story || recording !== null) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setRecording(0);
    try {
      const { blob, extension } = await recordStory(story, {
        signal: controller.signal,
        onProgress: (fraction) => setRecording(Math.round(fraction * 100)),
      });
      const saved = await saveBlob(blob, filename(extension));
      if (saved) toast.success(labels.saved.replace("{file}", saved));
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      const message =
        error instanceof Error && error.message !== "unsupported" ? error.message : "";
      toast.error(
        error instanceof Error && error.message === "unsupported"
          ? labels.unsupported
          : `${labels.exportFailed} ${message}`.trim(),
      );
    } finally {
      abortRef.current = null;
      setRecording(null);
    }
  };

  const saveImage = async () => {
    if (!story) return;
    try {
      const saved = await saveBlob(await renderSummaryImage(story), filename("png"));
      if (saved) toast.success(labels.saved.replace("{file}", saved));
    } catch (error) {
      toast.error(`${labels.exportFailed} ${error instanceof Error ? error.message : ""}`.trim());
    }
  };

  useEffect(() => () => abortRef.current?.abort(), []);

  const seconds = story ? recordingSeconds(story) : 0;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[auto_minmax(0,1fr)]">
      <div className="mx-auto w-full max-w-[22.5rem] space-y-3 lg:mx-0">
        <div
          className="bg-muted relative aspect-[9/16] w-full overflow-hidden rounded-[1.75rem] shadow-sm ring-1 ring-black/5 dark:ring-white/10"
          role="group"
          aria-roledescription="carousel"
          aria-label={labels.title}
        >
          <canvas
            ref={canvasRef}
            width={1080 * PREVIEW_SCALE}
            height={1920 * PREVIEW_SCALE}
            className="size-full"
            tabIndex={0}
            onKeyDown={onKeyDown}
            aria-label={`${slide + 1} / ${story?.slides.length ?? 0}`}
          />
          {/* Story grammar: tap the left third to go back, anywhere else to go on. */}
          <button
            type="button"
            className="absolute inset-y-0 left-0 w-1/3 cursor-w-resize outline-none"
            aria-label={labels.previous}
            onClick={() => seekSlide(slide - 1)}
          />
          <button
            type="button"
            className="absolute inset-y-0 right-0 w-2/3 cursor-e-resize outline-none"
            aria-label={labels.next}
            onClick={() => seekSlide(slide + 1)}
          />
          {!story && (
            <div className="absolute inset-0 flex items-center justify-center">
              <Loader2 className="text-muted-foreground size-6 animate-spin" />
            </div>
          )}
        </div>
        <div className="flex items-center justify-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label={labels.previous}
            onClick={() => seekSlide(slide - 1)}
            disabled={!story || slide === 0}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={playing ? labels.pause : labels.play}
            onClick={togglePlay}
            disabled={!story}
          >
            {playing ? <Pause /> : <Play />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={labels.restart}
            onClick={restart}
            disabled={!story}
          >
            <RotateCcw />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={labels.next}
            onClick={() => seekSlide(slide + 1)}
            disabled={!story || slide === (story?.slides.length ?? 1) - 1}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>

      <Card className="lg:max-w-md">
        <CardHeader>
          <CardTitle>{labels.exportTitle}</CardTitle>
          <CardDescription>{labels.exportHelp}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {videoSupported ? (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                <Button
                  size="lg"
                  onClick={downloadVideo}
                  disabled={!story || recording !== null}
                  className="min-w-40"
                >
                  {recording === null ? (
                    <Download data-icon="inline-start" />
                  ) : (
                    <Loader2 data-icon="inline-start" className="animate-spin" />
                  )}
                  {recording === null
                    ? labels.downloadVideo
                    : labels.recording.replace("{percent}", String(recording))}
                </Button>
                {recording !== null && (
                  <Button size="lg" variant="outline" onClick={() => abortRef.current?.abort()}>
                    {labels.cancel}
                  </Button>
                )}
              </div>
              {recording !== null && (
                <div
                  className="bg-muted h-1.5 overflow-hidden rounded-full"
                  role="progressbar"
                  aria-valuenow={recording}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="bg-tint h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none"
                    style={{ width: `${recording}%` }}
                  />
                </div>
              )}
              <p className="text-muted-foreground text-xs">
                {labels.recordingHelp.replace("{seconds}", String(seconds))}
              </p>
            </div>
          ) : (
            <p className="text-muted-foreground text-sm">{labels.unsupported}</p>
          )}
          <Button
            size="lg"
            variant="outline"
            onClick={saveImage}
            disabled={!story || recording !== null}
          >
            <ImageDown data-icon="inline-start" />
            {labels.saveImage}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
