// Draws the year-in-review story onto a 1080×1920 canvas. Every frame is a
// pure function of the time, so the on-screen player and the recorded video
// are the same pictures: the player draws the current moment, the exporter
// walks the timeline at the recorder's pace.
//
// The look: full-bleed colour per slide, bold display numerals, and the
// supporting stats in rounded blocks. Posts, avatars, icons and the story
// header follow the Threads app's own UI (its type weights, greys, hairlines
// and action row), so a shared story reads as a Threads story. Colours come
// from the dashboard's categorical series, so it still reads as this app.

import type { Persona, YearReview, YearReviewTopPost } from "@/lib/year-review-core";
import type { Dictionary } from "@/lib/i18n";

export const STORY_WIDTH = 1080;
export const STORY_HEIGHT = 1920;
const W = STORY_WIDTH;
const H = STORY_HEIGHT;
const M = 80;
const CONTENT = W - 2 * M;
const GAP = 22;
/** Seconds over which a slide fades in over the previous one. */
const CROSSFADE = 0.35;

// ── Themes ────────────────────────────────────────────────────────────

interface Swatch {
  bg: string;
  ink: string;
}

interface SlideColours extends Swatch {
  sub: string;
}

export interface StoryTheme {
  /** Slide backgrounds, used in turn. */
  slides: SlideColours[];
  /** Stat blocks, used in turn on each slide. */
  tiles: Swatch[];
  /** Hairlines and empty calendar days, over the slide background. */
  line: string;
  /** Days with a post in the calendar. */
  dot: string;
  /** Background shapes. */
  shape: string;
  /** Threads post cards: the app's light or dark surface. */
  post: PostColours;
}

interface PostColours {
  bg: string;
  ink: string;
  sub: string;
  line: string;
  avatar: Swatch;
  /** Drawn around the card, for a dark card on a dark slide. */
  border?: string;
}

// The Threads app's own surfaces and greys.
const THREADS_LIGHT: PostColours = {
  bg: "#ffffff",
  ink: "#000000",
  sub: "#8a8a8a",
  line: "rgba(0, 0, 0, 0.1)",
  avatar: { bg: "#000000", ink: "#ffffff" },
};
const THREADS_DARK: PostColours = {
  bg: "#181818",
  ink: "#f3f5f7",
  sub: "#777777",
  line: "rgba(243, 245, 247, 0.15)",
  avatar: { bg: "#f3f5f7", ink: "#000000" },
  border: "rgba(243, 245, 247, 0.15)",
};

export const COLOURWAYS = ["spectrum", "midnight", "indigo", "mint", "paper"] as const;
export type Colourway = (typeof COLOURWAYS)[number];
export const CARD_STYLES = ["grid", "list", "bold"] as const;
export type CardStyle = (typeof CARD_STYLES)[number];
/** How the slides before the summary are laid out; the colourway applies to each. */
export const STORY_LAYOUTS = ["classic", "minimal", "threads"] as const;
export type StoryLayout = (typeof STORY_LAYOUTS)[number];

// The dashboard's series hues (app/globals.css), pushed to full saturation.
const INDIGO = "#4f46e5";
const ORANGE = "#eb6834";
const GREEN = "#1baf7a";
const AMBER = "#f2b705";
const PINK = "#e87ba4";
const BLACK = "#0b0b0e";
const WHITE = "#ffffff";

