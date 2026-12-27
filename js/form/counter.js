// Счёт повторов на лету и защита от "ложных повторов": ходьба к снаряду, поднятый телефон.
// Счётчик гоняет тот же разбор, что и финальный отчёт (metrics.analyze), по скользящему окну.

import * as m from "./metrics.js";

export const SAMPLE_SEC = 1 / 12; // чаще разбору не нужно: пороги и окна рассчитаны на 10-12 кадров
const WINDOW_SEC = 45;
const CALM_SEC = 1.0;
const CALM_SHIFT = 0.5; // в длинах корпуса
const CALM_SCALE = 1.3;
const LOST_SEC = 2.0;
const TRAVEL_SHIFT = 0.8;
const BOW_DEG = 35; // присед и выпад: крайний "повтор" с таким наклоном - это взял или положил вес
const HIP_DROP = 0.9; // в приседе и выпаде таз опускается к стопам, при ходьбе нет

const NEEDED = {
  knee: [m.SHOULDER, m.HIP, m.KNEE, m.ANKLE],
  hip: [m.SHOULDER, m.HIP, m.KNEE],
  elbow: [m.SHOULDER, m.ELBOW, m.WRIST, m.HIP],
  shoulder: [m.SHOULDER, m.ELBOW, m.HIP],
  auto: [m.SHOULDER, m.HIP],
};

/** Прореживание по времени, как в hlrn_gym/form/video.py: (time) => брать ли этот кадр. */
export function sampler() {
  let next = -Infinity;
  return (time) => {
    if (time < next - 1e-6) return false;
    next = Math.max(next + SAMPLE_SEC, time + SAMPLE_SEC / 2);
    return true;
  };
}

/** Видно ли с одной стороны всё, что нужно упражнению. */
export function fullyVisible(frame, profile) {
  return [0, 1].some((side) => NEEDED[profile.joint].every((pair) => m.at(frame, pair[side], 3) >= 0.5));
}

function torso(frame) {
  const mid = (pair, k) => (m.at(frame, pair[0], k) + m.at(frame, pair[1], k)) / 2;
  const sx = mid(m.SHOULDER, 0), sy = mid(m.SHOULDER, 1), hx = mid(m.HIP, 0), hy = mid(m.HIP, 1);
  return { x: (sx + hx) / 2, size: Math.hypot(sx - hx, sy - hy) };
}

/** Секунду подряд человек целиком в кадре и никуда не идёт (вверх-вниз двигаться можно). */
export function isCalm(times, frames, end, profile) {
  const xs = [], sizes = [];
  let i = end;
  for (; i >= 0 && times[end] - times[i] <= CALM_SEC; i--) {
    if (!fullyVisible(frames[i], profile)) return false;
    const { x, size } = torso(frames[i]);
    xs.push(x);
    sizes.push(size);
  }
  if (i < 0 && times[end] - times[0] < CALM_SEC * 0.9) return false;
  if (xs.length < 4) return false;
  const size = m.median(sizes);
  return Math.max(...xs) - Math.min(...xs) < CALM_SHIFT * size
    && Math.max(...sizes) / Math.min(...sizes) < CALM_SCALE;
}

function hipHeight(frame, side) {
  const ankle = Math.max(...m.ANKLE.map((i) => (m.at(frame, i, 3) >= 0.5 ? m.at(frame, i, 1) : -Infinity)));
  return ankle - m.at(frame, m.HIP[side], 1);
}

/** Наклон корпуса именно в крайней точке (по всему повтору сюда попал бы подъём веса с пола). */
function bow(frames, rep, analysis) {
  const around = frames.slice(Math.max(0, rep.extreme - 1), rep.extreme + 2);
  const values = m.torsoLean(around, m.SIDES.indexOf(analysis.side)).filter(Number.isFinite);
  return values.length ? m.median(values) : null;
}

