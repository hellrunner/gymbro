// Разбор техники: живая камера и готовое видео. Всё считается на телефоне, ничего не отправляется.

import * as m from "./metrics.js";
import { getProfile } from "./profiles.js";
import { review, FAST_ECCENTRIC_SEC } from "./coach.js";
import { Counter, realReps, sampler, trim } from "./counter.js";
import { buildResult, emptyResult, noPerson, MIN_PRESENCE } from "./report.js";
import { detect, formError, loadPose, Picker } from "./pose.js";
import { drawSkeleton, fitMap } from "./draw.js";
import { annotate, canvasFrom, label, openVideo, seek, selectFrames, toBlob } from "./media.js";

const MAX_LIVE_SEC = 180;
const THUMB_SEC = 0.25;
const THUMB_SIDE = 360;
const FILE_FPS = 10;
const FILE_MAX_SEC = 60;
const CUE_GAP_SEC = 3;
const SLOW_MS = 80;
const CUE_SHOWN_SEC = 2.5;

export function isCameraSupported() {
  return Boolean(globalThis.isSecureContext && navigator.mediaDevices?.getUserMedia && globalThis.WebAssembly);
}

export async function preload() {
  await loadPose();
}

const LOWER = new Set(["Неглубокий присед", "Неглубокий выпад", "Короткое опускание"]);
const STRAIGHTEN = new Set([
  "Не встаёшь до конца", "Не разгибаешься до конца", "Таз не доходит до верха",
  "Руки не выпрямляются", "Неполное растяжение",
]);

/** Подсказка по одному повтору: только то, в чём разбор уверен. */
export function repCue(analysis, rep, frames, profile, exercise) {
  const found = review(
    { ...analysis, reps: [rep] }, frames, profile.view, exercise.form_profile ?? "generic", exercise.id,
  );
  const titles = found.issues.map((i) => i.title);
  if (titles.some((t) => LOWER.has(t))) return { text: "Ниже", tone: "fix" };
  if (titles.some((t) => STRAIGHTEN.has(t))) return { text: "Выпрямись до конца", tone: "fix" };
  if (found.checked.includes("темп опускания") || found.checked.length) {
    if (rep.eccentricSec !== null && rep.eccentricSec < FAST_ECCENTRIC_SEC) {
      return { text: "Опускай медленнее", tone: "fix" };
    }
  }
  if (!found.issues.length && found.good.length) return { text: "Хорошо!", tone: "good" };
  return null;
}

function cameraError(error) {
  if (typeof error.code === "string") return error; // у DOMException code - число
  switch (error.name) {
    case "NotAllowedError":
    case "SecurityError":
      return formError("denied", "Нет доступа к камере. Разреши его в настройках и открой экран ещё раз.");
    case "NotFoundError":
    case "OverconstrainedError":
      return formError("nocamera", "Не нашёл камеру на этом устройстве. Можно разобрать готовое видео.");
    case "NotReadableError":
    case "AbortError":
      return formError("nocamera", "Камера занята другим приложением. Закрой его и попробуй ещё раз.");
    default:
      return formError("unsupported", "Не получилось включить камеру. Можно разобрать готовое видео.");
  }
}

async function openCamera(facing) {
  if (!globalThis.isSecureContext) {
    throw formError("insecure", "Камера работает только по https. Открой приложение из Telegram.");
  }
  if (!isCameraSupported()) {
    throw formError("unsupported", "Здесь камера не поддерживается. Можно разобрать готовое видео.");
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: facing },
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30 },
      },
    });
  } catch (error) {
    throw cameraError(error);
  }
}

let active = null;

class Live {
  constructor({ video, overlay, exercise, facing = "environment", onUpdate, onError }) {
    Object.assign(this, { video, overlay, exercise, facing, onUpdate, onError });
    this.profile = getProfile(exercise.form_profile);
    this.counter = new Counter(this.profile);
    this.picker = new Picker();
    this.times = [];
    this.frames = [];
    this.thumbs = [];
    this.take = sampler();
    this.status = "loading";
    this.stream = null;
    this.pose = null;
    this.closed = false;
    this.started = performance.now();
    this.transform = video.style.transform;
  }

