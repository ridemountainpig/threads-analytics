// Turns the story into files on the viewer's device: a video recorded from a
// canvas with MediaRecorder, and a still of the summary slide. Both are made
// in the browser; the dashboard never sees the pixels except on the desktop
// app, where WKWebView can't download a blob and the server writes the file.

import { isDesktopApp } from "@/lib/runtime-target";
import {
  renderStory,
  renderSummary,
  STORY_HEIGHT,
  STORY_WIDTH,
  type Story,
} from "./story-renderer";

const FPS = 30;
const BITRATE = 8_000_000;
/** The closing frame holds a moment, so a player that stops on it shows the summary. */
const HOLD_SECONDS = 0.6;

// MP4 first: it plays and uploads everywhere. Safari and Chrome 126+ record it;
// Firefox and older Chromium fall back to WebM. With a soundtrack, the types
// that name an audio codec go first so the recorder picks AAC or Opus.
const AUDIO_TYPES = [
  ["video/mp4;codecs=avc1.640028,mp4a.40.2", "mp4"],
  ["video/mp4;codecs=avc1,mp4a.40.2", "mp4"],
  ["video/webm;codecs=vp9,opus", "webm"],
  ["video/webm;codecs=vp8,opus", "webm"],
] as const;
const VIDEO_TYPES = [
  ["video/mp4;codecs=avc1.640028", "mp4"],
  ["video/mp4;codecs=avc1", "mp4"],
  ["video/mp4", "mp4"],
  ["video/webm;codecs=vp9", "webm"],
  ["video/webm;codecs=vp8", "webm"],
  ["video/webm", "webm"],
] as const;

export function pickVideoType(withAudio = false): { mimeType: string; extension: string } | null {
  if (typeof MediaRecorder === "undefined" || typeof HTMLCanvasElement === "undefined") {
    return null;
  }
  if (!("captureStream" in HTMLCanvasElement.prototype)) return null;
  const types = withAudio ? [...AUDIO_TYPES, ...VIDEO_TYPES] : VIDEO_TYPES;
  const found = types.find(([type]) => MediaRecorder.isTypeSupported(type));
  return found ? { mimeType: found[0], extension: found[1] } : null;
}

export function recordingSeconds(story: Story) {
  return Math.ceil(story.duration + HOLD_SECONDS);
}

/**
 * Plays the story once onto a hidden canvas while MediaRecorder captures it.
 * Recording runs in real time, so it takes as long as the story does.
 */