/** false - это не повтор: человек шёл или повернулся, а не работал. */
export function isRealRep(frames, rep, analysis, profile) {
  // большую часть повтора человек виден целиком, а не только ноги вплотную к камере
  const part = frames.slice(rep.start, rep.end + 1);
  if (part.filter((f) => fullyVisible(f, profile)).length < 0.7 * part.length) return false;
  if (profile.joint === "knee") {
    const side = m.SIDES.indexOf(analysis.side);
    const heights = (from, to) => frames.slice(Math.max(0, from), to + 1)
      .map((f) => hipHeight(f, side)).filter((h) => Number.isFinite(h) && h > 0);
    const standing = heights(rep.start - 6, rep.end + 6), bottom = heights(rep.extreme - 2, rep.extreme + 2);
    if (standing.length && bottom.length && m.median(bottom) > HIP_DROP * m.percentile(standing, 90)) {
      return false;
    }
  }
  if (profile.joint === "knee" && analysis.reps.length >= 3
      && (rep === analysis.reps[0] || rep === analysis.reps.at(-1))) {
    const others = analysis.reps.filter((r) => r !== rep).map((r) => bow(frames, r, analysis))
      .filter((v) => v !== null);
    if (others.length && bow(frames, rep, analysis) > m.median(others) + BOW_DEG) return false;
  }
  if (profile.bothSides) return true; // выпады с шагами
  const a = torso(frames[rep.start]), b = torso(frames[rep.end]);
  if (!Number.isFinite(a.x - b.x)) return true;
  const size = (a.size + b.size) / 2;
  return Math.abs(a.x - b.x) < TRAVEL_SHIFT * size && Math.max(a.size, b.size) < 1.45 * Math.min(a.size, b.size);
}

export function realReps(frames, analysis, profile) {
  return { ...analysis, reps: analysis.reps.filter((r) => isRealRep(frames, r, analysis, profile)) };
}

export class Counter {
  status = "searching";
  reps = 0;
  phase = null;
  angle = null;
  view = "unknown";
  readyAt = null; // когда человек впервые встал в кадр как следует
  firstStart = null; // начало первого засчитанного повтора
  lastEnd = null; // конец последнего засчитанного
  times = [];
  frames = [];
  analysis = null;
  #take = sampler();
  #counted = []; // {extreme: время крайней точки, size: амплитуда}
  #lastSeen = -Infinity;
  #lastExtreme = -Infinity;
  #start = null;
  #slid = false;
  #recent = { times: [], frames: [] };

  constructor(profile) {
    this.profile = profile;
  }