  now() {
    return (performance.now() - this.started) / 1000;
  }

  async attach(stream) {
    this.stream = stream;
    const track = stream.getVideoTracks()[0];
    track.addEventListener("ended", () => {
      if (this.closed || this.stream !== stream) return;
      this.release();
      this.fail(formError("nocamera", "Камера отключилась. Подход можно закончить или начать заново."));
    });
    const video = this.video;
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.srcObject = stream;
    // фронтальную камеру показываем как зеркало
    const actual = track.getSettings().facingMode ?? this.facing;
    this.mirrored = actual !== "environment" && this.facing === "user";
    video.style.transform = this.mirrored ? "scaleX(-1)" : this.transform;
    await video.play().catch(() => {});
  }

  async open() {
    const stream = await openCamera(this.facing);
    if (this.closed) return stopTracks(stream);
    await this.attach(stream);
  }

  run() {
    this.onVisibility = () => {
      if (!document.hidden && !this.closed) {
        this.video.play().catch(() => {});
        this.schedule();
      }
    };
    document.addEventListener("visibilitychange", this.onVisibility);
    this.emit();
    loadPose().then(
      (pose) => {
        if (this.closed) return;
        this.pose = pose;
        this.schedule();
      },
      (error) => {
        if (this.closed) return;
        this.release();
        this.fail(error);
      },
    );
  }

  schedule() {
    if (this.closed || this.pending || !this.pose) return;
    this.pending = true;
    const next = () => {
      this.tick().finally(() => {
        this.pending = false;
        this.schedule();
      });
    };
    if (this.video.requestVideoFrameCallback) this.video.requestVideoFrameCallback(next);
    else requestAnimationFrame(next);
  }

  async tick() {
    if (this.closed || document.hidden || this.busy) return;
    const video = this.video;
    if (!video.isConnected) return this.cancel(); // экран закрыли, а камеру не выключили
    if (video.readyState < 2 || !video.videoWidth || video.currentTime === this.lastFrame) return;
    const started = performance.now();
    // не забиваем слабый телефон: между разборами оставляем время интерфейсу
    if (started - (this.lastStart ?? 0) < Math.max(30, (this.cost ?? 0) * 1.4)) return;
    this.lastStart = started;
    this.lastFrame = video.currentTime;
    this.busy = true;
    try {
      const time = this.now();
      const width = video.videoWidth, height = video.videoHeight;
      if (this.size && this.size !== `${width}x${height}`) this.counter.reset(); // телефон повернули
      this.size = `${width}x${height}`;
      // при первом заходе и после разбора файла - двое, на медленном телефоне - один
      await this.pose.setPeople(this.slow ? 1 : 2);
      const frame = await detect(this.pose, video, performance.now(), width, height, this.picker);
      if (this.closed) return;
      const spent = performance.now() - started;
      this.cost = this.cost === undefined ? spent : 0.8 * this.cost + 0.2 * spent;
      this.detections = (this.detections ?? 0) + 1;
      this.slow ||= this.detections > 8 && this.cost > SLOW_MS;
      this.ticks = [...(this.ticks ?? []).filter((t) => started - t < 2000), started];
      this.record(time, frame, width);
      this.step(time, frame);
      this.draw(frame);
      this.emit();
    } catch (error) {
      console.warn("live:", error);
      this.errors = (this.errors ?? 0) + 1;
      if (this.errors > 5) {
        this.release();
        this.fail(formError("model", "Разбор на этом телефоне сломался. Попробуй разобрать готовое видео."));
      }
    } finally {
      this.busy = false;
    }
  }

