// Графики: одна серия, значения по нажатию. Маленькие bars и curve - только форма, числа рядом.

import { bestE1rm, bestReps, bestWeighted } from "./records.js";
import { date, h, number, plural, s, segmented, tons } from "./ui.js";

const W = 340;
const H = 180;
const PAD = { left: 40, right: 16, top: 16, bottom: 26 };
const round = (v) => Math.round(v * 10) / 10;

function frame(label, max, min, unit) {
  const root = s("svg", { class: "chart", viewBox: `0 0 ${W} ${H}`, role: "group", "aria-label": label });
  const y = (v) => PAD.top + (1 - (v - min) / (max - min || 1)) * (H - PAD.top - PAD.bottom);
  for (const value of [min, (min + max) / 2, max]) {
    root.append(
      s("line", { class: "grid", x1: PAD.left, x2: W - PAD.right, y1: y(value), y2: y(value) }),
      s("text", { class: "axis", x: PAD.left - 6, y: y(value) + 4, "text-anchor": "end" }, number(round(value))));
  }
  root.append(s("text", { class: "axis", x: 2, y: 10 }, unit));
  return { root, y };
}

/** Точка или столбец, который можно нажать: значение пишется под графиком. */
function pickable(element, text, readout) {
  const pick = () => { readout.textContent = text; };
  element.setAttribute("tabindex", "0");
  element.setAttribute("role", "button");
  element.setAttribute("aria-label", text);
  element.addEventListener("click", pick);
  element.addEventListener("focus", pick);
}

export function lineChart(points, unit, label) {
  const values = points.map((p) => p.value);
  const spread = (Math.max(...values) - Math.min(...values)) || Math.max(1, values[0] * 0.2);
  const min = Math.max(0, Math.floor(Math.min(...values) - spread * 0.25));
  const max = Math.ceil(Math.max(...values) + spread * 0.25);
  const { root, y } = frame(label, max, min, unit);
  const inner = W - PAD.left - PAD.right - 16;
  const x = (i) => PAD.left + 8 + (points.length === 1 ? inner / 2 : (i * inner) / (points.length - 1));
  const text = (p) => `${date(p.time)}: ${number(p.value)} ${unit}`;
  const readout = h("p", { class: "readout", "aria-live": "polite" }, text(points.at(-1)));
  if (points.length > 1) {
    root.append(s("polyline", { class: "line", points: points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ") }));
  }
  const width = Math.min(40, inner / Math.max(1, points.length - 1));
  points.forEach((p, i) => {
    const hit = s("g", { class: "point" },
      s("rect", { class: "hit", x: x(i) - width / 2, y: 0, width, height: H - PAD.bottom }),
      s("circle", { cx: x(i), cy: y(p.value), r: i === points.length - 1 ? 5 : 4 }));
    pickable(hit, text(p), readout);
    root.append(hit);
  });
  const day = (p) => date(p.time, { day: "numeric", month: "short" });
  root.append(s("text", { class: "axis", x: points.length === 1 ? x(0) : PAD.left, y: H - 8, "text-anchor": points.length === 1 ? "middle" : "start" }, day(points[0])));
  if (points.length > 1) root.append(s("text", { class: "axis", x: W - PAD.right, y: H - 8, "text-anchor": "end" }, day(points.at(-1))));
  return h("figure", { class: "figure" }, root, readout);
}

const METRICS = {
  e1rm: ["1ПМ", "кг", (sets) => bestE1rm(sets)],
  weight: ["Вес", "кг", (sets) => bestWeighted(sets)?.[0]],
  reps: ["Повторы", "раз", (sets) => bestReps(sets, false)?.[1]],
  time: ["Время", "сек", (sets) => bestReps(sets, true)?.[1]],
};

/** График лучшего результата по тренировкам с выбором показателя. */
export function exerciseChart(history) {
  const series = Object.entries(METRICS).map(([key, [title, unit, pick]]) => {
    const points = history
      .map((e) => ({ time: e.workout.e, value: pick(e.sets) }))
      .filter((p) => p.value)
      .map((p) => ({ ...p, value: round(p.value) }));
    return { key, title, unit, points };
  }).filter((m) => m.points.length);
  const box = h("div");
  const draw = (key) => {
    const metric = series.find((m) => m.key === key) ?? series[0];
    box.replaceChildren(
      series.length > 1 ? segmented("Показатель", series.map((m) => [m.key, m.title]), metric.key, draw) : "",
      lineChart(metric.points, metric.unit, `${metric.title} по тренировкам`),
      metric.points.length === 1 ? h("p", { class: "note" }, "График появится после второй тренировки.") : "");
  };
  if (series.length) draw(series[0].key);
  return box;
}

export function volumeChart(weeks) {
  const useTons = weeks.some((w) => w.tonnage);
  const value = (w) => (useTons ? w.tonnage : w.sets);
  const unit = useTons ? "т" : "подх.";
  const scale = useTons ? 1000 : 1;
  const max = Math.max(...weeks.map((w) => value(w) / scale)) * 1.1 || 1;
  const { root, y } = frame("Объём по неделям", useTons ? Math.ceil(max * 2) / 2 : Math.ceil(max), 0, unit);
  const slot = (W - PAD.left - PAD.right) / weeks.length;
  const short = (d) => d.toLocaleDateString("ru-RU", { day: "numeric", month: "numeric" });
  const text = (w) => `Неделя с ${short(w.start)}: ${tons(w.tonnage)}, ${plural(w.count, "тренировка", "тренировки", "тренировок")}`;
  const readout = h("p", { class: "readout", "aria-live": "polite" }, text(weeks.at(-1)));
  weeks.forEach((week, i) => {
    const x = PAD.left + i * slot + 4;
    const top = y(value(week) / scale);
    const base = y(0);
    const height = base - top;
    const radius = Math.min(4, height);
    const bar = s("g", { class: "bar" },
      s("rect", { class: "hit", x: x - 4, y: 0, width: slot, height: base }),
      height > 0 && s("path", { d: `M${x} ${base}V${top + radius}q0 -${radius} ${radius} -${radius}h${slot - 8 - radius * 2}q${radius} 0 ${radius} ${radius}V${base}Z` }));
    pickable(bar, text(week), readout);
    root.append(bar);
    if (i % 2 === 1) root.append(s("text", { class: "axis", x: x + (slot - 8) / 2, y: H - 8, "text-anchor": "middle" }, short(week.start)));
  });
  return h("figure", { class: "figure" }, root, readout);
}

// --- маленькие графики ---

export function bars(values) {
  const top = Math.max(...values) || 1;
  return s("svg", { class: "spark", viewBox: "0 0 120 40", "aria-hidden": "true" }, values.map((v, i) => {
    const height = v ? Math.max(3, (v / top) * 38) : 1;
    return s("rect", { class: i === values.length - 1 ? "now" : "", x: i * 15 + 1, y: 40 - height, width: 12, height, rx: v ? 2 : 0 });
  }));
}

export function curve(values) {
  const low = Math.min(...values);
  const spread = Math.max(...values) - low;
  const x = (i) => 5 + (i * 110) / (values.length - 1);
  const y = (v) => (spread ? 35 - ((v - low) / spread) * 30 : 20);
  return s("svg", { class: "spark", viewBox: "0 0 120 40", "aria-hidden": "true" },
    s("polyline", { points: values.map((v, i) => `${x(i)},${y(v)}`).join(" ") }),
    s("circle", { cx: x(values.length - 1), cy: y(values.at(-1)), r: 4 }));
}
