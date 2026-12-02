// Draws the year-in-review story onto a 1080×1920 canvas. Every frame is a
// pure function of the time, so the on-screen player and the recorded video
// are the same pictures: the player draws the current moment, the exporter
// walks the timeline at the recorder's pace.

import type { YearReview } from "@/lib/year-review-core";
import type { Dictionary } from "@/lib/i18n";

export const STORY_WIDTH = 1080;
export const STORY_HEIGHT = 1920;
const W = STORY_WIDTH;
const H = STORY_HEIGHT;
const M = 96;
const CONTENT = W - 2 * M;
const FADE_IN = 0.35;
const FADE_OUT = 0.3;

export interface StoryPalette {
  bg: string;
  surface: string;
  fg: string;
  muted: string;
  track: string;
  /** Categorical slots, the app's --series-* set for this theme. */
  accents: [string, string, string, string, string];
}

// The dashboard's own tokens (app/globals.css): Apple's dark system colours on
// black, and the validated categorical series for each surface.
export const storyPalettes: Record<"light" | "dark", StoryPalette> = {
  dark: {
    bg: "#000000",
    surface: "#1c1c1e",
    fg: "#f5f5f7",
    muted: "#98989f",
    track: "#2c2c2e",
    accents: ["#6366f1", "#d95926", "#199e70", "#c98500", "#d55181"],
  },
  light: {
    bg: "#f5f5f7",
    surface: "#ffffff",
    fg: "#1d1d1f",
    muted: "#6e6e73",
    track: "#e5e5ea",
    accents: ["#4f46e5", "#eb6834", "#1baf7a", "#eda100", "#e87ba4"],
  },
};

export type StoryLabels = Dictionary["wrapped"]["slides"];

export interface StoryFormat {
  number(value: number): string;
  compact(value: number): string;
  percent(value: number): string;
  month(month: number): string;
  monthNarrow(month: number): string;
  hour(hour: number): string;
  weekday(day: number): string;
  date(key: string): string;
  /** Splits text into the units a line may break between (words, or CJK characters). */
  segments(text: string): string[];
}

interface Scene {
  ctx: CanvasRenderingContext2D;
  palette: StoryPalette;
  font: string;
  accent: string;
}

interface Slide {
  key: string;
  duration: number;
  accent: string;
  /** Second accent for the background glow. */
  glow: string;
  draw(scene: Scene, t: number): void;
}

export interface Story {
  slides: Slide[];
  starts: number[];
  duration: number;
  palette: StoryPalette;
  font: string;
  username: string;
  year: number;
}

// ── Motion ────────────────────────────────────────────────────────────

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const easeOut = (x: number) => 1 - (1 - x) ** 3;
/** Eased 0→1 progress of a beat that starts at `start` seconds and lasts `length`. */
const beat = (t: number, start: number, length = 0.6) => easeOut(clamp((t - start) / length));

function fill(template: string, values: Record<string, string>) {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}