  /** Начать окно заново (другая камера, поворот, человек пропал). Счёт остаётся. */
  reset() {
    this.times = [];
    this.frames = [];
    this.analysis = null;
    this.#slid = false;
    this.#start = null;
    this.#recent = { times: [], frames: [] };
    this.status = "searching";
    this.phase = this.angle = null;
    for (const c of this.#counted) c.fixed = true;
    if (!this.reps) this.readyAt = null; // до первого повтора дорога к снаряду ещё не кончилась
  }

  /** @returns {null | {rep, analysis, time}} - только что засчитанный повтор */
  push(time, frame) {
    if (!this.#take(time)) return null;
    const visible = fullyVisible(frame, this.profile);
    if (visible) {
      if (time - this.#lastSeen > LOST_SEC && this.status !== "searching") this.reset();
      this.#lastSeen = time;
    } else if (this.status !== "searching" && time - this.#lastSeen > LOST_SEC) this.reset();

    if (this.status === "searching") {
      const recent = this.#recent;
      recent.times.push(time);
      recent.frames.push(frame);
      while (time - recent.times[0] > CALM_SEC + 1e-6) {
        recent.times.shift();
        recent.frames.shift();
      }
      if (!isCalm(recent.times, recent.frames, recent.times.length - 1, this.profile)) return null;
      this.status = "ready";
      this.readyAt ??= recent.times[0];
      this.times = recent.times;
      this.frames = recent.frames;
      this.#recent = { times: [], frames: [] };
    } else {
      this.times.push(time);
      this.frames.push(frame);
    }
    while (time - this.times[0] > WINDOW_SEC) {
      // пока окно целое, стартовое положение видно по его началу; дальше запоминаем найденное
      if (this.reps >= 2) this.#start ??= this.analysis?.start;
      this.times.shift();
      this.frames.shift();
      this.#slid = true;
    }
    return this.#update(time);
  }

  /** Добавить повтор и заодно убрать прежние, которые на его фоне повторами уже не выглядят
   *  (поднял вес с пола, встал в упор). Так же поступит финальный разбор. */
  #add(added, analysis) {
    const inWindow = (c) => !this.#slid || c.extreme >= this.times[0] + 2;
    const found = analysis.reps.map((r) => this.times[r.extreme]);
    const all = [...this.#counted, added];
    const sizes = all.map((c) => c.size);
    const limit = 0.55 * (all.length > 2 ? m.median(sizes) : Math.max(...sizes));
    // самый первый "повтор" с наклоном куда больше следующих - это подняли вес с пола
    const bowed = (c) => this.profile.joint === "knee" && c === all[0] && c.lean > added.lean + BOW_DEG;
    this.#counted = all.filter((c) => c === added || c.fixed || !inWindow(c)
      || (c.size >= limit && !bowed(c) && found.some((t) => Math.abs(t - c.extreme) < 0.8)));
    this.reps = this.#counted.length;
  }

  #update(now) {
    const profile = this.#start ? { ...this.profile, start: this.#start } : this.profile;
    const analysis = m.analyze(this.times, this.frames, profile);
    this.analysis = analysis;
    this.view = analysis.view;
    const angle = analysis.angle;
    const last = angle.length - 1;
    const current = angle[last];
    this.angle = Number.isFinite(current) ? Math.round(current) : null;

    let before = last;
    while (before > 0 && now - this.times[before] < 0.3) before--;
    const change = current - angle[before];
    if (!Number.isFinite(change) || Math.abs(change) < 4) this.phase = "hold";
    else {
      const first = (change < 0) === (analysis.start === "high");
      const other = analysis.firstPhase === "eccentric" ? "concentric" : "eccentric";
      this.phase = first ? analysis.firstPhase : other;
    }
    if (this.status === "ready" && now > this.times[0] + CALM_SEC + 0.3 && m.range(angle) >= 0.6 * this.profile.minRange) this.status = "tracking";

    let counted = null;
    const lockout = analysis.firstPhase === "concentric";
    const sign = analysis.start === "high" ? 1 : -1;
    for (const rep of analysis.reps) {
      const start = this.times[rep.start], extreme = this.times[rep.extreme];
      // новый повтор: крайняя точка позже прошлой. Наверху (лифт) она может "ползти", пока держишь вес,
      // поэтому там ещё и начало должно быть после прошлой
      if (extreme < this.#lastExtreme + 0.8 || (lockout && start < this.#lastExtreme - 0.05)) continue;
      if (!isRealRep(this.frames, rep, analysis, this.profile)) continue;
      let done = rep !== analysis.reps.at(-1);
      if (!done && lockout) done = rep.end > rep.extreme || now - extreme >= 0.35; // наверху
      else if (!done) {
        // вернулся почти до конца или остановился
        const back = (i) => sign * (angle[i] - angle[rep.extreme]);
        const down = sign * (angle[rep.start] - angle[rep.extreme]);
        let earlier = last;
        while (earlier > rep.extreme && now - this.times[earlier] < 0.35) earlier--;
        done = back(last) >= 0.85 * down
          || (now - this.times[earlier] >= 0.35 && back(last) - back(earlier) < 3);
      }
      if (!done) continue;
      this.#add({ extreme, size: Math.abs(angle[rep.start] - angle[rep.extreme]), lean: bow(this.frames, rep, analysis) },
        analysis);
      this.status = "tracking";
      this.#lastExtreme = extreme;
      this.firstStart ??= start;
      this.lastEnd = this.times[rep.end];
      counted = { rep, analysis, time: now };
    }
    return counted;
  }
}

/** Отрезок [from, to] записи без дороги к телефону и обратно. */
export function trim(times, frames, counter) {
  if (!times.length) return [0, 0];
  let from = 0, to = times.length - 1;
  if (counter.readyAt !== null) {
    const begin = Math.min(counter.readyAt, (counter.firstStart ?? Infinity) - 0.5);
    from = Math.max(0, times.findIndex((t) => t >= begin));
    let end = to;
    while (end > from && !isCalm(times, frames, end, counter.profile)) end--;
    if (end > from) {
      const keep = Math.max(times[end], (counter.lastEnd ?? -Infinity) + 1);
      while (to > from && times[to] > keep) to--;
    }
  }
  return [from, to + 1];
}
