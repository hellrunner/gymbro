// Прогресс: тренировки, объём по неделям, рекорды и графики.

import * as catalog from "../catalog.js";
import {
  bestE1rm, bestReps, bestWeighted, historyOf, setsOf, tonnage, weeklyVolume,
} from "../records.js";
import {
  button, confirmSheet, date, h, number, plural, s, segmented, setLabel, thumb, tons,
} from "../ui.js";

const W = 340;
const H = 180;
const PAD = { left: 40, right: 16, top: 16, bottom: 26 };
const round = (v) => Math.round(v * 10) / 10;

// --- графики: одна серия, значения по нажатию, ниже всегда есть список ---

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

function volumeChart(weeks) {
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

// --- вкладки ---

function workoutList(app, workouts) {
  return h("ul", { class: "sessions" }, workouts.slice().reverse().map((w) =>
    h("li", null, h("button", { type: "button", onclick: () => app.router.go("session", { id: w.id }) },
      h("span", { class: "when" }, h("b", null, date(w.s, { day: "numeric" })), date(w.s, { month: "short" })),
      h("span", null, w.t, h("small", null,
        [plural(setsOf(w).length, "подход", "подхода", "подходов"), tonnage(w) && tons(tonnage(w))].filter(Boolean).join(", ")))))));
}

function volume(workouts) {
  const weeks = weeklyVolume(workouts, new Date());
  return [
    h("h2", null, "Объём за 8 недель"),
    volumeChart(weeks),
    h("table", null,
      h("thead", null, h("tr", null, ["Неделя с", "Тренировки", "Подходы", "Тоннаж"].map((t) => h("th", { scope: "col" }, t)))),
      h("tbody", null, weeks.slice().reverse().map((w) => h("tr", null,
        h("td", null, w.start.toLocaleDateString("ru-RU", { day: "numeric", month: "short" })),
        h("td", null, String(w.count)), h("td", null, String(w.sets)), h("td", null, tons(w.tonnage)))))),
  ];
}

function recordList(app, workouts) {
  const ids = [...new Set(workouts.slice().reverse().flatMap((w) => w.x.map((g) => g[0])))];
  return h("ul", { class: "choices" }, ids.map((id) => {
    const ex = catalog.exercise(id);
    const sets = historyOf(workouts, id).flatMap((e) => e.sets);
    const best = bestWeighted(sets) ?? bestReps(sets, false) ?? bestReps(sets, true);
    const oneRm = !catalog.isAssisted(ex) && bestE1rm(sets);
    return h("li", null, h("button", { type: "button", onclick: () => app.router.go("exercise", { id }) },
      thumb(ex),
      h("span", null, ex.name, oneRm ? h("small", null, `1ПМ около ${number(round(oneRm))} кг`) : null),
      h("b", { class: "record" }, setLabel(best))));
  }));
}

export function progress(app, params) {
  const workouts = app.store.workouts();
  const tab = params.tab ?? "list";
  const views = { list: workoutList, volume: (_, w) => volume(w), records: recordList };
  const el = h("div", { class: "screen" },
    h("header", { class: "top" }, h("h1", null, "Прогресс")),
    workouts.length
      ? [segmented("Что показать", [["list", "Тренировки"], ["volume", "Объём"], ["records", "Рекорды"]], tab,
        (value) => app.router.replace("progress", { tab: value })),
      views[tab](app, workouts)]
      : [h("p", { class: "empty" }, "Здесь появятся тренировки, рекорды и графики после первой законченной тренировки."),
        button("К тренировке", () => app.router.reset("home"), "primary")]);
  return { el, nav: "progress" };
}

export function session(app, { id }) {
  const workout = app.store.workouts().find((w) => w.id === id);
  if (!workout) return { el: h("div", { class: "screen" }, h("p", { class: "empty" }, "Этой тренировки уже нет.")), nav: "progress" };
  const remove = async () => {
    if (!(await confirmSheet("Удалить тренировку?", "Подходы пропадут из истории и рекордов. Вернуть не получится.", "Удалить"))) return;
    app.store.deleteWorkout(id);
    app.router.back();
  };
  const el = h("div", { class: "screen" },
    h("header", { class: "top" }, h("h1", null, date(workout.s))),
    h("p", { class: "sub" }, `${workout.t}, ${Math.max(1, Math.round((workout.e - workout.s) / 60))} мин${tonnage(workout) ? `, ${tons(tonnage(workout))}` : ""}`),
    workout.x.map(([exId, sets]) => {
      const ex = catalog.exercise(exId);
      return h("section", { class: "done-exercise" },
        h("button", { type: "button", class: "item", onclick: () => app.router.go("exercise", { id: exId }) }, thumb(ex), h("span", null, ex.name)),
        h("ul", { class: "chips" }, sets.map((set) => h("li", { class: "chip" }, setLabel(set)))));
    }),
    button("Удалить тренировку", remove, "danger"));
  return { el, nav: "progress" };
}