function withAlpha(hex: string, alpha: number) {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

// ── Drawing helpers ───────────────────────────────────────────────────

function setFont(scene: Scene, size: number, weight = 400) {
  scene.ctx.font = `${weight} ${size}px ${scene.font}`;
}

interface TextOptions {
  size: number;
  weight?: number;
  color?: string | CanvasGradient;
  align?: CanvasTextAlign;
  maxWidth?: number;
}

/** One line of text on its alphabetic baseline, shrunk to fit `maxWidth`. */
function text(scene: Scene, value: string, x: number, y: number, options: TextOptions) {
  const { ctx } = scene;
  const { weight = 400, color = scene.palette.fg, align = "left", maxWidth = CONTENT } = options;
  let size = options.size;
  setFont(scene, size, weight);
  const width = ctx.measureText(value).width;
  if (width > maxWidth) {
    size = Math.max(12, Math.floor((size * maxWidth) / width));
    setFont(scene, size, weight);
  }
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(value, x, y);
  return size;
}

/** Fades and lifts whatever `draw` paints in, by eased progress `p`. */
function rise(scene: Scene, p: number, draw: () => void, distance = 56) {
  if (p <= 0) return;
  const { ctx } = scene;
  ctx.save();
  ctx.globalAlpha *= p;
  ctx.translate(0, (1 - p) * distance);
  draw();
  ctx.restore();
}

function wrap(
  scene: Scene,
  format: StoryFormat,
  value: string,
  size: number,
  weight: number,
  maxWidth: number,
  maxLines: number,
) {
  const { ctx } = scene;
  setFont(scene, size, weight);
  const lines: string[] = [];
  let line = "";
  for (const segment of format.segments(value)) {
    const next = line + segment;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line.trimEnd());
      line = segment.trimStart();
      if (lines.length === maxLines) break;
    } else {
      line = next;
    }
  }
  if (lines.length < maxLines && line) lines.push(line.trimEnd());
  else if (lines.length === maxLines) {
    let last = lines[maxLines - 1]!;
    while (last && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
    lines[maxLines - 1] = `${last.trimEnd()}…`;
  }
  return lines;
}

function roundRect(scene: Scene, x: number, y: number, w: number, h: number, r: number) {
  const { ctx } = scene;
  ctx.beginPath();
  ctx.roundRect(x, y, w, Math.max(0, h), Math.min(r, w / 2, Math.max(0, h) / 2));
}

function card(scene: Scene, x: number, y: number, w: number, h: number, r = 44) {
  roundRect(scene, x, y, w, h, r);
  scene.ctx.fillStyle = scene.palette.surface;
  scene.ctx.fill();
}

function kicker(scene: Scene, value: string, y: number, t: number) {
  rise(scene, beat(t, 0.1), () => text(scene, value, M, y, { size: 54, weight: 600 }));
}

function background(scene: Scene, slide: Slide, time: number, alpha: number) {
  const { ctx } = scene;
  const drift = Math.sin(time * 0.6) * 40;
  const glows: Array<[number, number, number, string, number]> = [
    [W * 0.82 + drift, H * 0.12, 900, slide.accent, 0.34],
    [W * 0.1 - drift, H * 0.92, 760, slide.glow, 0.18],
  ];
  for (const [x, y, r, color, strength] of glows) {
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
    gradient.addColorStop(0, withAlpha(color, strength * alpha));
    gradient.addColorStop(1, withAlpha(color, 0));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, W, H);
  }
}

// ── Slides ────────────────────────────────────────────────────────────

