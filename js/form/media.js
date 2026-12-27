// Кадры для отчёта и чтение выбранного пользователем видео.
import { formError } from "./pose.js";
import { drawSkeleton } from "./draw.js";
import * as keyframes from "./keyframes.js";

const BENT_IS_UP = new Set(["row", "vertical_pull", "curl"]);

export function canvasFrom(source, width, height, longSide, canvas = document.createElement("canvas")) {
  const scale = Math.min(1, longSide / Math.max(width, height));
  canvas.width = Math.max(2, Math.round(width * scale));
  canvas.height = Math.max(2, Math.round(height * scale));
  canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export const toBlob = (canvas, quality = 0.8) =>
  new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));

export function label(mark, analysis, kind) {
  if (!mark.rep) return "Кадр из подхода";
  if (kind === "generic" || mark.phase === "middle") return `Повтор ${mark.rep}`;
  // в тягах и сгибаниях согнутые руки - это верх, в остальных согнутое - низ
  const bent = (mark.phase === "extreme") === (analysis.start === "high");
  return `Повтор ${mark.rep}, ${bent === BENT_IS_UP.has(kind) ? "верх" : "низ"}`;
}

/** Кадр со скелетом -> blob: URL. points - в пикселях исходного кадра шириной sourceWidth. */
export async function annotate(canvas, points, sourceWidth, mirrored) {
  const out = document.createElement("canvas");
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext("2d");
  if (mirrored) ctx.setTransform(-1, 0, 0, 1, out.width, 0);
  ctx.drawImage(canvas, 0, 0);
  const k = out.width / sourceWidth;
  drawSkeleton(ctx, points, (x, y) => [x * k, y * k], null, Math.max(2, out.width / 200));
  return URL.createObjectURL(await toBlob(out));
}

export function selectFrames(times, frames, analysis) {
  const present = frames.map((f) => Number.isFinite(f[0]));
  return keyframes.select(times, present, analysis);
}

const BROKEN = "Не получилось прочитать видео. Выбери обычный ролик с телефона (mp4 или mov).";

function once(target, name, ms) {
  return new Promise((resolve, reject) => {
    const done = (ok) => {
      clearTimeout(timer);
      target.removeEventListener(name, success);
      target.removeEventListener("error", failure);
      ok ? resolve() : reject(formError("unsupported", BROKEN));
    };
    const success = () => done(true), failure = () => done(false);
    const timer = setTimeout(failure, ms);
    target.addEventListener(name, success);
    target.addEventListener("error", failure);
  });
}

export async function seek(video, time) {
  if (Math.abs(video.currentTime - time) < 1e-4 && video.readyState >= 2) return;
  const done = once(video, "seeked", 10000);
  video.currentTime = time;
  await done;
}

/** <video> с файлом пользователя. close() обязательно: отзывает blob: URL. */
export async function openVideo(file) {
  const video = document.createElement("video");
  const url = URL.createObjectURL(file);
  const close = () => {
    video.removeAttribute("src");
    video.load();
    video.remove();
    URL.revokeObjectURL(url);
  };
  try {
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    // iOS не декодирует кадры у элемента вне страницы
    video.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none";
    document.body.append(video);
    const loaded = once(video, "loadeddata", 20000);
    video.src = url;
    video.load();
    video.play().then(() => video.pause(), () => {});
    await loaded;
    video.pause();
    if (!video.videoWidth) throw formError("unsupported", BROKEN);
    if (!Number.isFinite(video.duration)) {
      // у записей из браузера длительность не указана, пока не промотаешь в конец
      const changed = once(video, "durationchange", 10000);
      video.currentTime = 1e7;
      await changed;
      await seek(video, 0);
    }
    return { video, close };
  } catch (error) {
    close();
    throw error;
  }
}
