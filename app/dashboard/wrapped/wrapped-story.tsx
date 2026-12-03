"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ImageDown,
  Share,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { GeistMono } from "geist/font/mono";
import {
  buildStory,
  CARD_STYLES,
  STORY_LAYOUTS,
  COLOURWAYS,
  renderStory,
  slideAt,
  storyThemes,
  type CardStyle,
  type StoryLayout,
  type Colourway,
  type Story,
  type StoryFonts,
  type StoryFormat,
} from "@/components/wrapped/story-renderer";
import { useStoredChoice } from "@/components/charts/use-stored-choice";
import { cn } from "@/lib/utils";
import { SegmentedControl } from "@/components/charts/segmented-control";
import {
  pickVideoType,
  recordStory,
  recordingSeconds,
  renderSlideImage,
  renderSummaryImage,
  saveBlob,
  shareBlob,
} from "@/components/wrapped/export";
import { createMusicPlayer, renderMusic } from "@/components/wrapped/music";
import { hourLabeler } from "@/lib/hour-label";
import type { Dictionary } from "@/lib/i18n";
import type { YearReview } from "@/lib/year-review-core";

// Canvas text falls back glyph by glyph, so CJK posts still render after Geist.
const CJK_FALLBACK =
  '"PingFang TC", "Hiragino Sans", "Noto Sans CJK TC", "Noto Sans TC", "Noto Sans JP", "Microsoft JhengHei", "Yu Gothic", sans-serif';
const PREVIEW_SCALE = 2 / 3;
/** How far before a slide's end its settled frame is drawn (past the fade-out). */
const FRAME_BEFORE_END = 0.35;
const APP_ICON = "/icon-maskable-512x512.png";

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

/** The page's sans and the story's mono, once their weights have loaded for the canvas. */
function useCanvasFonts(): StoryFonts | null {
  const [fonts, setFonts] = useState<StoryFonts | null>(null);
  useEffect(() => {
    let live = true;
    const display = getComputedStyle(document.body).fontFamily || "sans-serif";
    const mono = GeistMono.style.fontFamily;
    Promise.all([
      ...[500, 600, 700, 800].map((weight) =>
        document.fonts.load(`${weight} 64px ${display}`).catch(() => []),
      ),
      document.fonts.load(`500 32px ${mono}`).catch(() => []),
    ]).then(() => {
      if (live) {
        setFonts({
          display: `${display}, ${CJK_FALLBACK}`,
          mono: `${mono}, ui-monospace, ${CJK_FALLBACK}`,
        });
      }
    });
    return () => {
      live = false;
    };
  }, []);
  return fonts;
}

const parseColourway = (value: string | null) =>
  (COLOURWAYS as readonly string[]).includes(value ?? "") ? (value as Colourway) : null;
const parseMusic = (value: string | null) => (value === "on" || value === "off" ? value : null);
const parseCardStyle = (value: string | null) =>
  (CARD_STYLES as readonly string[]).includes(value ?? "") ? (value as CardStyle) : null;
const parseLayout = (value: string | null) =>
  (STORY_LAYOUTS as readonly string[]).includes(value ?? "") ? (value as StoryLayout) : null;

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

/** `src` decoded into an image the canvas can draw, or null until it loads (or if it fails). */
function useLoadedImage(src: string | null) {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!src) return;
    let live = true;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (live) setImage(img);
    };
    img.src = src;
    return () => {
      live = false;
    };
  }, [src]);
  return src ? image : null;
}