  /** Копим точки (не чаще 12 раз в секунду) и маленькие кадры, не дольше 3 минут. */
  record(time, frame, width) {
    if (!this.take(time)) return;
    this.times.push(time);
    this.frames.push(frame);
    while (time - this.times[0] > MAX_LIVE_SEC) {
      this.times.shift();
      this.frames.shift();
      this.overflow = true;
    }
    while (this.thumbs.length && this.thumbs[0].time < this.times[0]) this.thumbs.shift();
    if (frame !== m.EMPTY && !this.encoding && time - (this.thumbs.at(-1)?.time ?? -1) >= THUMB_SEC) {
      const canvas = canvasFrom(this.video, width, this.video.videoHeight, THUMB_SIDE, this.thumbCanvas);
      this.thumbCanvas = canvas;
      this.encoding = toBlob(canvas, 0.7).then((blob) => {
        if (blob) this.thumbs.push({ time, blob, frame, width, mirrored: this.mirrored });
        this.encoding = null;
      });
    }
  }

  step(time, frame) {
    const counted = this.counter.push(time, frame);
    this.status = this.counter.status;
    if (counted && this.counter.reps > 1) {
      // чуть позже: в момент счёта человек ещё не до конца выпрямился
      this.waiting = { at: time + 0.5, extreme: this.counter.times[counted.rep.extreme] };
    }
    if (this.waiting && time >= this.waiting.at) {
      const { extreme } = this.waiting;
      this.waiting = null;
      const { analysis, times, frames } = this.counter;
      const rep = analysis?.reps.find((r) => Math.abs(times[r.extreme] - extreme) < 0.5);
      if (rep && time - (this.cueAt ?? -Infinity) >= CUE_GAP_SEC) {
        const cue = repCue(analysis, rep, frames, this.profile, this.exercise);
        if (cue) {
          this.cue = cue;
          this.cueAt = time;
        }
      }
    }
    if (this.cue && time - this.cueAt > CUE_SHOWN_SEC) this.cue = null;
  }

  draw(frame) {
    const canvas = this.overlay;
    const ratio = Math.min(globalThis.devicePixelRatio || 1, 2);
    const width = Math.round(canvas.clientWidth * ratio), height = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, width, height);
    if (frame === m.EMPTY || !width) return;
    const map = fitMap(this.video, width, height, this.mirrored);
    drawSkeleton(ctx, frame, map, this.status === "tracking" ? this.counter.phase : null, 3 * ratio);
  }

  emit() {
    if (this.closed) return;
    const ticks = this.ticks ?? [];
    try {
      this.onUpdate?.({
        status: this.status,
        reps: this.counter.reps,
        phase: this.status === "tracking" ? this.counter.phase : null,
        angle: this.counter.angle,
        cue: this.cue ?? null,
        view: this.counter.view,
        fps: ticks.length > 1 ? Math.round((1000 * (ticks.length - 1)) / (ticks.at(-1) - ticks[0])) : 0,
      });
    } catch (error) {
      console.error(error); // ошибка интерфейса не должна останавливать счёт
    }
  }

  fail(error) {
    this.onError?.({ code: error.code, message: error.message });
  }

  /** Выключить камеру; записанное остаётся для stop(). */
  release() {
    this.closed = true;
    document.removeEventListener("visibilitychange", this.onVisibility);
    if (this.stream) stopTracks(this.stream);
    this.stream = null;
    this.video.srcObject = null;
    this.video.style.transform = this.transform;
    const canvas = this.overlay;
    canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    if (active === this) active = null;
  }

  cancel() {
    this.release();
    this.cancelled = true;
    this.times = [];
    this.frames = [];
    this.thumbs = [];
  }

  stop() {
    this.release();
    this.result ??= this.finish();
    return this.result;
  }

  async finish() {
    if (this.cancelled) return emptyResult("Разбор отменён.");
    await this.encoding;
    const [from, to] = trim(this.times, this.frames, this.counter);
    const times = this.times.slice(from, to), frames = this.frames.slice(from, to);
    if (times.length < 3) return noPerson(this.profile);
    const analysis = realReps(frames, m.analyze(times, frames, this.profile), this.profile);
    if (analysis.presence < MIN_PRESENCE) return noPerson(this.profile);
    const result = buildResult(analysis, frames, this.profile, this.exercise);
    if (this.overflow) {
      result.reps = Math.max(result.reps ?? 0, this.counter.reps) || null;
      result.summary = `Разобрал только последние 3 минуты.\n${result.summary}`;
    }
    result.frames = await this.keyFrames(times, frames, analysis);
    this.thumbs = [];
    return result;
  }

  async keyFrames(times, frames, analysis) {
    const thumbs = this.thumbs.filter((t) => t.time >= times[0] && t.time <= times.at(-1));
    const used = new Set();
    const result = [];
    for (const mark of selectFrames(times, frames, analysis)) {
      const time = times[mark.index];
      let best = null;
      for (const thumb of thumbs) {
        if (!best || Math.abs(thumb.time - time) < Math.abs(best.time - time)) best = thumb;
      }
      if (!best || used.has(best) || Math.abs(best.time - time) > 0.5) continue;
      used.add(best);
      const image = await createImageBitmap(best.blob);
      const url = await annotate(image, best.frame, best.width, best.mirrored);
      image.close();
      result.push({ url, label: label(mark, analysis, this.exercise.form_profile) });
    }
    return result;
  }

  async flip() {
    if (this.closed || this.flipping) return this.flipping;
    this.flipping = (async () => {
      const previous = this.facing;
      this.facing = previous === "user" ? "environment" : "user";
      // сначала отпускаем старую камеру: часть телефонов не открывает две сразу
      if (this.stream) stopTracks(this.stream);
      this.stream = null;
      try {
        await this.open();
      } catch {
        this.facing = previous;
        try {
          await this.open();
        } catch (error) {
          this.release();
          this.fail(error);
        }
      }
      this.counter.reset();
      this.picker = new Picker();
      this.flipping = null;
    })();
    return this.flipping;
  }
}