export async function recordStory(
  story: Story,
  options: {
    onProgress?: (fraction: number) => void;
    signal?: AbortSignal;
    /** A soundtrack to record alongside, from the story's first frame. */
    audio?: AudioBuffer | null;
  } = {},
): Promise<{ blob: Blob; extension: string }> {
  const type = pickVideoType(Boolean(options.audio));
  if (!type) throw new Error("unsupported");

  const canvas = document.createElement("canvas");
  canvas.width = STORY_WIDTH;
  canvas.height = STORY_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("unsupported");
  renderStory(ctx, story, 0);

  const cancelled = () => new DOMException("Recording cancelled", "AbortError");
  // Cancel may be pressed while the soundtrack is still being prepared.
  if (options.signal?.aborted) throw cancelled();

  let video: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let stream: MediaStream | null = null;
  let frame = 0;
  let aborted = false;
  let recorder: MediaRecorder | null = null;
  const abort = () => {
    aborted = true;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  };
  options.signal?.addEventListener("abort", abort, { once: true });
  const chunks: Blob[] = [];
  try {
    video = canvas.captureStream(FPS);
    // The soundtrack plays into a stream destination, not the speakers.
    audioCtx = options.audio ? new AudioContext() : null;
    let music: AudioBufferSourceNode | null = null;
    const tracks = [...video.getVideoTracks()];
    if (audioCtx && options.audio) {
      const destination = audioCtx.createMediaStreamDestination();
      music = audioCtx.createBufferSource();
      music.buffer = options.audio;
      music.connect(destination);
      tracks.push(...destination.stream.getAudioTracks());
      // resume() can stay pending under autoplay rules, so Cancel must not wait on it.
      const cancelledWait = new Promise<void>((resolve) => {
        if (options.signal?.aborted) resolve();
        options.signal?.addEventListener("abort", () => resolve(), { once: true });
      });
      await Promise.race([audioCtx.resume().catch(() => {}), cancelledWait]);
    }
    if (aborted) throw cancelled();
    stream = new MediaStream(tracks);
    const active = new MediaRecorder(stream, {
      mimeType: type.mimeType,
      videoBitsPerSecond: BITRATE,
    });
    recorder = active;
    active.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    const stopped = new Promise<void>((resolve, reject) => {
      active.onstop = () => resolve();
      active.onerror = (event) => reject((event as ErrorEvent).error ?? new Error("recorder"));
    });
    // Handled below; this only keeps an early recorder error from going unhandled.
    stopped.catch(() => {});

    const total = story.duration + HOLD_SECONDS;
    active.start(1000);
    music?.start();
    const startedAt = performance.now();
    // The frame loop settles on its own errors and on a recorder error, so the
    // finally block below always runs.
    const frames = new Promise<void>((resolve, reject) => {
      const tick = () => {
        try {
          if (aborted) return resolve();
          const elapsed = (performance.now() - startedAt) / 1000;
          renderStory(ctx, story, elapsed);
          options.onProgress?.(Math.min(1, elapsed / total));
          if (elapsed >= total) {
            active.stop();
            return resolve();
          }
          frame = requestAnimationFrame(tick);
        } catch (error) {
          reject(error);
        }
      };
      frame = requestAnimationFrame(tick);
    });
    await Promise.race([frames, stopped]);
    await stopped;
    if (aborted) throw cancelled();
  } finally {
    // Released on success, failure and cancellation alike.
    cancelAnimationFrame(frame);
    if (recorder && recorder.state !== "inactive") recorder.stop();
    for (const track of stream?.getTracks() ?? []) track.stop();
    for (const track of video?.getTracks() ?? []) track.stop();
    void audioCtx?.close().catch(() => {});
    options.signal?.removeEventListener("abort", abort);
  }

  return {
    blob: new Blob(chunks, { type: type.mimeType.split(";")[0] }),
    extension: type.extension,
  };
}

function canvasPng(paint: (ctx: CanvasRenderingContext2D) => void): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = STORY_WIDTH;
  canvas.height = STORY_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("unsupported");
  paint(ctx);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("toBlob"))), "image/png"),
  );
}

/** The settled summary slide as a PNG, the story's shareable still. */
export function renderSummaryImage(story: Story): Promise<Blob> {
  return canvasPng((ctx) => renderSummary(ctx, story));
}

/**
 * One slide as a PNG, drawn at `time` (its settled frame) without the
 * viewer's progress bars, so it stands on its own when shared.
 */
export function renderSlideImage(story: Story, time: number): Promise<Blob> {
  return canvasPng((ctx) => renderStory(ctx, story, time, { chrome: false }));
}

/**
 * Opens the system share sheet with `blob` where the browser can share files
 * (phones, Safari, Edge). Resolves false when it can't, so the caller saves
 * instead; rejects with AbortError when the viewer dismisses the sheet.
 */
export async function shareBlob(blob: Blob, filename: string, title: string): Promise<boolean> {
  if (isDesktopApp || typeof navigator.canShare !== "function") return false;
  const file = new File([blob], filename, { type: blob.type });
  if (!navigator.canShare({ files: [file] })) return false;
  await navigator.share({ files: [file], title });
  return true;
}

interface NativeSdkBridge {
  dialogs: {
    saveFile(options: { title?: string; defaultName?: string }): Promise<string | null>;
  };
}

/**
 * Hands `blob` to the viewer as `filename`. Resolves to the saved name, or
 * null when the desktop save dialog was dismissed.
 */
export async function saveBlob(blob: Blob, filename: string): Promise<string | null> {
  const bridge = isDesktopApp ? (window as Window & { zero?: NativeSdkBridge }).zero : undefined;
  if (!bridge) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return filename;
  }

  // WKWebView renders downloads inline, so the desktop server writes the file.
  const target = await bridge.dialogs.saveFile({ defaultName: filename });
  if (!target) return null;
  const res = await fetch(`/api/wrapped/save?path=${encodeURIComponent(target)}`, {
    method: "POST",
    headers: { "Content-Type": blob.type || "application/octet-stream", "x-desktop-export": "1" },
    body: blob,
  });
  const data: { path?: string; error?: string } = await res.json().catch(() => ({}));
  if (!res.ok || !data.path) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data.path.split("/").pop() ?? filename;
}