export default function WrappedStory({
  review,
  avatar,
  labels,
  dateLocale,
}: {
  review: YearReview;
  /** The Threads profile picture as a data URL, so the canvas stays exportable. */
  avatar: string | null;
  labels: Dictionary["wrapped"];
  dateLocale: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const format = useStoryFormat(dateLocale);
  const fonts = useCanvasFonts();
  const reducedMotion = usePrefersReducedMotion();
  const [storedColourway, setColourway] = useStoredChoice("wrapped:colourway", parseColourway);
  const [storedCardStyle, setCardStyle] = useStoredChoice("wrapped:card-style", parseCardStyle);
  const colourway = storedColourway ?? "spectrum";
  const cardStyle = storedCardStyle ?? "grid";
  const [storedLayout, setLayout] = useStoredChoice("wrapped:layout", parseLayout);
  const layout = storedLayout ?? "classic";

  const avatarImage = useLoadedImage(avatar);
  // The full-bleed (maskable) icon, so the circular crop shows no corners.
  const logoImage = useLoadedImage(APP_ICON);

  const story = useMemo<Story | null>(() => {
    if (fonts === null) return null;
    return buildStory({
      review,
      labels: labels.slides,
      format,
      theme: storyThemes[colourway],
      fonts,
      cardStyle,
      layout,
      avatar: avatarImage,
      logo: logoImage,
    });
  }, [review, labels.slides, format, fonts, colourway, cardStyle, layout, avatarImage, logoImage]);

  const timeRef = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [slide, setSlide] = useState(0);
  const [recording, setRecording] = useState<number | null>(null);
  const [videoSupported, setVideoSupported] = useState(true);
  const abortRef = useRef<AbortController | null>(null);

  // The soundtrack follows the preview: it starts from the playhead whenever
  // playback starts or the viewer jumps, and stops on pause and while recording.
  const [storedMusic, setMusic] = useStoredChoice("wrapped:music", parseMusic);
  const musicOn = storedMusic !== "off";
  const [soundtrack, setSoundtrack] = useState<AudioBuffer | null>(null);
  const [seeks, setSeeks] = useState(0);
  const playerRef = useRef<ReturnType<typeof createMusicPlayer> | null>(null);
  useEffect(() => {
    if (!story || typeof OfflineAudioContext === "undefined") return;
    let live = true;
    renderMusic(recordingSeconds(story))
      .then((buffer) => live && setSoundtrack(buffer))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [story]);
  useEffect(() => {
    if (!playing || !musicOn || !soundtrack || recording !== null) return;
    const player = (playerRef.current ??= createMusicPlayer(() => setSeeks((n) => n + 1)));
    player.play(soundtrack, timeRef.current);
    return () => player.stop();
  }, [playing, musicOn, soundtrack, recording, seeks]);
  useEffect(() => () => playerRef.current?.close(), []);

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
      const index = slideAt(story, Math.min(timeRef.current, story.duration));
      timeRef.current = story.starts[index]! + story.slides[index]!.duration - FRAME_BEFORE_END;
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
      setSeeks((n) => n + 1);
      draw();
    },
    [story, reducedMotion, draw],
  );

  const restart = () => {
    timeRef.current = 0;
    if (reducedMotion) seekSlide(0);
    else setPlaying(true);
    setSeeks((n) => n + 1);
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
        // The track may still be rendering if Download was pressed straight away.
        audio: musicOn
          ? (soundtrack ?? (await renderMusic(recordingSeconds(story)).catch(() => null)))
          : null,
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

  // Phones and some browsers share files through the system sheet; elsewhere
  // the slide is saved, and the button says so.
  const [canShareFiles, setCanShareFiles] = useState(false);
  useEffect(() => {
    if (typeof navigator.canShare !== "function") return;
    const probe = new File([new Blob()], "probe.png", { type: "image/png" });
    setCanShareFiles(navigator.canShare({ files: [probe] }));
  }, []);

  const saveSlide = async () => {
    if (!story) return;
    // The slide on screen, at its settled frame so every figure has landed.
    const index = slideAt(story, Math.min(timeRef.current, story.duration));
    const time = story.starts[index]! + story.slides[index]!.duration - FRAME_BEFORE_END;
    const name = `threads-${review.year}-in-review-${index + 1}.png`;
    try {
      const blob = await renderSlideImage(story, time);
      if (await shareBlob(blob, name, labels.title)) return;
      const saved = await saveBlob(blob, name);
      if (saved) toast.success(labels.saved.replace("{file}", saved));
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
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
          <TextReview review={review} labels={labels.slides} format={format} />
          {/* Story grammar: tap the left third to go back, anywhere else to go on. */}
          {/* Pointer-only: the toolbar below carries the same actions for keyboards. */}
          <button
            type="button"
            tabIndex={-1}
            className="absolute inset-y-0 left-0 w-1/3 cursor-w-resize outline-none"
            aria-label={labels.previous}
            onClick={() => seekSlide(slide - 1)}
          />
          <button
            type="button"
            tabIndex={-1}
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
            aria-label={musicOn ? labels.musicOff : labels.musicOn}
            aria-pressed={musicOn}
            onClick={() => setMusic(musicOn ? "off" : "on")}
            disabled={!soundtrack || recording !== null}
          >
            {musicOn ? <Volume2 /> : <VolumeX />}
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
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <p className="text-muted-foreground text-xs font-medium">{labels.colours}</p>
            <div role="radiogroup" aria-label={labels.colours} className="flex flex-wrap gap-2">
              {COLOURWAYS.map((id) => {
                const theme = storyThemes[id];
                const active = id === colourway;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setColourway(id)}
                    disabled={recording !== null}
                    className={cn(
                      "flex items-center gap-2 rounded-full border py-1 pr-3 pl-1 text-xs font-medium transition-[border-color,background-color,scale] duration-150 active:scale-[0.97] disabled:opacity-50 motion-reduce:transition-none",
                      active
                        ? "border-foreground bg-accent"
                        : "border-border hover:bg-accent/50 text-muted-foreground",
                    )}
                  >
                    <span
                      aria-hidden
                      className="relative size-6 overflow-hidden rounded-full ring-1 ring-black/10 dark:ring-white/15"
                      style={{
                        background: `conic-gradient(${[
                          ...theme.slides.slice(0, 3).map((c) => c.bg),
                          ...theme.tiles.slice(0, 3).map((c) => c.bg),
                        ].join(", ")})`,
                      }}
                    />
                    {labels.colourways[id]}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-muted-foreground text-xs font-medium">{labels.storyLayout}</p>
            <SegmentedControl
              value={layout}
              onChange={setLayout}
              label={labels.storyLayout}
              disabled={recording !== null}
              options={STORY_LAYOUTS.map((id) => ({ value: id, label: labels.storyLayouts[id] }))}
            />
          </div>
          <div className="space-y-2">
            <p className="text-muted-foreground text-xs font-medium">{labels.cardStyle}</p>
            <SegmentedControl
              value={cardStyle}
              onChange={setCardStyle}
              label={labels.cardStyle}
              disabled={recording !== null}
              options={CARD_STYLES.map((id) => ({ value: id, label: labels.cardStyles[id] }))}
            />
          </div>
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
          <div className="flex flex-wrap gap-2">
            <Button
              size="lg"
              variant="outline"
              onClick={saveImage}
              disabled={!story || recording !== null}
            >
              <ImageDown data-icon="inline-start" />
              {labels.saveImage}
            </Button>
            <Button
              size="lg"
              variant="outline"
              onClick={saveSlide}
              disabled={!story || recording !== null}
            >
              {canShareFiles ? (
                <Share data-icon="inline-start" />
              ) : (
                <ImageDown data-icon="inline-start" />
              )}
              {canShareFiles ? labels.shareSlide : labels.saveSlide}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * The review as text, for screen readers: the canvas only paints pixels, so
 * the same figures, persona and top posts are listed here, visually hidden.
 */
function TextReview({
  review,
  labels,
  format: f,
}: {
  review: YearReview;
  labels: Dictionary["wrapped"]["slides"];
  format: StoryFormat;
}) {
  const fill = (template: string, values: Record<string, string>) =>
    template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
  const persona = review.persona ? labels.personas[review.persona] : null;
  const { habits, followers } = review;
  const stats: Array<[string, string]> = [
    [labels.statPosts, f.number(review.posts)],
    [labels.statViews, f.number(review.totals.views)],
    [labels.likes, f.number(review.totals.likes)],
    [labels.replies, f.number(review.totals.replies)],
    [labels.reposts, f.number(review.totals.reposts)],
    [labels.shares, f.number(review.totals.shares)],
    [labels.statActiveDays, f.number(review.activeDays)],
    [labels.statStreak, fill(labels.days, { count: f.number(review.longestStreak) })],
  ];
  if (review.bestMonth !== null) {
    const views = review.monthly[review.bestMonth - 1]!.views;
    stats.push([
      labels.statBestMonth,
      `${f.month(review.bestMonth)}, ${fill(labels.bestMonthViews, { count: f.number(views) })}`,
    ]);
  }
  if (habits.topWeekday !== null) stats.push([labels.statBestDay, f.weekday(habits.topWeekday)]);
  if (habits.topHour !== null) stats.push([labels.statTopHour, f.hour(habits.topHour)]);
  if (habits.bestHour !== null) stats.push([labels.bestHour, f.hour(habits.bestHour)]);
  if (followers) {
    stats.push([
      labels.statFollowers,
      `${f.number(followers.count)} (${labels.followersAsOf} ${f.date(followers.asOf)})`,
    ]);
  }
  // The calendar's days with posts, per month: day of month, with the count past one.
  const activeDays = review.monthly.map((_, month) => {
    const days: string[] = [];
    const first = Date.UTC(review.year, month, 1);
    const last = Date.UTC(review.year, month + 1, 1);
    const offset = (first - Date.UTC(review.year, 0, 1)) / 86_400_000;
    for (let day = 0; day < (last - first) / 86_400_000; day++) {
      const count = review.daily[offset + day] ?? 0;
      if (count > 0) days.push(count > 1 ? `${day + 1} (×${count})` : `${day + 1}`);
    }
    return days.join(", ");
  });
  if (persona) stats.push([labels.statPersona, `${persona.name}: ${persona.description}`]);
  return (
    <div className="sr-only">
      <dl>
        {stats.map(([name, value], i) => (
          <div key={i}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {/* The calendar and month chart as a table: posts, views and posting days per month. */}
      <table>
        <thead>
          <tr>
            <th scope="col">{labels.statBestMonth}</th>
            <th scope="col">{labels.statPosts}</th>
            <th scope="col">{labels.statViews}</th>
            <th scope="col">{labels.statActiveDays}</th>
          </tr>
        </thead>
        <tbody>
          {review.monthly.map((month, i) => (
            <tr key={i}>
              <th scope="row">{f.month(i + 1)}</th>
              <td>{f.number(month.posts)}</td>
              <td>{f.number(month.views)}</td>
              <td>{activeDays[i]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {review.topPosts.length > 0 && (
        <>
          <p>{labels.topPosts}</p>
          <ol>
            {review.topPosts.map((post) => (
              <li key={post.id}>
                {post.text} ({f.date(post.date)},{" "}
                {fill(labels.viewsCount, { count: f.number(post.views) })}, {labels.likes}{" "}
                {f.number(post.likes)}, {labels.replies} {f.number(post.replies)}, {labels.reposts}{" "}
                {f.number(post.reposts)})
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