export function buildStory(input: {
  review: YearReview;
  labels: StoryLabels;
  format: StoryFormat;
  palette: StoryPalette;
  font: string;
}): Story {
  const { review, labels, format: f, palette } = input;
  const [indigo, orange, green, amber, pink] = palette.accents;
  const slides: Slide[] = [];
  const heroNumber = (n: number) => (n >= 100_000 ? f.compact(n) : f.number(n));

  slides.push({
    key: "intro",
    duration: 3.4,
    accent: indigo,
    glow: pink,
    draw(scene, t) {
      const { ctx } = scene;
      rise(scene, beat(t, 0.1), () =>
        text(scene, "Threads Analytics", M, 700, { size: 46, weight: 600, color: palette.muted }),
      );
      rise(
        scene,
        beat(t, 0.3, 0.8),
        () => {
          setFont(scene, 400, 700);
          const width = ctx.measureText(String(review.year)).width;
          const gradient = ctx.createLinearGradient(M, 700, M + width, 1060);
          gradient.addColorStop(0, indigo);
          gradient.addColorStop(1, pink);
          text(scene, String(review.year), M - 12, 1060, {
            size: 400,
            weight: 700,
            color: gradient,
          });
        },
        90,
      );
      rise(scene, beat(t, 0.8), () =>
        text(scene, `@${review.username}`, M, 1190, { size: 72, weight: 700 }),
      );
      rise(scene, beat(t, 1.05), () =>
        text(scene, review.isComplete ? labels.introSub : labels.introSubInProgress, M, 1275, {
          size: 50,
          color: palette.muted,
        }),
      );
    },
  });

  slides.push({
    key: "posts",
    duration: 4.2,
    accent: orange,
    glow: amber,
    draw(scene, t) {
      kicker(scene, labels.postsKicker, 500, t);
      const count = Math.round(review.posts * beat(t, 0.3, 1.4));
      rise(scene, beat(t, 0.25), () => {
        text(scene, f.number(count), M - 8, 820, { size: 300, weight: 700 });
        text(scene, labels.postsUnit, M, 915, { size: 64, weight: 600, color: orange });
      });
      rise(scene, beat(t, 0.7), () =>
        text(scene, fill(labels.activeDays, { count: f.number(review.activeDays) }), M, 1005, {
          size: 46,
          color: palette.muted,
        }),
      );

      // One dot per day, weeks as columns, like the dashboard's posting calendar.
      const { ctx } = scene;
      const firstWeekday = new Date(Date.UTC(review.year, 0, 1)).getUTCDay();
      const columns = Math.ceil((review.daily.length + firstWeekday) / 7);
      const pitch = CONTENT / columns;
      const dot = pitch * 0.78;
      const top = 1110;
      const throughIndex = Math.round(
        (Date.parse(`${review.through}T00:00:00Z`) - Date.UTC(review.year, 0, 1)) / 86_400_000,
      );
      review.daily.forEach((posts, day) => {
        const slot = day + firstWeekday;
        const column = Math.floor(slot / 7);
        const p = beat(t, 0.7 + (column / columns) * 1.3, 0.35);
        if (p <= 0) return;
        ctx.globalAlpha = p * (day > throughIndex ? 0.35 : 1);
        ctx.fillStyle =
          posts === 0
            ? palette.track
            : withAlpha(orange, posts === 1 ? 0.6 : posts === 2 ? 0.85 : 1);
        roundRect(scene, M + column * pitch, top + (slot % 7) * pitch, dot, dot, dot * 0.3);
        ctx.fill();
      });
      ctx.globalAlpha = 1;

      if (review.longestStreak > 1) {
        rise(scene, beat(t, 2.1), () => {
          const label = fill(labels.streak, { count: f.number(review.longestStreak) });
          setFont(scene, 42, 600);
          const width = Math.min(CONTENT, scene.ctx.measureText(label).width + 88);
          card(scene, M, 1330, width, 104, 52);
          text(scene, label, M + 44, 1397, {
            size: 42,
            weight: 600,
            maxWidth: CONTENT - 88,
          });
        });
      }
    },
  });

  slides.push({
    key: "views",
    duration: 4.2,
    accent: green,
    glow: indigo,
    draw(scene, t) {
      kicker(scene, labels.viewsKicker, 480, t);
      const views = review.totals.views * beat(t, 0.3, 1.5);
      rise(scene, beat(t, 0.25), () => {
        text(scene, heroNumber(Math.round(views)), M - 8, 780, { size: 260, weight: 700 });
        text(scene, labels.viewsUnit, M, 880, { size: 64, weight: 600, color: green });
      });
      const tiles: Array<[string, number]> = [
        [labels.likes, review.totals.likes],
        [labels.replies, review.totals.replies],
        [labels.reposts, review.totals.reposts],
        [labels.shares, review.totals.shares],
      ];
      const gap = 24;
      const tileW = (CONTENT - gap) / 2;
      tiles.forEach(([label, value], i) => {
        const x = M + (i % 2) * (tileW + gap);
        const y = 1000 + Math.floor(i / 2) * (230 + gap);
        const start = 0.9 + i * 0.15;
        rise(scene, beat(t, start), () => {
          card(scene, x, y, tileW, 230);
          text(scene, label, x + 44, y + 78, {
            size: 38,
            color: palette.muted,
            maxWidth: tileW - 88,
          });
          text(scene, heroNumber(Math.round(value * beat(t, start, 1.2))), x + 44, y + 182, {
            size: 88,
            weight: 700,
            maxWidth: tileW - 88,
          });
        });
      });
    },
  });

  if (review.bestMonth !== null) {
    const best = review.bestMonth;
    slides.push({
      key: "months",
      duration: 4.2,
      accent: indigo,
      glow: green,
      draw(scene, t) {
        const { ctx } = scene;
        kicker(scene, labels.monthsKicker, 480, t);
        const top = 640;
        const bottom = 1300;
        const gap = 16;
        const barW = (CONTENT - gap * 11) / 12;
        const max = Math.max(...review.monthly.map((m) => m.views), 1);
        review.monthly.forEach((month, i) => {
          const x = M + i * (barW + gap);
          const p = beat(t, 0.4 + i * 0.07, 0.8);
          const height = Math.max(8, ((bottom - top) * month.views) / max) * p;
          const isBest = i + 1 === best;
          ctx.fillStyle = isBest ? indigo : withAlpha(palette.fg, 0.18);
          roundRect(scene, x, bottom - height, barW, height, 14);
          ctx.fill();
          text(scene, f.monthNarrow(i + 1), x + barW / 2, bottom + 60, {
            size: 30,
            color: isBest ? palette.fg : palette.muted,
            weight: isBest ? 700 : 400,
            align: "center",
            maxWidth: barW + gap,
          });
          if (isBest) {
            rise(scene, beat(t, 1.4), () =>
              text(scene, f.compact(month.views), x + barW / 2, bottom - height - 28, {
                size: 40,
                weight: 700,
                align: "center",
                maxWidth: 240,
              }),
            );
          }
        });
        rise(scene, beat(t, 1.6), () => {
          const lines = wrap(
            scene,
            f,
            fill(labels.bestMonth, { month: f.month(best) }),
            60,
            700,
            CONTENT,
            2,
          );
          lines.forEach((line, i) =>
            text(scene, line, M, 1500 + i * 80, { size: 60, weight: 700 }),
          );
        });
      },
    });
  }

  const [top, ...rest] = review.topPosts;
  if (top) {
    slides.push({
      key: "top-post",
      duration: 4.8,
      accent: pink,
      glow: orange,
      draw(scene, t) {
        const lines = wrap(scene, f, top.text, 64, 500, CONTENT - 128, 7);
        const cardH = 80 + lines.length * 90 + 120;
        // Centre the kicker, card and numbers as one block, whatever the post's length.
        const y0 = Math.max(500, (H - (cardH + 420)) / 2);
        kicker(scene, labels.topPostKicker, y0 - 80, t);
        rise(scene, beat(t, 0.3, 0.7), () => {
          card(scene, M, y0, CONTENT, cardH, 52);
          lines.forEach((line, i) =>
            text(scene, line, M + 64, y0 + 130 + i * 90, { size: 64, weight: 500 }),
          );
          text(scene, f.date(top.date), M + 64, y0 + cardH - 60, {
            size: 38,
            color: palette.muted,
          });
        });
        const y = y0 + cardH + 210;
        rise(scene, beat(t, 0.9), () => {
          text(
            scene,
            fill(labels.viewsCount, {
              count: heroNumber(Math.round(top.views * beat(t, 0.9, 1.3))),
            }),
            M,
            y,
            { size: 120, weight: 700, color: pink },
          );
          text(
            scene,
            `${labels.likes} ${f.number(top.likes)}  ·  ${labels.replies} ${f.number(top.replies)}`,
            M,
            y + 90,
            { size: 44, color: palette.muted },
          );
        });
      },
    });
  }

  if (rest.length > 0) {
    slides.push({
      key: "top-posts",
      duration: 4.4,
      accent: amber,
      glow: pink,
      draw(scene, t) {
        const { ctx } = scene;
        kicker(scene, labels.topPostsKicker, 420, t);
        const max = Math.max(top!.views, 1);
        review.topPosts.forEach((post, i) => {
          const y = 560 + i * 380;
          const start = 0.35 + i * 0.3;
          rise(scene, beat(t, start), () => {
            text(scene, String(i + 1), M, y + 120, { size: 150, weight: 700, color: amber });
            const x = M + 150;
            const width = CONTENT - 150;
            wrap(scene, f, post.text, 46, 500, width, 2).forEach((line, j) =>
              text(scene, line, x, y + 56 + j * 64, { size: 46, weight: 500, maxWidth: width }),
            );
            const barP = beat(t, start + 0.3, 1);
            ctx.fillStyle = palette.track;
            roundRect(scene, x, y + 170, width, 18, 9);
            ctx.fill();
            ctx.fillStyle = amber;
            roundRect(scene, x, y + 170, (width * post.views * barP) / max, 18, 9);
            ctx.fill();
            text(scene, fill(labels.viewsCount, { count: f.number(post.views) }), x, y + 250, {
              size: 38,
              color: palette.muted,
              maxWidth: width,
            });
          });
        });
      },
    });
  }

  const followers = review.followers;
  if (followers) {
    slides.push({
      key: "followers",
      duration: 4.4,
      accent: indigo,
      glow: green,
      draw(scene, t) {
        const { ctx } = scene;
        kicker(
          scene,
          followers.net >= 0 ? labels.followersKicker : labels.followersKickerDown,
          480,
          t,
        );
        const net = Math.round(followers.net * beat(t, 0.3, 1.5));
        rise(scene, beat(t, 0.25), () => {
          text(scene, `${net >= 0 ? "+" : "−"}${f.number(Math.abs(net))}`, M - 8, 760, {
            size: 260,
            weight: 700,
          });
          text(scene, labels.followersUnit, M, 860, { size: 64, weight: 600, color: indigo });
        });

        const series = followers.series;
        const min = Math.min(...series);
        const max = Math.max(...series);
        const span = Math.max(max - min, 1);
        const top = 990;
        const bottom = 1420;
        const point = (i: number) =>
          [
            M + (i / (series.length - 1)) * CONTENT,
            bottom - ((series[i]! - min) / span) * (bottom - top),
          ] as const;
        const p = beat(t, 0.6, 1.8);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, M + CONTENT * p + 16, H);
        ctx.clip();
        const area = ctx.createLinearGradient(0, top, 0, bottom);
        area.addColorStop(0, withAlpha(indigo, 0.4));
        area.addColorStop(1, withAlpha(indigo, 0));
        ctx.beginPath();
        series.forEach((_, i) => {
          const [x, y] = point(i);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.lineTo(M + CONTENT, bottom);
        ctx.lineTo(M, bottom);
        ctx.closePath();
        ctx.fillStyle = area;
        ctx.fill();
        ctx.beginPath();
        series.forEach((_, i) => {
          const [x, y] = point(i);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.lineWidth = 10;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.strokeStyle = indigo;
        ctx.stroke();
        ctx.restore();
        if (p >= 1) {
          const [x, y] = point(series.length - 1);
          ctx.beginPath();
          ctx.arc(x, y, 18, 0, Math.PI * 2);
          ctx.fillStyle = palette.fg;
          ctx.fill();
        }
        rise(scene, beat(t, 2.2), () => {
          text(scene, f.date(followers.from), M, bottom + 70, { size: 34, color: palette.muted });
          text(scene, f.date(followers.to), M + CONTENT, bottom + 70, {
            size: 34,
            color: palette.muted,
            align: "right",
          });
          text(
            scene,
            fill(labels.followersRange, {
              start: f.number(followers.start),
              end: f.number(followers.end),
            }),
            M,
            bottom + 190,
            { size: 56, weight: 700 },
          );
        });
      },
    });
  }

  const habits = review.habits;
  if (habits.topHour !== null) {
    const topHour = habits.topHour;
    slides.push({
      key: "habits",
      duration: 4.4,
      accent: green,
      glow: indigo,
      draw(scene, t) {
        const { ctx } = scene;
        kicker(scene, labels.habitsKicker, 420, t);
        const cx = W / 2;
        const cy = 980;
        const inner = 170;
        const reach = 210;
        const max = Math.max(...habits.hourCounts, 1);
        const step = (Math.PI * 2) / 24;
        habits.hourCounts.forEach((count, hour) => {
          const p = beat(t, 0.4 + hour * 0.035, 0.7);
          const length = 14 + reach * (count / max) * p;
          const angle = hour * step - Math.PI / 2;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(angle);
          ctx.fillStyle = hour === topHour ? green : withAlpha(palette.fg, 0.2);
          roundRect(scene, inner, -15, length, 30, 15);
          ctx.fill();
          ctx.restore();
        });
        rise(scene, beat(t, 0.3), () => {
          for (const hour of [0, 6, 12, 18]) {
            const angle = hour * step - Math.PI / 2;
            const r = inner + reach + 56;
            text(scene, f.hour(hour), cx + Math.cos(angle) * r, cy + Math.sin(angle) * r + 12, {
              size: 32,
              color: palette.muted,
              align: "center",
              maxWidth: 200,
            });
          }
        });
        rise(scene, beat(t, 1.1), () => {
          text(scene, f.hour(topHour), cx, cy + 40, {
            size: 120,
            weight: 700,
            align: "center",
            maxWidth: inner * 1.7,
          });
        });
        if (habits.topWeekday !== null) {
          rise(scene, beat(t, 1.5), () =>
            text(scene, fill(labels.favoriteDay, { day: f.weekday(habits.topWeekday!) }), M, 1590, {
              size: 56,
              weight: 700,
            }),
          );
        }
        if (habits.bestHour !== null) {
          rise(scene, beat(t, 1.8), () =>
            wrap(
              scene,
              f,
              fill(labels.bestHour, { hour: f.hour(habits.bestHour!) }),
              46,
              400,
              CONTENT,
              2,
            ).forEach((line, i) =>
              text(scene, line, M, 1680 + i * 64, { size: 46, color: palette.muted }),
            ),
          );
        }
      },
    });
  }

  slides.push({
    key: "summary",
    duration: 5,
    accent: indigo,
    glow: pink,
    draw(scene, t) {
      const { ctx } = scene;
      const y0 = 280;
      const cardH = 1340;
      rise(scene, beat(t, 0.05, 0.7), () => {
        card(scene, M, y0, CONTENT, cardH, 60);
        const gradient = ctx.createLinearGradient(M, 0, M + CONTENT, 0);
        gradient.addColorStop(0, indigo);
        gradient.addColorStop(1, pink);
        ctx.fillStyle = gradient;
        roundRect(scene, M + 72, y0 + 72, 120, 12, 6);
        ctx.fill();
        text(scene, fill(labels.summaryTitle, { year: String(review.year) }), M + 72, y0 + 190, {
          size: 68,
          weight: 700,
          maxWidth: CONTENT - 144,
        });
        text(scene, `@${review.username}`, M + 72, y0 + 255, {
          size: 42,
          color: palette.muted,
          maxWidth: CONTENT - 144,
        });
      });
      const stats: Array<[string, string]> = [
        [labels.statPosts, f.number(review.posts)],
        [labels.statViews, heroNumber(review.totals.views)],
        followers && followers.net > 0
          ? [labels.statFollowers, `+${f.number(followers.net)}`]
          : [labels.statActiveDays, f.number(review.activeDays)],
        [labels.statStreak, fill(labels.days, { count: f.number(review.longestStreak) })],
        [labels.statTopHour, habits.topHour === null ? "—" : f.hour(habits.topHour)],
        [
          labels.statEngagement,
          review.engagementRate === null ? "—" : f.percent(review.engagementRate),
        ],
      ];
      const colW = (CONTENT - 144) / 2;
      stats.forEach(([label, value], i) => {
        const x = M + 72 + (i % 2) * colW;
        const y = y0 + 380 + Math.floor(i / 2) * 250;
        rise(scene, beat(t, 0.4 + i * 0.12), () => {
          text(scene, label, x, y + 40, { size: 36, color: palette.muted, maxWidth: colW - 32 });
          text(scene, value, x, y + 140, { size: 92, weight: 700, maxWidth: colW - 32 });
        });
      });
      // The year's shape in miniature: views by month, best month in the accent.
      const max = Math.max(...review.monthly.map((m) => m.views), 1);
      const gap = 14;
      const barW = (CONTENT - 144 - gap * 11) / 12;
      const base = y0 + cardH - 80;
      review.monthly.forEach((month, i) => {
        const p = beat(t, 0.9 + i * 0.04, 0.6);
        const h = Math.max(6, (150 * month.views) / max) * p;
        ctx.fillStyle = i + 1 === review.bestMonth ? indigo : withAlpha(palette.fg, 0.18);
        roundRect(scene, M + 72 + i * (barW + gap), base - h, barW, h, 8);
        ctx.fill();
      });
      rise(scene, beat(t, 1.3), () =>
        text(scene, labels.madeWith, W / 2, y0 + cardH + 130, {
          size: 38,
          color: palette.muted,
          align: "center",
        }),
      );
    },
  });

  const starts: number[] = [];
  let duration = 0;
  for (const slide of slides) {
    starts.push(duration);
    duration += slide.duration;
  }
  return {
    slides,
    starts,
    duration,
    palette,
    font: input.font,
    username: review.username,
    year: review.year,
  };
}

export function slideAt(story: Story, time: number) {
  let index = story.starts.findLastIndex((start) => start <= time);
  if (index < 0) index = 0;
  return index;
}

/**
 * Paints the story at `time` seconds. `chrome` adds the progress bars along
 * the top that tell a viewer how many slides there are and which is playing.
 */
export function renderStory(
  ctx: CanvasRenderingContext2D,
  story: Story,
  time: number,
  options: { chrome?: boolean } = {},
) {
  const clamped = Math.min(Math.max(time, 0), story.duration - 1e-3);
  const index = slideAt(story, clamped);
  const slide = story.slides[index]!;
  const local = clamped - story.starts[index]!;
  const last = index === story.slides.length - 1;
  const alpha =
    Math.min(1, index === 0 ? 1 : local / FADE_IN) *
    (last ? 1 : Math.min(1, (slide.duration - local) / FADE_OUT));
  const scene: Scene = { ctx, palette: story.palette, font: story.font, accent: slide.accent };

  ctx.save();
  ctx.setTransform(ctx.canvas.width / W, 0, 0, ctx.canvas.height / H, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = story.palette.bg;
  ctx.fillRect(0, 0, W, H);
  background(scene, slide, clamped, alpha);
  ctx.globalAlpha = alpha;
  slide.draw(scene, local);
  ctx.globalAlpha = 1;

  if (options.chrome !== false) {
    const gap = 12;
    const count = story.slides.length;
    const width = (W - 2 * 64 - gap * (count - 1)) / count;
    story.slides.forEach((s, i) => {
      const x = 64 + i * (width + gap);
      const progress = i < index ? 1 : i > index ? 0 : local / s.duration;
      ctx.fillStyle = withAlpha(story.palette.fg, 0.22);
      roundRect(scene, x, 64, width, 8, 4);
      ctx.fill();
      if (progress > 0) {
        ctx.fillStyle = story.palette.fg;
        roundRect(scene, x, 64, width * progress, 8, 4);
        ctx.fill();
      }
    });
    text(scene, `@${story.username}`, 64, 140, {
      size: 34,
      weight: 600,
      color: story.palette.muted,
      maxWidth: W - 128 - 160,
    });
    text(scene, String(story.year), W - 64, 140, {
      size: 34,
      weight: 600,
      color: story.palette.muted,
      align: "right",
    });
  }
  ctx.restore();
}