const stopTracks = (stream) => stream.getTracks().forEach((track) => track.stop());

/** Камера открывается сразу, модель догружается при status "loading". */
export async function startLive(options) {
  active?.cancel();
  const session = new Live(options);
  active = session;
  try {
    await session.open();
  } catch (error) {
    session.release();
    session.fail(error);
    throw error;
  }
  if (!session.closed) session.run();
  return {
    stop: () => session.stop(),
    cancel: () => session.cancel(),
    flip: () => session.flip(),
  };
}

export async function analyzeFile({ file, exercise, onProgress }) {
  const profile = getProfile(exercise.form_profile);
  const { video, close } = await openVideo(file);
  try {
    const pose = await loadPose();
    await pose.setPeople(2);
    const picker = new Picker();
    const duration = Math.min(video.duration, FILE_MAX_SEC);
    const width = video.videoWidth, height = video.videoHeight;
    const times = [], frames = [];
    const base = performance.now();
    let canvas;
    for (let i = 0; i / FILE_FPS < duration; i++) {
      const time = i / FILE_FPS;
      await seek(video, time);
      canvas = canvasFrom(video, width, height, 960, canvas);
      const scale = width / canvas.width;
      const frame = await detect(pose, canvas, base + time * 1000, canvas.width, canvas.height, picker);
      times.push(time);
      frames.push(frame === m.EMPTY ? frame : frame.map((v, k) => (k % 4 === 3 ? v : v * scale)));
      onProgress?.(Math.min(0.95, (0.95 * time) / duration));
      if (i % 3 === 2) await new Promise((resolve) => setTimeout(resolve)); // дать интерфейсу вздохнуть
    }
    if (times.length < 3) throw formError("unsupported", "Видео слишком короткое. Сними весь подход.");

    const analysis = m.analyze(times, frames, profile);
    if (analysis.presence < MIN_PRESENCE) return noPerson(profile);
    const result = buildResult(analysis, frames, profile, exercise);
    if (video.duration > FILE_MAX_SEC + 0.5) {
      result.summary = `Разобрал только первые ${FILE_MAX_SEC} секунд.\n${result.summary}`;
    }
    for (const mark of selectFrames(times, frames, analysis)) {
      await seek(video, times[mark.index]);
      const image = canvasFrom(video, width, height, 720);
      const url = await annotate(image, frames[mark.index], width, false);
      result.frames.push({ url, label: label(mark, analysis, exercise.form_profile) });
    }
    onProgress?.(1);
    return result;
  } finally {
    close();
  }
}