export const storyThemes: Record<Colourway, StoryTheme> = {
  // A new colour every slide.
  spectrum: {
    slides: [
      { bg: INDIGO, ink: WHITE, sub: "#c9c6ff" },
      { bg: ORANGE, ink: BLACK, sub: "#5b2207" },
      { bg: GREEN, ink: BLACK, sub: "#063d2a" },
      { bg: AMBER, ink: BLACK, sub: "#5c4500" },
      { bg: PINK, ink: BLACK, sub: "#6a1d40" },
      { bg: BLACK, ink: WHITE, sub: "#9b9ba3" },
    ],
    tiles: [
      { bg: BLACK, ink: WHITE },
      { bg: WHITE, ink: BLACK },
      { bg: "rgba(255, 255, 255, 0.28)", ink: BLACK },
      { bg: "rgba(0, 0, 0, 0.22)", ink: WHITE },
    ],
    line: "rgba(0, 0, 0, 0.18)",
    dot: BLACK,
    shape: "rgba(255, 255, 255, 0.22)",
    post: THREADS_LIGHT,
  },
  midnight: {
    slides: [{ bg: BLACK, ink: WHITE, sub: "#9b9ba3" }],
    tiles: [
      { bg: "#6366f1", ink: WHITE },
      { bg: "#ff8a4c", ink: BLACK },
      { bg: "#2ccf94", ink: BLACK },
      { bg: "#f7c32e", ink: BLACK },
      { bg: "#f592bd", ink: BLACK },
    ],
    line: "#26262b",
    dot: "#2ccf94",
    shape: "#17171b",
    post: THREADS_DARK,
  },
  indigo: {
    slides: [{ bg: "#3730a3", ink: WHITE, sub: "#c7d2fe" }],
    tiles: [
      { bg: "#fbbf24", ink: "#1e1b4b" },
      { bg: WHITE, ink: "#1e1b4b" },
      { bg: "#f9a8d4", ink: "#1e1b4b" },
      { bg: "#818cf8", ink: "#0b0a2e" },
    ],
    line: "#4c44c4",
    dot: "#fbbf24",
    shape: "#4038b8",
    post: THREADS_LIGHT,
  },
  mint: {
    slides: [{ bg: "#0e8a5f", ink: WHITE, sub: "#b7f0d6" }],
    tiles: [
      { bg: "#062e20", ink: WHITE },
      { bg: "#ffd166", ink: "#1f1600" },
      { bg: WHITE, ink: "#062e20" },
      { bg: "#7ee2b8", ink: "#062e20" },
    ],
    line: "#139a6b",
    dot: "#ffd166",
    shape: "#13996a",
    post: THREADS_LIGHT,
  },
  paper: {
    slides: [{ bg: "#f4efe6", ink: "#141414", sub: "#6b6459" }],
    tiles: [
      { bg: INDIGO, ink: WHITE },
      { bg: ORANGE, ink: "#141414" },
      { bg: GREEN, ink: "#141414" },
      { bg: "#141414", ink: "#f4efe6" },
      { bg: AMBER, ink: "#141414" },
    ],
    line: "#e1d9ca",
    dot: ORANGE,
    shape: "#ebe4d6",
    post: THREADS_LIGHT,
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

export interface StoryFonts {
  display: string;
  mono: string;
}

interface Scene {
  ctx: CanvasRenderingContext2D;
  fonts: StoryFonts;
  colours: SlideColours;
  theme: StoryTheme;
  /** The slide's own turn through the tiles, so neighbouring slides differ. */
  tile(i: number): Swatch;
}

type Shape = "burst" | "rings" | "orb" | "stripes" | "none";

interface Slide {
  key: string;
  duration: number;
  shape: Shape;
  /** Overrides the colourway's turn, for layouts drawn on the app's own surface. */
  colours?: SlideColours;
  draw(scene: Scene, t: number): void;
}

export interface Story {
  slides: Slide[];
  starts: number[];
  duration: number;
  theme: StoryTheme;
  fonts: StoryFonts;
  username: string;
  year: number;
  /** Paints the summary card alone, for the still image. */
  drawSummary(scene: Scene, t: number): void;
}

// ── Motion ────────────────────────────────────────────────────────────

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const easeOut = (x: number) => 1 - (1 - x) ** 3;
const easeBack = (x: number) => {
  const c = 1.4;
  return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2;
};
/** Eased 0→1 progress of a beat that starts at `start` seconds and lasts `length`. */
const beat = (t: number, start: number, length = 0.55) => easeOut(clamp((t - start) / length));
const pop = (t: number, start: number, length = 0.6) => easeBack(clamp((t - start) / length));

function fill(template: string, values: Record<string, string>) {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}

// ── Drawing helpers ───────────────────────────────────────────────────

interface TextOptions {
  size: number;
  weight?: number;
  color?: string;
  align?: CanvasTextAlign;
  maxWidth?: number;
  mono?: boolean;
  /** Tracking in em; display type runs tight, labels run wide. */
  tracking?: number;
}

function setFont(scene: Scene, size: number, weight: number, mono: boolean, tracking: number) {
  const { ctx } = scene;
  ctx.font = `${weight} ${size}px ${mono ? scene.fonts.mono : scene.fonts.display}`;
  ctx.letterSpacing = `${(tracking * size).toFixed(1)}px`;
}

/** One line on its alphabetic baseline, shrunk to fit `maxWidth`. Returns its width. */
function text(scene: Scene, value: string, x: number, y: number, options: TextOptions) {
  const { ctx } = scene;
  const {
    weight = 500,
    color = scene.colours.ink,
    align = "left",
    maxWidth = CONTENT,
    mono = false,
    tracking = 0,
  } = options;
  let size = options.size;
  setFont(scene, size, weight, mono, tracking);
  let width = ctx.measureText(value).width;
  if (width > maxWidth) {
    size = Math.max(10, Math.floor((size * maxWidth) / width));
    setFont(scene, size, weight, mono, tracking);
    width = ctx.measureText(value).width;
  }
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(value, x, y);
  ctx.letterSpacing = "0px";
  return width;
}

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/;
/** Tight tracking suits Latin figures; CJK glyphs already fill their em and would collide. */
const tightness = (value: string, latin: number) => (CJK.test(value) ? -0.01 : latin);

/** Bold display type: figures and headlines. */
const display = (scene: Scene, value: string, x: number, y: number, o: TextOptions) =>
  text(scene, value, x, y, { weight: 700, tracking: tightness(value, -0.035), ...o });

/** Small sentence-case captions in the slide's secondary colour, like Threads' own labels. */
const label = (scene: Scene, value: string, x: number, y: number, o: Partial<TextOptions> = {}) =>
  text(scene, value, x, y, {
    size: 32,
    weight: 600,
    tracking: tightness(value, -0.005),
    color: scene.colours.sub,
    ...o,
  });

/** Fades and lifts whatever `draw` paints in, by eased progress `p`. */
function rise(scene: Scene, p: number, draw: () => void, distance = 60) {
  if (p <= 0) return;
  const { ctx } = scene;
  ctx.save();
  ctx.globalAlpha *= clamp(p);
  ctx.translate(0, (1 - p) * distance);
  draw();
  ctx.restore();
}

/** Slides a line of type up out of a mask whose bottom edge is the baseline zone. */
function reveal(scene: Scene, p: number, top: number, bottom: number, draw: () => void) {
  if (p <= 0) return;
  const { ctx } = scene;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, top, W, bottom - top);
  ctx.clip();
  ctx.translate(0, (1 - p) * (bottom - top));
  draw();
  ctx.restore();
}

/** Scales `draw` from its centre (cx, cy), for blocks that pop in. */
function grow(scene: Scene, p: number, cx: number, cy: number, draw: () => void) {
  if (p <= 0) return;
  const { ctx } = scene;
  const scale = 0.86 + 0.14 * p;
  ctx.save();
  ctx.globalAlpha *= clamp(p * 1.6);
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.translate(-cx, -cy);
  draw();
  ctx.restore();
}

function wrap(
  scene: Scene,
  format: StoryFormat,
  value: string,
  o: { size: number; weight?: number; maxWidth: number; maxLines: number; tracking?: number },
) {
  const { ctx } = scene;
  setFont(scene, o.size, o.weight ?? 400, false, o.tracking ?? 0);
  const lines: string[] = [];
  let line = "";
  let truncated = false;
  for (const segment of format.segments(value)) {
    const next = line + segment;
    if (line && ctx.measureText(next).width > o.maxWidth) {
      lines.push(line.trimEnd());
      line = segment.trimStart();
      if (lines.length === o.maxLines) {
        truncated = true;
        break;
      }
    } else {
      line = next;
    }
  }
  if (!truncated && line) lines.push(line.trimEnd());
  if (truncated || lines.length > o.maxLines) {
    lines.length = o.maxLines;
    let last = lines[o.maxLines - 1]!;
    while (last && ctx.measureText(`${last}…`).width > o.maxWidth) last = last.slice(0, -1);
    lines[o.maxLines - 1] = `${last.trimEnd()}…`;
  }
  ctx.letterSpacing = "0px";
  return lines;
}

/**
 * Where a headline figure's unit goes: on the figure's baseline when the
 * final figure and the unit fit the line ("355 posts"), else on the next line.
 */
function unitPlacement(scene: Scene, figure: string, size: number, unit: string, unitSize: number) {
  const { ctx } = scene;
  setFont(scene, size, 700, false, tightness(figure, -0.035));
  const figureWidth = ctx.measureText(figure).width;
  setFont(scene, unitSize, 700, false, tightness(unit, -0.035));
  const unitWidth = ctx.measureText(unit).width;
  ctx.letterSpacing = "0px";
  const gap = unitSize * 0.28;
  return M + figureWidth + gap + unitWidth <= W - M
    ? { inline: true, dx: figureWidth + gap }
    : { inline: false, dx: 0 };
}

/**
 * Where an inline unit sits beside a figure that is still counting up. Digits
 * are proportional, so a running value can be wider than the settled one;
 * the unit then steps right of it rather than under it, and returns to its
 * settled place as the count lands.
 */
function unitOffset(scene: Scene, dx: number, current: string, size: number, unitSize: number) {
  const { ctx } = scene;
  setFont(scene, size, 700, false, tightness(current, -0.035));
  const width = ctx.measureText(current).width;
  ctx.letterSpacing = "0px";
  return Math.max(dx, width + unitSize * 0.28);
}

/** Wraps to the fewest lines, then narrows the measure so the lines come out even. */
function balance(scene: Scene, format: StoryFormat, value: string, o: Parameters<typeof wrap>[3]) {
  const lines = wrap(scene, format, value, o);
  if (lines.length < 2 || lines.at(-1)!.endsWith("…")) return lines;
  let lo = o.maxWidth * 0.5;
  let hi = o.maxWidth;
  let best = lines;
  for (let i = 0; i < 10; i++) {
    const mid = (lo + hi) / 2;
    const tried = wrap(scene, format, value, { ...o, maxWidth: mid });
    if (tried.length === lines.length && !tried.at(-1)!.endsWith("…")) {
      best = tried;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return best;
}

function roundRect(scene: Scene, x: number, y: number, w: number, h: number, r: number) {
  const { ctx } = scene;
  ctx.beginPath();
  ctx.roundRect(x, y, Math.max(0, w), Math.max(0, h), Math.max(0, Math.min(r, w / 2, h / 2)));
}

function block(scene: Scene, x: number, y: number, w: number, h: number, colour: string, r = 40) {
  roundRect(scene, x, y, w, h, r);
  scene.ctx.fillStyle = colour;
  scene.ctx.fill();
}

function outline(scene: Scene, x: number, y: number, w: number, h: number, colour: string) {
  roundRect(scene, x + 2, y + 2, w - 4, h - 4, 38);
  scene.ctx.strokeStyle = colour;
  scene.ctx.lineWidth = 4;
  scene.ctx.stroke();
}

/** A stat block: tracked label on top, a big value at the foot. */
function statTile(
  scene: Scene,
  swatch: Swatch,
  x: number,
  y: number,
  w: number,
  h: number,
  name: string,
  value: string,
  size = 84,
) {
  block(scene, x, y, w, h, swatch.bg, 44);
  const { ctx } = scene;
  ctx.save();
  ctx.globalAlpha *= 0.72;
  label(scene, name, x + 40, y + 70, { color: swatch.ink, size: 30, maxWidth: w - 80 });
  ctx.restore();
  display(scene, value, x + 38, y + h - 44, { size, color: swatch.ink, maxWidth: w - 76 });
}

/** The column pitch of the calendar drawn `width` wide: its height is seven of these. */
function calendarPitch(review: YearReview, width: number) {
  const firstWeekday = new Date(Date.UTC(review.year, 0, 1)).getUTCDay();
  return width / Math.ceil((review.daily.length + firstWeekday) / 7);
}

/** The year as a dot per day, weeks as columns, revealed left to right. */
function calendar(
  scene: Scene,
  review: YearReview,
  x: number,
  y: number,
  width: number,
  p: number,
  colours: { on: string; off: string },
) {
  const { ctx } = scene;
  const firstWeekday = new Date(Date.UTC(review.year, 0, 1)).getUTCDay();
  const columns = Math.ceil((review.daily.length + firstWeekday) / 7);
  const pitch = width / columns;
  const dot = pitch * 0.8;
  // Inherited, so the grid fades in with the rest of the slide.
  const base = ctx.globalAlpha;
  review.daily.forEach((posts, day) => {
    const slot = day + firstWeekday;
    const column = Math.floor(slot / 7);
    const visible = clamp(p * columns - column);
    if (visible <= 0) return;
    ctx.globalAlpha = base * visible * (posts === 0 ? 1 : posts === 1 ? 0.75 : 1);
    ctx.fillStyle = posts === 0 ? colours.off : colours.on;
    roundRect(scene, x + column * pitch, y + (slot % 7) * pitch, dot, dot, dot * 0.22);
    ctx.fill();
  });
  ctx.globalAlpha = base;
  return pitch * 7;
}

/** A round avatar with the handle's initial and Threads' hairline ring. */
function monogram(scene: Scene, username: string, x: number, y: number, r: number, s: Swatch) {
  const { ctx } = scene;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = s.bg;
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, r * 0.04);
  ctx.strokeStyle = "rgba(127, 127, 127, 0.3)";
  ctx.stroke();
  text(scene, (username[0] ?? "@").toLocaleUpperCase(), x, y + r * 0.34, {
    size: r * 0.96,
    weight: 600,
    color: s.ink,
    align: "center",
  });
}

// Outline icons on a 24-unit grid, drawn like Threads' action row.
const ICONS = {
  heart: [
    "M12 20.6s-7.6-4.6-9.3-9.3C1.5 8 3.6 4.4 7.2 4.4c2.1 0 3.6 1.2 4.8 2.9 1.2-1.7 2.7-2.9 4.8-2.9 3.6 0 5.7 3.6 4.5 6.9-1.7 4.7-9.3 9.3-9.3 9.3Z",
  ],
  reply: ["M20.66 16.6A9.5 9.5 0 1 0 17.2 20l3.9 1.1-.44-4.5Z"],
  repost: [
    "M19.5 8.5v-.4a3.6 3.6 0 0 0-3.6-3.6H5.6",
    "M8.6 1.5 5.4 4.5l3.2 3",
    "M4.5 15.5v.4a3.6 3.6 0 0 0 3.6 3.6h10.3",
    "M15.4 22.5l3.2-3-3.2-3",
  ],
  share: ["M21.4 2.6 10.3 13.7", "M21.4 2.6 14.5 21.4 10.3 13.7 2.6 9.5Z"],
  more: [],
} as const;
type IconName = keyof typeof ICONS;
const iconPaths = new Map<IconName, Path2D[]>();

function icon(scene: Scene, name: IconName, x: number, y: number, size: number, colour: string) {
  const { ctx } = scene;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  if (name === "more") {
    ctx.fillStyle = colour;
    for (const cx of [5, 12, 19]) {
      ctx.beginPath();
      ctx.arc(cx, 12, 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    let paths = iconPaths.get(name);
    if (!paths) {
      paths = ICONS[name].map((d) => new Path2D(d));
      iconPaths.set(name, paths);
    }
    ctx.strokeStyle = colour;
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const path of paths) ctx.stroke(path);
  }
  ctx.restore();
}

interface PostContent {
  username: string;
  date: string;
  text: string;
  likes: number;
  replies: number;
  reposts: number;
  /** Shown where Threads puts the post menu, e.g. a rank. */
  corner?: string;
}

/**
 * A post laid out like the Threads feed: avatar column, handle and time,
 * the text, then the heart, reply, repost and share row with counts.
 * `u` is the scale of one Threads point. Measures without drawing when
 * `draw` is false, so a list can be sized before it is painted.
 */
function threadsPost(
  scene: Scene,
  format: StoryFormat,
  post: PostContent,
  o: {
    x: number;
    y: number;
    w: number;
    u: number;
    maxLines: number;
    colours: PostColours;
    avatar: Swatch;
    pad?: number;
    draw?: boolean;
  },
) {
  const { u, colours: c } = o;
  const pad = o.pad ?? 16 * u;
  const avatar = 36 * u;
  const column = o.x + pad + avatar + 12 * u;
  const width = o.x + o.w - pad - column;
  const body = 15 * u;
  const leading = 21 * u;
  const lines = wrap(scene, format, post.text, {
    size: body,
    maxWidth: width,
    maxLines: o.maxLines,
  });
  const top = o.y + pad;
  const textTop = top + 21 * u;
  const actions = textTop + lines.length * leading + 10 * u;
  const height = actions + 20 * u + pad - o.y;
  if (o.draw === false) return height;

  monogram(scene, post.username, o.x + pad + avatar / 2, top + avatar / 2, avatar / 2, o.avatar);
  const corner = post.corner
    ? text(scene, post.corner, o.x + o.w - pad, top + 15 * u, {
        size: 14 * u,
        weight: 400,
        color: c.sub,
        align: "right",
        maxWidth: width * 0.4,
      })
    : (icon(scene, "more", o.x + o.w - pad - 20 * u, top + 1 * u, 20 * u, c.ink), 20 * u);
  const room = width - corner - 12 * u;
  const handle = text(scene, post.username, column, top + 15 * u, {
    size: 15 * u,
    weight: 600,
    color: c.ink,
    maxWidth: room * 0.7,
  });
  text(scene, post.date, column + handle + 8 * u, top + 15 * u, {
    size: 15 * u,
    weight: 400,
    color: c.sub,
    maxWidth: Math.max(0, room - handle - 8 * u),
  });
  lines.forEach((line, i) =>
    text(scene, line, column, textTop + 15 * u + i * leading, {
      size: body,
      weight: 400,
      color: c.ink,
      maxWidth: width,
      tracking: tightness(line, 0),
    }),
  );
  let x = column - 2 * u;
  const counts: Array<[IconName, number | null]> = [
    ["heart", post.likes],
    ["reply", post.replies],
    ["repost", post.reposts],
    ["share", null],
  ];
  for (const [name, count] of counts) {
    icon(scene, name, x, actions, 19 * u, c.ink);
    x += 19 * u + 4 * u;
    if (count !== null && count > 0) {
      x += text(
        scene,
        count < 10_000 ? format.number(count) : format.compact(count),
        x,
        actions + 14.5 * u,
        {
          size: 13 * u,
          weight: 400,
          color: c.ink,
        },
      );
    }
    x += 14 * u;
  }
  return height;
}

function backgroundShape(scene: Scene, shape: Shape, time: number) {
  const { ctx } = scene;
  ctx.save();
  ctx.fillStyle = scene.theme.shape;
  ctx.strokeStyle = scene.theme.shape;
  if (shape === "burst") {
    // A big "@", the handle mark every Threads profile starts with, turning
    // slowly from the bottom-right corner.
    ctx.translate(W - 60, H - 280);
    ctx.rotate(-0.35 + Math.sin(time * 0.5) * 0.12);
    ctx.font = `700 1000px ${scene.fonts.display}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("@", 0, 0);
  } else if (shape === "rings") {
    ctx.lineWidth = 46;
    for (let i = 0; i < 4; i++) {
      const r = 260 + i * 120;
      const a = time * (0.3 + i * 0.1) * (i % 2 ? -1 : 1);
      ctx.beginPath();
      ctx.arc(W + 40, -40, r, a, a + Math.PI * 1.2);
      ctx.stroke();
    }
  } else if (shape === "orb") {
    const r = 520 + Math.sin(time * 1.2) * 20;
    ctx.beginPath();
    ctx.arc(-60, H - 160, r, 0, Math.PI * 2);
    ctx.fill();
  } else if (shape === "stripes") {
    ctx.translate(W, 0);
    ctx.rotate(Math.PI / 5);
    const drift = (time * 60) % 160;
    for (let i = -2; i < 10; i++) ctx.fillRect(i * 160 + drift, -200, 70, 900);
  }
  ctx.restore();
}

// ── Slides ────────────────────────────────────────────────────────────

export function buildStory(input: {
  review: YearReview;
  labels: StoryLabels;
  format: StoryFormat;
  theme: StoryTheme;
  fonts: StoryFonts;
  cardStyle: CardStyle;
  layout?: StoryLayout;
}): Story {
  const { review, labels, format: f, theme } = input;
  const slides: Slide[] = [];
  const big = (n: number) => (n >= 100_000 ? f.compact(n) : f.number(n));
  const year = String(review.year);
  const persona: Persona | null = review.persona;
  const personaLabels = persona ? labels.personas[persona] : null;
  const followers = review.followers;
  const habits = review.habits;
  const half = (CONTENT - GAP) / 2;

  slides.push({
    key: "intro",
    duration: 3.6,
    shape: "burst",
    draw(scene, t) {
      rise(scene, beat(t, 0.1), () => label(scene, labels.yearInReview, M, 560, { size: 36 }));
      reveal(scene, beat(t, 0.25, 0.7), 560, 920, () =>
        display(scene, year, M - 10, 900, { size: 400 }),
      );
      reveal(scene, beat(t, 0.55, 0.6), 930, 1080, () =>
        display(scene, labels.onThreads, M, 1060, { size: 128 }),
      );
      rise(scene, beat(t, 0.9), () => {
        monogram(scene, review.username, M + 34, 1170, 34, scene.tile(0));
        text(scene, review.username, M + 86, 1184, { size: 44, weight: 600 });
        if (!review.isComplete) {
          label(scene, fill(labels.soFar, { date: f.date(review.through) }), M, 1260);
        }
      });
      calendar(scene, review, M, 1330, CONTENT, beat(t, 1.1, 1.4), {
        on: theme.dot === scene.colours.bg ? scene.colours.ink : theme.dot,
        off: theme.line,
      });
    },
  });

  slides.push({
    key: "posts",
    duration: 4.4,
    shape: "rings",
    draw(scene, t) {
      // Sits lower than its siblings so the block fills the frame.
      scene.ctx.save();
      scene.ctx.translate(0, 150);
      rise(scene, beat(t, 0.1), () => label(scene, labels.postsKicker, M, 380, { size: 36 }));
      const count = Math.round(review.posts * beat(t, 0.25, 1.3));
      const postsUnit = unitPlacement(scene, f.number(review.posts), 330, labels.postsUnit, 96);
      reveal(scene, beat(t, 0.2, 0.6), 380, 700, () =>
        display(scene, f.number(count), M - 8, 680, { size: 330 }),
      );
      rise(scene, beat(t, 0.5), () =>
        postsUnit.inline
          ? display(
              scene,
              labels.postsUnit,
              M - 8 + unitOffset(scene, postsUnit.dx, f.number(count), 330, 96),
              680,
              { size: 96 },
            )
          : display(scene, labels.postsUnit, M, 790, { size: 96 }),
      );
      const tileY = 870;
      grow(scene, pop(t, 0.9), M + half / 2, tileY + 170, () =>
        statTile(
          scene,
          scene.tile(0),
          M,
          tileY,
          half,
          340,
          labels.streak,
          fill(labels.days, { count: f.number(review.longestStreak) }),
          130,
        ),
      );
      grow(scene, pop(t, 1.05), M + half * 1.5 + GAP, tileY + 170, () =>
        statTile(
          scene,
          scene.tile(1),
          M + half + GAP,
          tileY,
          half,
          340,
          labels.activeDays,
          f.number(review.activeDays),
          150,
        ),
      );
      // The calendar block is as tall as its label and dots, with the stat tiles' padding.
      const calTop = tileY + 340 + GAP;
      const calInnerW = CONTENT - 80;
      const calRows = 7 * calendarPitch(review, calInnerW);
      const calH = 40 + 30 + 32 + calRows + 40;
      grow(scene, pop(t, 1.25), W / 2, calTop + calH / 2, () => {
        const s = scene.tile(2);
        block(scene, M, calTop, CONTENT, calH, s.bg, 44);
        scene.ctx.save();
        scene.ctx.globalAlpha *= 0.72;
        label(scene, fill(labels.everyDay, { year }), M + 40, calTop + 70, {
          color: s.ink,
          size: 30,
        });
        scene.ctx.restore();
        calendar(scene, review, M + 40, calTop + 102, calInnerW, beat(t, 1.4, 1.5), {
          on: s.ink,
          off: "rgba(127, 127, 127, 0.22)",
        });
      });
      scene.ctx.restore();
    },
  });

  slides.push({
    key: "views",
    duration: 4.4,
    shape: "orb",
    draw(scene, t) {
      // Sits lower than its siblings so the block fills the frame.
      scene.ctx.save();
      scene.ctx.translate(0, 130);
      rise(scene, beat(t, 0.1), () => label(scene, labels.viewsKicker, M, 380, { size: 36 }));
      const views = Math.round(review.totals.views * beat(t, 0.25, 1.4));
      const viewsUnit = unitPlacement(scene, big(review.totals.views), 300, labels.viewsUnit, 96);
      reveal(scene, beat(t, 0.2, 0.6), 380, 690, () =>
        display(scene, big(views), M - 8, 670, { size: 300 }),
      );
      rise(scene, beat(t, 0.5), () =>
        viewsUnit.inline
          ? display(
              scene,
              labels.viewsUnit,
              M - 8 + unitOffset(scene, viewsUnit.dx, big(views), 300, 96),
              670,
              { size: 96 },
            )
          : display(scene, labels.viewsUnit, M, 780, { size: 96 }),
      );
      const tiles: Array<[string, number]> = [
        [labels.likes, review.totals.likes],
        [labels.replies, review.totals.replies],
        [labels.reposts, review.totals.reposts],
        [labels.shares, review.totals.shares],
      ];
      tiles.forEach(([name, value], i) => {
        const x = M + (i % 2) * (half + GAP);
        const y = 870 + Math.floor(i / 2) * (300 + GAP);
        const start = 0.9 + i * 0.14;
        grow(scene, pop(t, start), x + half / 2, y + 150, () =>
          statTile(
            scene,
            scene.tile(i),
            x,
            y,
            half,
            300,
            name,
            big(Math.round(value * beat(t, start, 1.1))),
            110,
          ),
        );
      });
      scene.ctx.restore();
    },
  });

  if (review.bestMonth !== null) {
    const best = review.bestMonth;
    slides.push({
      key: "months",
      duration: 4.2,
      shape: "stripes",
      draw(scene, t) {
        const { ctx } = scene;
        rise(scene, beat(t, 0.1), () => label(scene, labels.bestMonthKicker, M, 380, { size: 36 }));
        reveal(scene, beat(t, 0.25, 0.6), 380, 600, () =>
          display(scene, f.month(best), M - 6, 580, { size: 210 }),
        );
        rise(scene, beat(t, 0.55), () =>
          text(
            scene,
            fill(labels.bestMonthViews, { count: f.number(review.monthly[best - 1]!.views) }),
            M,
            660,
            { size: 40, weight: 600, color: scene.colours.sub },
          ),
        );
        const panel = scene.tile(0);
        const top = 740;
        const height = 900;
        grow(scene, pop(t, 0.7), W / 2, top + height / 2, () => {
          block(scene, M, top, CONTENT, height, panel.bg, 48);
          const innerX = M + 44;
          const innerW = CONTENT - 88;
          const base = top + height - 110;
          const gap = 14;
          const barW = (innerW - gap * 11) / 12;
          const max = Math.max(...review.monthly.map((m) => m.views), 1);
          review.monthly.forEach((month, i) => {
            const x = innerX + i * (barW + gap);
            const p = beat(t, 0.95 + i * 0.06, 0.7);
            const h = Math.max(10, ((height - 260) * month.views) / max) * p;
            const isBest = i + 1 === best;
            ctx.save();
            ctx.globalAlpha *= isBest ? 1 : 0.32;
            ctx.fillStyle = isBest ? scene.tile(1).bg : panel.ink;
            roundRect(scene, x, base - h, barW, h, 12);
            ctx.fill();
            if (isBest && panel.bg === scene.tile(1).bg) {
              ctx.strokeStyle = panel.ink;
              ctx.lineWidth = 4;
              ctx.stroke();
            }
            ctx.restore();
            text(scene, f.monthNarrow(i + 1), x + barW / 2, base + 60, {
              size: 28,
              weight: isBest ? 800 : 500,
              color: panel.ink,
              align: "center",
              maxWidth: barW + gap,
            });
            if (isBest && p > 0.6) {
              text(scene, f.compact(month.views), x + barW / 2, base - h - 26, {
                size: 36,
                weight: 700,
                color: panel.ink,
                align: "center",
                maxWidth: 260,
              });
            }
          });
        });
      },
    });
  }

  const [top] = review.topPosts;
  if (top) {
    slides.push({
      key: "top-post",
      duration: 5.4,
      shape: "burst",
      draw(scene, t) {
        // The tease holds the screen, then gives way to the post itself.
        const tease = beat(t, 0.1, 0.6) * (1 - beat(t, 1.5, 0.4));
        rise(scene, tease, () => {
          const lines = balance(scene, f, labels.topPostTease, {
            size: 130,
            weight: 700,
            maxWidth: CONTENT,
            maxLines: 4,
            tracking: -0.04,
          });
          const y0 = (H - lines.length * 140) / 2 + 100;
          lines.forEach((line, i) => display(scene, line, M, y0 + i * 140, { size: 130 }));
        });
        if (t < 1.6) return;
        const content: PostContent = {
          username: review.username,
          date: f.date(top.date),
          text: top.text,
          likes: top.likes,
          replies: top.replies,
          reposts: top.reposts,
        };
        const card = {
          x: M,
          w: CONTENT,
          u: 2.9,
          pad: 52,
          maxLines: 6,
          colours: theme.post,
          avatar: theme.post.avatar,
        };
        const cardH = threadsPost(scene, f, content, { ...card, y: 0, draw: false });
        // Centre the card and the views figure under it as one group.
        const y0 = Math.max(300, (H - cardH - 330) / 2 + 40);
        rise(scene, beat(t, 1.6), () =>
          label(scene, labels.topPostBadge.replace("{year}", year), M, y0 - 48, { size: 38 }),
        );
        grow(scene, pop(t, 1.7, 0.7), W / 2, y0 + cardH / 2, () => {
          block(scene, M, y0, CONTENT, cardH, theme.post.bg, 56);
          if (theme.post.border) {
            scene.ctx.strokeStyle = theme.post.border;
            scene.ctx.lineWidth = 3;
            scene.ctx.stroke();
          }
          threadsPost(scene, f, content, { ...card, y: y0 });
        });
        rise(scene, beat(t, 2.3), () => {
          label(scene, labels.views, M, y0 + cardH + 120, { size: 38 });
          display(
            scene,
            f.number(Math.round(top.views * beat(t, 2.3, 1.2))),
            M - 6,
            y0 + cardH + 330,
            { size: 220 },
          );
        });
      },
    });
  }

  if (review.topPosts.length > 1) {
    slides.push({
      key: "top-posts",
      duration: 4.8,
      shape: "none",
      draw(scene, t) {
        const { ctx } = scene;
        rise(scene, beat(t, 0.1), () => label(scene, labels.topPostsKicker, M, 284, { size: 38 }));
        // A Threads feed column: one rounded surface, posts split by hairlines.
        const posts = review.topPosts.map((post, i) => ({
          username: review.username,
          date: f.date(post.date),
          text: post.text,
          likes: post.likes,
          replies: post.replies,
          reposts: post.reposts,
          corner: fill(labels.viewsCount, { count: f.compact(post.views) }),
        }));
        const top = 330;
        const room = H - 70 - top;
        const layout = {
          x: M,
          w: CONTENT,
          u: 2.3,
          pad: 40,
          colours: theme.post,
          avatar: theme.post.avatar,
        };
        let maxLines = 2;
        const measure = () =>
          posts.map((post) =>
            threadsPost(scene, f, post, { ...layout, y: 0, maxLines, draw: false }),
          );
        let heights = measure();
        if (heights.reduce((a, b) => a + b, 0) > room) {
          maxLines = 1;
          heights = measure();
        }
        const total = heights.reduce((a, b) => a + b, 0);
        grow(scene, beat(t, 0.2, 0.5), W / 2, top + total / 2, () => {
          block(scene, M, top, CONTENT, total, theme.post.bg, 56);
          if (theme.post.border) {
            ctx.strokeStyle = theme.post.border;
            ctx.lineWidth = 3;
            ctx.stroke();
          }
        });
        let y = top;
        posts.forEach((post, i) => {
          const at = y;
          rise(
            scene,
            beat(t, 0.35 + i * 0.18),
            () => {
              if (i > 0) {
                ctx.fillStyle = theme.post.line;
                ctx.fillRect(M + layout.pad, at, CONTENT - 2 * layout.pad, 2);
              }
              threadsPost(scene, f, post, { ...layout, y: at, maxLines });
            },
            24,
          );
          y += heights[i]!;
        });
      },
    });
  }

  if (followers) {
    slides.push({
      key: "followers",
      duration: 4.4,
      shape: "rings",
      draw(scene, t) {
        const { ctx } = scene;
        rise(scene, beat(t, 0.1), () =>
          label(
            scene,
            followers.net >= 0 ? labels.followersKicker : labels.followersKickerDown,
            M,
            380,
            { size: 32 },
          ),
        );
        const net = Math.round(followers.net * beat(t, 0.25, 1.4));
        reveal(scene, beat(t, 0.2, 0.6), 380, 690, () =>
          display(scene, `${net >= 0 ? "+" : "−"}${f.number(Math.abs(net))}`, M - 8, 670, {
            size: 300,
          }),
        );
        const sign = followers.net >= 0 ? "+" : "−";
        const followersUnit = unitPlacement(
          scene,
          `${sign}${f.number(Math.abs(followers.net))}`,
          300,
          labels.followersUnit,
          96,
        );
        rise(scene, beat(t, 0.5), () =>
          followersUnit.inline
            ? display(
                scene,
                labels.followersUnit,
                M - 8 +
                  unitOffset(
                    scene,
                    followersUnit.dx,
                    `${net >= 0 ? "+" : "−"}${f.number(Math.abs(net))}`,
                    300,
                    96,
                  ),
                670,
                { size: 96 },
              )
            : display(scene, labels.followersUnit, M, 780, { size: 96 }),
        );
        const panel = scene.tile(0);
        const top = 870;
        const height = 760;
        grow(scene, pop(t, 0.7), W / 2, top + height / 2, () => {
          block(scene, M, top, CONTENT, height, panel.bg, 48);
          const series = followers.series;
          const min = Math.min(...series);
          const span = Math.max(Math.max(...series) - min, 1);
          const x0 = M + 50;
          const w = CONTENT - 100;
          const y0 = top + 170;
          const y1 = top + height - 150;
          const point = (i: number) =>
            [
              x0 + (i / (series.length - 1)) * w,
              y1 - ((series[i]! - min) / span) * (y1 - y0),
            ] as const;
          const p = beat(t, 0.9, 1.6);
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, x0 + w * p + 20, H);
          ctx.clip();
          ctx.beginPath();
          series.forEach((_, i) => {
            const [x, y] = point(i);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
          ctx.lineTo(x0 + w, y1);
          ctx.lineTo(x0, y1);
          ctx.closePath();
          ctx.save();
          ctx.globalAlpha *= 0.2;
          ctx.fillStyle = panel.ink;
          ctx.fill();
          ctx.restore();
          ctx.beginPath();
          series.forEach((_, i) => {
            const [x, y] = point(i);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
          ctx.lineWidth = 12;
          ctx.lineJoin = "round";
          ctx.lineCap = "round";
          ctx.strokeStyle = panel.ink;
          ctx.stroke();
          ctx.restore();
          if (p >= 1) {
            const [x, y] = point(series.length - 1);
            ctx.beginPath();
            ctx.arc(x, y, 22, 0, Math.PI * 2);
            ctx.fillStyle = scene.tile(1).bg;
            ctx.fill();
            ctx.lineWidth = 6;
            ctx.strokeStyle = panel.ink;
            ctx.stroke();
          }
          label(scene, f.date(followers.from), x0, top + 76, { color: panel.ink, size: 24 });
          label(scene, f.date(followers.to), x0 + w, top + 76, {
            color: panel.ink,
            size: 24,
            align: "right",
          });
          display(
            scene,
            fill(labels.followersRange, {
              start: f.number(followers.start),
              end: f.number(followers.end),
            }),
            x0,
            top + height - 50,
            { size: 60, color: panel.ink, maxWidth: w },
          );
        });
      },
    });
  }

  if (habits.topHour !== null) {
    const topHour = habits.topHour;
    slides.push({
      key: "habits",
      duration: 4.4,
      shape: "orb",
      draw(scene, t) {
        const { ctx } = scene;
        rise(scene, beat(t, 0.1), () => label(scene, labels.habitsKicker, M, 380, { size: 36 }));
        reveal(scene, beat(t, 0.2, 0.6), 380, 640, () =>
          display(scene, f.hour(topHour), M - 6, 620, { size: 250 }),
        );
        const panel = scene.tile(0);
        const top = 700;
        const height = 620;
        grow(scene, pop(t, 0.5), W / 2, top + height / 2, () => {
          block(scene, M, top, CONTENT, height, panel.bg, 48);
          const cx = W / 2;
          const cy = top + height / 2;
          const inner = 105;
          const reach = 130;
          const max = Math.max(...habits.hourCounts, 1);
          const step = (Math.PI * 2) / 24;
          habits.hourCounts.forEach((count, hour) => {
            const p = beat(t, 0.7 + hour * 0.03, 0.6);
            const length = 16 + reach * (count / max) * p;
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(hour * step - Math.PI / 2);
            ctx.globalAlpha *= hour === topHour ? 1 : 0.35;
            ctx.fillStyle = hour === topHour ? scene.tile(1).bg : panel.ink;
            roundRect(scene, inner, -13, length, 26, 13);
            ctx.fill();
            ctx.restore();
          });
          for (const hour of [0, 6, 12, 18]) {
            const a = hour * step - Math.PI / 2;
            const r = inner + reach + 38;
            label(scene, f.hour(hour), cx + Math.cos(a) * r, cy + Math.sin(a) * r + 10, {
              color: panel.ink,
              size: 28,
              weight: 500,
              align: "center",
              maxWidth: 170,
            });
          }
        });
        const row = top + height + GAP;
        if (habits.topWeekday !== null) {
          grow(scene, pop(t, 1.2), M + half / 2, row + 150, () =>
            statTile(
              scene,
              scene.tile(1),
              M,
              row,
              half,
              300,
              labels.favoriteDay,
              f.weekday(habits.topWeekday!),
              84,
            ),
          );
        }
        if (habits.bestHour !== null) {
          grow(scene, pop(t, 1.35), M + half * 1.5 + GAP, row + 150, () =>
            statTile(
              scene,
              scene.tile(2),
              M + half + GAP,
              row,
              half,
              300,
              labels.bestHour,
              f.hour(habits.bestHour!),
              84,
            ),
          );
        }
      },
    });
  }

  if (persona && personaLabels) {
    slides.push({
      key: "persona",
      duration: 4.6,
      shape: "burst",
      draw(scene, t) {
        rise(scene, beat(t, 0.1), () => label(scene, labels.personaKicker, M, 520, { size: 36 }));
        const lines = wrap(scene, f, personaLabels.name, {
          size: 150,
          weight: 700,
          maxWidth: CONTENT,
          maxLines: 3,
          tracking: -0.045,
        });
        lines.forEach((line, i) =>
          reveal(scene, beat(t, 0.35 + i * 0.18, 0.6), 540 + i * 160, 710 + i * 160, () =>
            display(scene, line, M - 6, 690 + i * 160, { size: 150 }),
          ),
        );
        const y = 690 + lines.length * 160;
        rise(scene, beat(t, 1.0), () =>
          balance(scene, f, personaLabels.description, {
            size: 52,
            maxWidth: CONTENT,
            maxLines: 3,
          }).forEach((line, i) =>
            text(scene, line, M, y + i * 70, { size: 52, color: scene.colours.sub }),
          ),
        );
        const row = y + 280;
        grow(scene, pop(t, 1.4), M + half / 2, row + 140, () =>
          statTile(
            scene,
            scene.tile(0),
            M,
            row,
            half,
            280,
            labels.statTopHour,
            f.hour(habits.topHour ?? 0),
            84,
          ),
        );
        grow(scene, pop(t, 1.55), M + half * 1.5 + GAP, row + 140, () =>
          statTile(
            scene,
            scene.tile(1),
            M + half + GAP,
            row,
            half,
            280,
            labels.statStreak,
            fill(labels.days, { count: f.number(review.longestStreak) }),
            84,
          ),
        );
      },
    });
  }

  // ── Summary cards ───────────────────────────────────────────────────

  const stat = {
    posts: f.number(review.posts),
    views: big(review.totals.views),
    streak: fill(labels.days, { count: f.number(review.longestStreak) }),
    bestMonth: review.bestMonth ? f.month(review.bestMonth) : "—",
    bestDay: habits.topWeekday === null ? "—" : f.weekday(habits.topWeekday),
    topHour: habits.topHour === null ? "—" : f.hour(habits.topHour),
    persona: personaLabels?.name ?? "—",
    followers:
      followers && followers.net > 0
        ? ([labels.statFollowers, `+${f.number(followers.net)}`] as const)
        : ([labels.statActiveDays, f.number(review.activeDays)] as const),
  };

  const header = (scene: Scene, y: number, ink: string, sub: string, avatar: Swatch) => {
    // Laid out like a Threads profile header: name and handle left, avatar right.
    monogram(scene, review.username, W - M - 66, y + 56, 66, avatar);
    display(scene, fill(labels.summaryTitle, { year }), M, y + 70, {
      size: 84,
      color: ink,
      maxWidth: CONTENT - 180,
    });
    text(scene, review.username, M, y + 126, {
      size: 38,
      weight: 400,
      color: sub,
      maxWidth: CONTENT - 180,
    });
  };

  const footer = (scene: Scene, ink: string) => {
    label(scene, `● ${labels.brand}`, M, H - 90, { color: ink, size: 24 });
    label(scene, `${labels.yearInReview} ${year}`, W - M, H - 90, {
      color: ink,
      size: 24,
      align: "right",
    });
  };

  const summaries: Record<CardStyle, (scene: Scene, t: number) => void> = {
    grid(scene, t) {
      rise(scene, beat(t, 0.05), () =>
        header(scene, 200, scene.colours.ink, scene.colours.sub, scene.tile(3)),
      );
      const y = 380;
      const wide = CONTENT * 0.6 - GAP / 2;
      const narrow = CONTENT - wide - GAP;
      const tiles: Array<[number, number, number, number, number, string, string, number]> = [
        // x, y, w, h, tile, label, value, size
        [M, y, wide, 400, 0, labels.statPosts, stat.posts, 190],
        [M + wide + GAP, y, narrow, 400, 1, labels.statStreak, stat.streak, 96],
      ];
      const third = (CONTENT - GAP * 2) / 3;
      const y2 = y + 400 + GAP;
      tiles.push(
        [M, y2, third, 270, 2, labels.statBestMonth, stat.bestMonth, 64],
        [M + third + GAP, y2, third, 270, 3, labels.statBestDay, stat.bestDay, 64],
        [M + (third + GAP) * 2, y2, third, 270, 4, labels.statViews, stat.views, 72],
      );
      tiles.forEach(([x, ty, w, h, tile, name, value, size], i) =>
        grow(scene, pop(t, 0.2 + i * 0.1), x + w / 2, ty + h / 2, () =>
          statTile(scene, scene.tile(tile), x, ty, w, h, name, value, size),
        ),
      );
      const y3 = y2 + 270 + GAP;
      rise(scene, beat(t, 0.75), () => {
        outline(scene, M, y3, CONTENT, 150, scene.colours.ink);
        label(scene, labels.statPersona, M + 40, y3 + 88, { size: 26, color: scene.colours.ink });
        display(scene, stat.persona, W - M - 40, y3 + 98, {
          size: 60,
          align: "right",
          maxWidth: CONTENT - 340,
        });
      });
      const y4 = y3 + 150 + GAP;
      rise(scene, beat(t, 0.85), () =>
        statTile(scene, scene.tile(5), M, y4, half, 230, stat.followers[0], stat.followers[1], 80),
      );
      rise(scene, beat(t, 0.95), () =>
        statTile(
          scene,
          scene.tile(6),
          M + half + GAP,
          y4,
          half,
          230,
          labels.statTopHour,
          stat.topHour,
          80,
        ),
      );
      calendar(scene, review, M, y4 + 230 + 50, CONTENT, beat(t, 1, 1.2), {
        on: theme.dot === scene.colours.bg ? scene.colours.ink : theme.dot,
        off: theme.line,
      });
      footer(scene, scene.colours.ink);
    },
    list(scene, t) {
      const { ctx } = scene;
      // The whole card in one tile colour, like a printed poster.
      const s = scene.tile(1);
      ctx.fillStyle = s.bg;
      ctx.fillRect(0, 0, W, H);
      rise(scene, beat(t, 0.05), () => header(scene, 200, s.ink, s.ink, scene.tile(0)));
      calendar(scene, review, M, 400, CONTENT, beat(t, 0.2, 1.1), {
        on: s.ink,
        off: "rgba(127, 127, 127, 0.25)",
      });
      const colY = 650;
      rise(scene, beat(t, 0.45), () => {
        label(scene, labels.topPosts, M, colY, { color: s.ink, size: 24 });
        review.topPosts.slice(0, 5).forEach((post, i) => {
          const [line] = wrap(scene, f, post.text, {
            size: 34,
            weight: 700,
            maxWidth: half - 60,
            maxLines: 1,
          });
          text(scene, String(i + 1), M, colY + 70 + i * 62, {
            size: 28,
            weight: 600,
            color: s.ink,
          });
          text(scene, line ?? "", M + 44, colY + 70 + i * 62, {
            size: 34,
            weight: 700,
            color: s.ink,
            maxWidth: half - 60,
          });
        });
        const x = M + half + GAP;
        label(scene, labels.peakMoments, x, colY, { color: s.ink, size: 24 });
        const peaks: Array<[string, string]> = [
          [stat.bestMonth, labels.statBestMonth],
          [stat.bestDay, labels.statBestDay],
          [stat.topHour, labels.statTopHour],
        ];
        peaks.forEach(([value, name], i) => {
          display(scene, value, x, colY + 80 + i * 106, { size: 50, color: s.ink, maxWidth: half });
          text(scene, name, x, colY + 118 + i * 106, { size: 28, color: s.ink, maxWidth: half });
        });
      });
      const rows: Array<[string, string]> = [
        [labels.statPosts, stat.posts],
        [labels.statViews, stat.views],
        [stat.followers[0], stat.followers[1]],
        [labels.statStreak, stat.streak],
      ];
      rows.forEach(([name, value], i) => {
        const y = 1020 + i * 175;
        rise(scene, beat(t, 0.7 + i * 0.12), () => {
          ctx.fillStyle = s.ink;
          ctx.fillRect(M, y, CONTENT, 4);
          label(scene, name, M, y + 104, { color: s.ink, size: 26, maxWidth: 360 });
          display(scene, value, W - M, y + 140, {
            size: 140,
            color: s.ink,
            align: "right",
            maxWidth: CONTENT - 380,
          });
        });
      });
      footer(scene, s.ink);
    },
    bold(scene, t) {
      rise(scene, beat(t, 0.05), () => {
        monogram(scene, review.username, M + 30, 236, 30, scene.tile(3));
        text(scene, review.username, M + 80, 246, {
          size: 34,
          weight: 600,
          color: scene.colours.ink,
        });
        label(scene, year, W - M, 246, { color: scene.colours.ink, align: "right" });
      });
      rise(scene, beat(t, 0.15), () => display(scene, labels.headlineLead, M, 400, { size: 72 }));
      reveal(scene, beat(t, 0.25, 0.6), 410, 700, () =>
        display(scene, stat.posts, M - 10, 680, {
          size: 300,
          color: scene.tile(0).bg === scene.colours.bg ? scene.colours.ink : scene.tile(0).bg,
        }),
      );
      rise(scene, beat(t, 0.4), () => display(scene, labels.headlineTail, M, 790, { size: 72 }));
      const cells: Array<[string, string, boolean]> = [
        [labels.statStreak, stat.streak, true],
        [labels.statViews, stat.views, false],
        [labels.statBestMonth, stat.bestMonth, false],
        [labels.statBestDay, stat.bestDay, false],
        [labels.statTopHour, stat.topHour, false],
        [labels.statPersona, stat.persona, true],
      ];
      cells.forEach(([name, value, filled], i) => {
        const x = M + (i % 2) * (half + GAP);
        const y = 880 + Math.floor(i / 2) * (220 + GAP);
        grow(scene, pop(t, 0.5 + i * 0.08), x + half / 2, y + 110, () => {
          if (filled) {
            statTile(scene, scene.tile(i === 0 ? 1 : 2), x, y, half, 220, name, value, 64);
          } else {
            outline(scene, x, y, half, 220, scene.colours.ink);
            label(scene, name, x + 36, y + 62, {
              color: scene.colours.ink,
              size: 24,
              maxWidth: half - 72,
            });
            display(scene, value, x + 34, y + 180, { size: 64, maxWidth: half - 68 });
          }
        });
      });
      calendar(scene, review, M, 880 + 3 * (220 + GAP) + 30, CONTENT, beat(t, 1.1, 1.1), {
        on: theme.dot === scene.colours.bg ? scene.colours.ink : theme.dot,
        off: theme.line,
      });
      footer(scene, scene.colours.ink);
    },
  };

  // The other layouts tell the same story from the same figures, slide for slide.
  const layout = input.layout ?? "classic";
  if (layout !== "classic") {
    const contents = slideContents(review, labels, f);
    slides.forEach((slide, index) => {
      const content = contents[slide.key];
      if (!content) return;
      slide.shape = "none";
      if (layout === "minimal") {
        slide.draw = (scene, t) => drawMinimal(scene, f, content, t);
      } else {
        // The feed column is the app's light or dark surface; the colourway
        // fills the page around it and returns in the attached image.
        const media = theme.slides[index % theme.slides.length]!;
        slide.colours = media;
        slide.draw = (scene, t) => drawThreadsFeed(scene, f, review, content, media, t);
      }
    });
  }

  const drawSummary = summaries[input.cardStyle];
  slides.push({ key: "summary", duration: 5.5, shape: "none", draw: drawSummary });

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
    theme,
    fonts: input.fonts,
    username: review.username,
    year: review.year,
    drawSummary,
  };
}

// ── Alternative layouts ───────────────────────────────────────────────

/** What one slide says, independent of how a layout draws it. */
interface SlideContent {
  kicker: string;
  /** The headline: a figure or a word. `count` animates it from zero. */
  figure: string;
  count?: (p: number) => string;
  unit?: string;
  /** A line or paragraph under the headline: a subtitle, a description, a post. */
  note?: { text: string; strong?: boolean };
  facts: Array<[string, string]>;
  /** Ranked rows, for the top posts. */
  list?: Array<{ title: string; meta: string }>;
  /** The posts themselves, where the slide is about them. */
  posts?: YearReviewTopPost[];
}

function slideContents(
  review: YearReview,
  labels: StoryLabels,
  f: StoryFormat,
): Record<string, SlideContent> {
  const big = (n: number) => (n >= 100_000 ? f.compact(n) : f.number(n));
  const days = (n: number) => fill(labels.days, { count: f.number(n) });
  const year = String(review.year);
  const out: Record<string, SlideContent> = {};
  out.intro = {
    kicker: labels.yearInReview,
    figure: year,
    note: { text: labels.onThreads, strong: true },
    facts: review.isComplete
      ? []
      : [[review.username, fill(labels.soFar, { date: f.date(review.through) })]],
  };
  out.posts = {
    kicker: labels.postsKicker,
    figure: f.number(review.posts),
    count: (p) => f.number(Math.round(review.posts * p)),
    unit: labels.postsUnit,
    facts: [
      [labels.streak, days(review.longestStreak)],
      [labels.activeDays, f.number(review.activeDays)],
    ],
  };
  out.views = {
    kicker: labels.viewsKicker,
    figure: big(review.totals.views),
    unit: labels.viewsUnit,
    facts: [
      [labels.likes, f.number(review.totals.likes)],
      [labels.replies, f.number(review.totals.replies)],
      [labels.reposts, f.number(review.totals.reposts)],
      [labels.shares, f.number(review.totals.shares)],
    ],
  };
  if (review.bestMonth !== null) {
    const month = review.monthly[review.bestMonth - 1]!;
    out.months = {
      kicker: labels.bestMonthKicker,
      figure: f.month(review.bestMonth),
      note: { text: fill(labels.bestMonthViews, { count: f.number(month.views) }) },
      facts: [
        [labels.statPosts, f.number(month.posts)],
        [labels.statViews, f.number(month.views)],
      ],
    };
  }
  const [top] = review.topPosts;
  if (top) {
    out["top-post"] = {
      kicker: labels.topPostBadge.replace("{year}", year),
      figure: f.number(top.views),
      count: (p) => f.number(Math.round(top.views * p)),
      unit: labels.views,
      note: { text: top.text, strong: true },
      posts: [top],
      facts: [
        [labels.likes, f.number(top.likes)],
        [labels.replies, f.number(top.replies)],
        [labels.reposts, f.number(top.reposts)],
      ],
    };
  }
  if (review.topPosts.length > 1) {
    out["top-posts"] = {
      kicker: labels.topPostsKicker,
      figure: "",
      facts: [],
      posts: review.topPosts,
      list: review.topPosts.map((post) => ({
        title: post.text,
        meta: `${f.date(post.date)} · ${fill(labels.viewsCount, { count: f.compact(post.views) })}`,
      })),
    };
  }
  const followers = review.followers;
  if (followers) {
    const sign = followers.net >= 0 ? "+" : "−";
    out.followers = {
      kicker: followers.net >= 0 ? labels.followersKicker : labels.followersKickerDown,
      figure: `${sign}${f.number(Math.abs(followers.net))}`,
      count: (p) => `${sign}${f.number(Math.round(Math.abs(followers.net) * p))}`,
      unit: labels.followersUnit,
      facts: [
        [
          `${f.date(followers.from)} – ${f.date(followers.to)}`,
          fill(labels.followersRange, {
            start: f.number(followers.start),
            end: f.number(followers.end),
          }),
        ],
      ],
    };
  }
  const habits = review.habits;
  if (habits.topHour !== null) {
    const facts: Array<[string, string]> = [];
    if (habits.topWeekday !== null) facts.push([labels.favoriteDay, f.weekday(habits.topWeekday)]);
    if (habits.bestHour !== null) facts.push([labels.bestHour, f.hour(habits.bestHour)]);
    out.habits = { kicker: labels.habitsKicker, figure: f.hour(habits.topHour), facts };
  }
  if (review.persona) {
    const persona = labels.personas[review.persona];
    const facts: Array<[string, string]> = [[labels.statStreak, days(review.longestStreak)]];
    if (habits.topHour !== null) facts.unshift([labels.statTopHour, f.hour(habits.topHour)]);
    out.persona = {
      kicker: labels.personaKicker,
      figure: persona.name,
      note: { text: persona.description },
      facts,
    };
  }
  return out;
}

function hairline(scene: Scene, x: number, y: number, w: number, colour: string) {
  scene.ctx.fillStyle = colour;
  scene.ctx.fillRect(x, y, w, 2);
}

/**
 * Minimal: type alone on the slide colour. A kicker, one oversized headline,
 * then the supporting figures as ruled rows, the block centred in the frame.
 */
function drawMinimal(scene: Scene, f: StoryFormat, c: SlideContent, t: number) {
  const size = 300;
  const unit = c.unit ? unitPlacement(scene, c.figure, size, c.unit, 96) : null;
  const noteSize = c.note?.strong ? 72 : 52;
  const noteLines = c.note
    ? balance(scene, f, c.note.text, {
        size: noteSize,
        weight: c.note.strong ? 700 : 400,
        maxWidth: CONTENT,
        maxLines: c.list ? 2 : 5,
      })
    : [];
  const noteLeading = noteSize * 1.3;
  const listRow = 170;

  const kickerH = 90;
  const figureH = c.figure ? size * 0.78 : 0;
  const unitH = unit && !unit.inline ? 120 : 0;
  const noteH = noteLines.length ? 50 + noteLines.length * noteLeading : 0;
  const factsH = c.facts.length ? 90 + c.facts.length * 120 : 0;
  const listH = c.list ? c.list.length * listRow : 0;
  const total = kickerH + figureH + unitH + noteH + factsH + listH;
  let y = Math.max(240, (H - total) / 2);

  const kickerY = y + 40;
  rise(scene, beat(t, 0.1), () => label(scene, c.kicker, M, kickerY, { size: 40 }));
  y += kickerH;

  if (c.figure) {
    const baseline = y + figureH;
    const value = c.count ? c.count(beat(t, 0.25, 1.3)) : c.figure;
    reveal(scene, beat(t, 0.2, 0.6), y - 40, baseline + 40, () =>
      display(scene, value, M - 8, baseline, { size }),
    );
    if (c.unit && unit) {
      rise(scene, beat(t, 0.5), () =>
        unit.inline
          ? display(scene, c.unit!, M - 8 + unitOffset(scene, unit.dx, value, size, 96), baseline, {
              size: 96,
            })
          : display(scene, c.unit!, M, baseline + 110, { size: 96 }),
      );
    }
    y = baseline + unitH;
  }

  if (noteLines.length) {
    y += 50;
    const top = y;
    rise(scene, beat(t, 0.7), () =>
      noteLines.forEach((line, i) =>
        text(scene, line, M, top + noteSize + i * noteLeading, {
          size: noteSize,
          weight: c.note!.strong ? 700 : 400,
          color: c.note!.strong ? scene.colours.ink : scene.colours.sub,
          tracking: c.note!.strong ? tightness(line, -0.02) : 0,
        }),
      ),
    );
    y += noteLines.length * noteLeading;
  }

  if (c.facts.length) {
    y += 90;
    c.facts.forEach(([name, value], i) => {
      const row = y + i * 120;
      rise(scene, beat(t, 0.9 + i * 0.12), () => {
        hairline(scene, M, row, CONTENT, scene.theme.line);
        label(scene, name, M, row + 78, { size: 34, maxWidth: CONTENT * 0.55 });
        display(scene, value, W - M, row + 82, {
          size: 56,
          align: "right",
          maxWidth: CONTENT * 0.45,
        });
      });
    });
    y += c.facts.length * 120;
  }

  c.list?.forEach((item, i) => {
    const row = y + i * listRow;
    rise(scene, beat(t, 0.4 + i * 0.14), () => {
      hairline(scene, M, row, CONTENT, scene.theme.line);
      display(scene, String(i + 1), M, row + 96, { size: 72 });
      const [title] = wrap(scene, f, item.title, {
        size: 44,
        weight: 600,
        maxWidth: CONTENT - 110,
        maxLines: 1,
      });
      text(scene, title ?? "", M + 110, row + 74, { size: 44, weight: 600 });
      label(scene, item.meta, M + 110, row + 128, { size: 30 });
    });
  });
}

/**
 * Threads: each slide is the app's feed. The viewer's post carries the
 * kicker as its text and the headline as an attached image in the slide's
 * tile colour; ranked posts appear as the feed itself, rule between each.
 */
function drawThreadsFeed(
  scene: Scene,
  f: StoryFormat,
  review: YearReview,
  c: SlideContent,
  media: Swatch,
  t: number,
) {
  const { ctx } = scene;
  const card = scene.theme.post;
  const u = 2.9;
  // The feed sits in a column framed on both sides, as on threads.com.
  const margin = 44;
  const inner = 16 * u;
  const edge = margin + inner;
  const avatar = 36 * u;
  const column = edge + avatar + 12 * u;
  const width = W - edge - column;
  const body = 15 * u;
  const leading = 21 * u;
  const rule = (y: number) => hairline(scene, margin, y, W - margin * 2, card.line);

  // The column is drawn at once rather than animated: it is the page, not
  // content. It closes around what it holds, with the colourway showing below.
  const surface = (top: number, bottom: number) => {
    roundRect(scene, margin + 1, top, W - margin * 2 - 2, bottom - top, 20 * u);
    ctx.fillStyle = card.bg;
    ctx.fill();
    ctx.strokeStyle = card.line;
    ctx.lineWidth = 2;
    ctx.stroke();
  };

  // Ranked posts: the feed as Threads draws it, row after row.
  if (c.list && c.posts) {
    const posts = c.posts.map((post, i): PostContent => ({
        username: review.username,
        date: f.date(post.date),
        text: post.text,
        likes: post.likes,
        replies: post.replies,
        reposts: post.reposts,
        corner: c.list![i]!.meta.split(" · ")[1],
    }));
    const options = (y: number, scale: number) => ({
      x: margin,
      y,
      w: W - margin * 2,
      u: scale,
      maxLines: 2,
      colours: card,
      avatar: card.avatar,
      pad: inner,
    });
    const heading = 110;
    const measure = (scale: number) =>
      posts.reduce(
        (sum, post) => sum + threadsPost(scene, f, post, { ...options(0, scale), draw: false }),
        heading,
      );
    // The largest type at which the whole column clears the foot of the frame.
    let scale = 2.4;
    while (scale > 1.8 && measure(scale) > H - 170 - 90) scale -= 0.1;
    const total = measure(scale);
    const top = Math.max(170, (H - total) / 2);
    surface(top, top + total);
    rise(scene, beat(t, 0.1), () =>
      label(scene, c.kicker, edge, top + 70, { size: 38, color: card.sub }),
    );
    let y = top + heading;
    posts.forEach((post, i) => {
      const o = options(y, scale);
      const height = threadsPost(scene, f, post, { ...o, draw: false });
      const at = y;
      rise(scene, beat(t, 0.3 + i * 0.15), () => {
        rule(at);
        threadsPost(scene, f, post, o);
      });
      y += height;
    });
    return;
  }

  // One post: header, text, the attached image, then the action row.
  const post = c.posts?.[0];
  const paragraphs = post ? [post.text] : [c.kicker, ...(c.note ? [c.note.text] : [])];
  const lines = paragraphs.flatMap((paragraph, i) =>
    wrap(scene, f, paragraph, { size: body, maxWidth: width, maxLines: post ? 6 : 4 }).map(
      (line, j) => ({ line, gap: i > 0 && j === 0 }),
    ),
  );

  // The attached image: the headline and its figures on a tile.
  const tile = media;
  const inset = 28;
  const innerW = width - inset * 2;
  const size = 230;
  const unit = c.unit ? unitPlacementIn(scene, c.figure, size, c.unit, 80, innerW) : null;
  const factRow = 86;
  const kickerH = post ? 70 : 0;
  const figureH = size * 0.8 + (unit && !unit.inline ? 100 : 0);
  const factsH = c.facts.length ? 40 + c.facts.length * factRow : 0;
  const mediaH = inset + kickerH + figureH + factsH + inset + 10;

  const headerH = 21 * u;
  const textH = lines.length * leading + lines.filter((l) => l.gap).length * 10 * u;
  const height = 14 * u + headerH + textH + 10 * u + mediaH + 12 * u + 20 * u + 14 * u;
  const y0 = Math.max(220, (H - height) / 2 - 40);

  surface(y0, y0 + height);
  rise(scene, beat(t, 0.05, 0.5), () => {
    const top = y0 + 14 * u;
    monogram(scene, review.username, edge + avatar / 2, top + avatar / 2, avatar / 2, card.avatar);
    const handle = text(scene, review.username, column, top + 15 * u, {
      size: 15 * u,
      weight: 600,
      color: card.ink,
      maxWidth: width * 0.6,
    });
    text(
      scene,
      post ? f.date(post.date) : String(review.year),
      column + handle + 8 * u,
      top + 15 * u,
      {
        size: 15 * u,
        weight: 400,
        color: card.sub,
      },
    );
    icon(scene, "more", W - edge - 20 * u, top + 1 * u, 20 * u, card.ink);
    let y = top + headerH;
    for (const { line, gap } of lines) {
      if (gap) y += 10 * u;
      text(scene, line, column, y + 15 * u, {
        size: body,
        weight: 400,
        color: card.ink,
        maxWidth: width,
        tracking: tightness(line, 0),
      });
      y += leading;
    }
  });

  const mediaTop = y0 + 14 * u + headerH + textH + 10 * u;
  grow(scene, pop(t, 0.35, 0.7), column + width / 2, mediaTop + mediaH / 2, () => {
    block(scene, column, mediaTop, width, mediaH, tile.bg, 14 * u);
    roundRect(scene, column, mediaTop, width, mediaH, 14 * u);
    ctx.strokeStyle = card.line;
    ctx.lineWidth = 2;
    ctx.stroke();
    const x = column + inset;
    let y = mediaTop + inset;
    if (post) {
      text(scene, c.kicker, x, y + 44, {
        size: 36,
        weight: 600,
        color: tile.ink,
        maxWidth: innerW,
      });
      y += kickerH;
    }
    const baseline = y + size * 0.8;
    const value = c.count ? c.count(beat(t, 0.6, 1.3)) : c.figure;
    display(scene, value, x - 4, baseline, { size, color: tile.ink, maxWidth: innerW });
    if (c.unit && unit) {
      if (unit.inline)
        display(scene, c.unit, x - 4 + unitOffset(scene, unit.dx, value, size, 80), baseline, {
          size: 80,
          color: tile.ink,
        });
      else display(scene, c.unit, x, baseline + 96, { size: 80, color: tile.ink });
    }
    y += figureH;
    if (c.facts.length) {
      y += 40;
      c.facts.forEach(([name, value], i) => {
        const row = y + i * factRow;
        ctx.save();
        ctx.globalAlpha *= 0.25;
        hairline(scene, x, row, innerW, tile.ink);
        ctx.restore();
        ctx.save();
        ctx.globalAlpha *= 0.75;
        text(scene, name, x, row + 56, {
          size: 30,
          weight: 500,
          color: tile.ink,
          maxWidth: innerW * 0.55,
        });
        ctx.restore();
        text(scene, value, x + innerW, row + 58, {
          size: 40,
          weight: 700,
          color: tile.ink,
          align: "right",
          maxWidth: innerW * 0.45,
        });
      });
    }
  });

  // The action row, with the post's own counts where it is a real post.
  const actions = mediaTop + mediaH + 12 * u;
  rise(scene, beat(t, 0.9), () => {
    let x = column - 2 * u;
    const counts: Array<[IconName, number | null]> = [
      ["heart", post?.likes ?? null],
      ["reply", post?.replies ?? null],
      ["repost", post?.reposts ?? null],
      ["share", null],
    ];
    for (const [name, count] of counts) {
      icon(scene, name, x, actions, 19 * u, card.ink);
      x += 19 * u + 4 * u;
      if (count) {
        x += text(
          scene,
          count < 10_000 ? f.number(count) : f.compact(count),
          x,
          actions + 14.5 * u,
          {
            size: 13 * u,
            weight: 400,
            color: card.ink,
          },
        );
      }
      x += 14 * u;
    }
  });
}

/** `unitPlacement` for a column that starts at `x = 0` and is `width` wide. */
function unitPlacementIn(
  scene: Scene,
  figure: string,
  size: number,
  unit: string,
  unitSize: number,
  width: number,
) {
  const { ctx } = scene;
  setFont(scene, size, 700, false, tightness(figure, -0.035));
  const figureWidth = Math.min(ctx.measureText(figure).width, width);
  setFont(scene, unitSize, 700, false, tightness(unit, -0.035));
  const unitWidth = ctx.measureText(unit).width;
  ctx.letterSpacing = "0px";
  const gap = unitSize * 0.28;
  return figureWidth + gap + unitWidth <= width
    ? { inline: true, dx: figureWidth + gap }
    : { inline: false, dx: 0 };
}

export function slideAt(story: Story, time: number) {
  const index = story.starts.findLastIndex((start) => start <= time);
  return Math.max(0, index);
}

function sceneFor(ctx: CanvasRenderingContext2D, story: Story, index: number): Scene {
  const { theme } = story;
  return {
    ctx,
    fonts: story.fonts,
    theme,
    colours: story.slides[index]?.colours ?? theme.slides[index % theme.slides.length]!,
    tile: (i) => theme.tiles[(i + index) % theme.tiles.length]!,
  };
}

type Buffer = { canvas: HTMLCanvasElement | OffscreenCanvas; ctx: CanvasRenderingContext2D };
const buffers = new WeakMap<object, Buffer>();

/** A scratch canvas the size of `target`, kept per target and reused frame to frame. */
function crossfadeBuffer(target: HTMLCanvasElement | OffscreenCanvas): Buffer | null {
  let buffer = buffers.get(target);
  if (!buffer) {
    const canvas =
      typeof document !== "undefined"
        ? document.createElement("canvas")
        : typeof OffscreenCanvas !== "undefined"
          ? new OffscreenCanvas(1, 1)
          : null;
    const ctx = canvas?.getContext("2d") as CanvasRenderingContext2D | null | undefined;
    if (!canvas || !ctx) return null;
    buffer = { canvas, ctx };
    buffers.set(target, buffer);
  }
  if (buffer.canvas.width !== target.width) buffer.canvas.width = target.width;
  if (buffer.canvas.height !== target.height) buffer.canvas.height = target.height;
  return buffer;
}

function paintSlide(story: Story, scene: Scene, index: number, local: number, time: number) {
  const { ctx } = scene;
  const slide = story.slides[index]!;
  ctx.fillStyle = scene.colours.bg;
  ctx.fillRect(0, 0, W, H);
  backgroundShape(scene, slide.shape, time);
  slide.draw(scene, local);
}

/**
 * Paints the story at `time` seconds. `chrome` adds the progress bars and
 * handle along the top that a story viewer expects; the still leaves them out.
 */
export function renderStory(
  ctx: CanvasRenderingContext2D,
  story: Story,
  time: number,
  options: { chrome?: boolean } = {},
) {
  const clamped = Math.min(Math.max(time, 0), story.duration - 1e-3);
  const index = slideAt(story, clamped);
  const local = clamped - story.starts[index]!;
  const last = index === story.slides.length - 1;
  const scene = sceneFor(ctx, story, index);

  ctx.save();
  ctx.setTransform(ctx.canvas.width / W, 0, 0, ctx.canvas.height / H, 0, 0);
  ctx.globalAlpha = 1;
  // A true crossfade: the new slide fades in over the last frame of the one
  // before, so no frame ever shows a bare background between them.
  const fade = index === 0 ? 1 : easeOut(clamp(local / CROSSFADE));
  if (fade < 1) {
    const before = index - 1;
    paintSlide(story, sceneFor(ctx, story, before), before, story.slides[before]!.duration, time);
  }
  const buffer = fade < 1 ? crossfadeBuffer(ctx.canvas) : null;
  if (buffer) {
    // The incoming slide is painted whole, then blended once. Painting it at
    // partial opacity straight onto the canvas would let its own layers show
    // through each other (a page colour through the feed laid over it).
    buffer.ctx.setTransform(1, 0, 0, 1, 0, 0);
    buffer.ctx.clearRect(0, 0, buffer.canvas.width, buffer.canvas.height);
    buffer.ctx.setTransform(ctx.canvas.width / W, 0, 0, ctx.canvas.height / H, 0, 0);
    buffer.ctx.globalAlpha = 1;
    paintSlide(story, sceneFor(buffer.ctx, story, index), index, local, clamped);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = fade;
    ctx.drawImage(buffer.canvas, 0, 0);
    ctx.setTransform(ctx.canvas.width / W, 0, 0, ctx.canvas.height / H, 0, 0);
  } else {
    ctx.globalAlpha = fade;
    paintSlide(story, scene, index, local, clamped);
  }
  ctx.globalAlpha = 1;

  if (options.chrome !== false) {
    // The story viewer's own header: thin segment bars, then avatar, handle and time.
    const gap = 6;
    const count = story.slides.length;
    const edge = 40;
    const width = (W - 2 * edge - gap * (count - 1)) / count;
    story.slides.forEach((s, i) => {
      const x = edge + i * (width + gap);
      const progress = i < index ? 1 : i > index ? 0 : local / s.duration;
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = scene.colours.ink;
      roundRect(scene, x, 40, width, 5, 2.5);
      ctx.fill();
      ctx.globalAlpha = 1;
      if (progress > 0) {
        roundRect(scene, x, 40, width * progress, 5, 2.5);
        ctx.fill();
      }
    });
    if (!last) {
      monogram(scene, story.username, edge + 30, 106, 30, {
        bg: scene.colours.ink,
        ink: scene.colours.bg,
      });
      const handle = text(scene, story.username, edge + 76, 117, {
        size: 32,
        weight: 600,
        color: scene.colours.ink,
        maxWidth: W - 2 * edge - 260,
      });
      ctx.save();
      ctx.globalAlpha = 0.7;
      text(scene, String(story.year), edge + 76 + handle + 16, 117, {
        size: 32,
        weight: 400,
        color: scene.colours.ink,
      });
      ctx.restore();
    }
  }
  ctx.restore();
}

/** The settled summary card without the story chrome, for the still image. */
export function renderSummary(ctx: CanvasRenderingContext2D, story: Story) {
  const index = story.slides.length - 1;
  const scene = sceneFor(ctx, story, index);
  ctx.save();
  ctx.setTransform(ctx.canvas.width / W, 0, 0, ctx.canvas.height / H, 0, 0);
  ctx.fillStyle = scene.colours.bg;
  ctx.fillRect(0, 0, W, H);
  story.drawSummary(scene, 10);
  ctx.restore();
}
