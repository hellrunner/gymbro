// Прогресс: «Сила» (рост, вес тела, недели), «Календарь» (дни и тренировки), «Награды» (серия, достижения, рекорды).

import {
  achievements, averageGrowth, dateOf, dayOf, GAP, nextReward, rewardsAt, streak, trends,
} from "../activity.js";
import * as catalog from "../catalog.js";
import { bars, curve, lineChart, volumeChart } from "../charts.js";
import {
  bestE1rm, bestReps, bestWeighted, historyOf, muscleSets, setsOf, tonnage, weeklyVolume,
} from "../records.js";
import {
  button, date, h, icon, iconButton, number, plural, s, segmented, setLabel, sheet, thumb, tons,
} from "../ui.js";
import { weightSection } from "./weight.js";

const REWARD = { treat: "Сладкое", adult: "18+" };
const PLATES = ["p0", "p5", "p10", "p15", "p20", "p25"];

export const rewardIcon = (kind) => (kind === "treat"
  ? icon("treat")
  : s("svg", { class: "icon", viewBox: "0 0 24 24", "aria-hidden": "true" },
    s("circle", { cx: 12, cy: 12, r: 10.5 }), s("text", { x: 12, y: 15.7 }, "18+")));

export const rewardList = (kinds) =>
  h("ul", { class: "rewards" }, kinds.map((kind) => h("li", null, rewardIcon(kind), REWARD[kind])));

/** Блин: чем выше уровень, тем тяжелее. */
export const badge = (level) =>
  s("svg", { class: "badge", viewBox: "0 0 48 48", "aria-hidden": "true" },
    s("circle", { class: `plate ${PLATES[level]}`, cx: 24, cy: 24, r: 22 }),
    s("circle", { class: "ring", cx: 24, cy: 24, r: 15 }),
    s("circle", { class: "hole", cx: 24, cy: 24, r: 5 }));

const every = (app) => {
  const { treat, adult } = app.store.profile();
  return { treat, adult };
};

export function rewardSheet(app) {
  const box = h("div", { class: "reward-options" });
  const row = (key, title, steps) => [
    h("h3", null, title),
    segmented(title, [[0, "Нет"], ...steps.map((n) => [n, String(n)])], app.store.profile()[key], (value) => {
      app.store.setProfile({ [key]: value });
      draw();
    }),
  ];
  const draw = () => box.replaceChildren(
    ...row("treat", "Сладкое", [2, 3, 4, 6]), ...row("adult", "18+", [3, 6, 9, 12]));
  draw();
  sheet("За что награда", () => [
    h("p", { class: "note" }, "Раз в сколько тренировок серии. На втором телефоне поставь так же, тогда награды совпадут."),
    box,
  ], { onClose: () => app.router.refresh() });
}

/** Ряд тренировок до награды: какие сделаны и где что ждёт. */
function track(count, rules) {
  const size = Math.max(rules.treat, rules.adult);
  if (!size) return null;
  const start = count ? Math.floor((count - 1) / size) * size : 0;
  return h("ol", { class: "track", "aria-label": "Путь до награды" }, Array.from({ length: size }, (_, i) => {
    const n = start + i + 1;
    const kinds = rewardsAt(n, rules);
    const label = [`Тренировка ${n}`, n <= count ? "сделана" : "впереди", ...kinds.map((k) => REWARD[k])].join(", ");
    return h("li", { class: n <= count ? "done" : "", "aria-label": label },
      h("span", { class: "marks" }, kinds.map(rewardIcon)), h("i"));
  }));
}

function hero(app, workouts) {
  const rules = every(app);
  const state = streak(workouts, new Date());
  const { count, best, until } = state;
  const next = nextReward(count, rules);
  const today = rewardsAt(state.days.get(dayOf(new Date())) ?? 0, rules);
  const day = until && dateOf(until).toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" });
  return h("section", { class: "streak" },
    h("h2", null, "Серия"),
    h("p", { class: "streak-count" }, h("b", null, String(count)),
      h("span", null, `${plural(count, "тренировка", "тренировки", "тренировок").split(" ")[1]} подряд`)),
    h("p", { class: "note" }, count
      ? `Следующая не позже: ${day}. Лучшая серия: ${best}.`
      : `Серия начнётся с ближайшей тренировки. Отдыхать можно до ${GAP - 1} дней подряд.`),
    track(count, rules),
    today.length ? h("div", { class: "reward-today" }, h("h2", null, "Сегодня заслужили"), rewardList(today)) : null,
    next && h("p", null, `До награды «${next.kinds.map((k) => REWARD[k]).join(" и ")}»: ${plural(next.left, "тренировка", "тренировки", "тренировок")}`),
    button("Настроить награды", () => rewardSheet(app), "small"));
}

function monthTotals(workouts) {
  if (!workouts.length) return "В этом месяце тренировок нет.";
  const lifted = workouts.reduce((n, w) => n + tonnage(w), 0);
  const sets = workouts.reduce((n, w) => n + setsOf(w).length, 0);
  return ["За месяц: " + plural(workouts.length, "тренировка", "тренировки", "тренировок"),
    plural(sets, "подход", "подхода", "подходов"), lifted && tons(lifted)].filter(Boolean).join(", ");
}

function calendar(app, workouts, params) {
  const rules = every(app);
  const state = streak(workouts, new Date());
  const box = h("section", { class: "calendar" });
  const now = new Date();
  const draw = (shift) => {
    params.month = shift; // чтобы после просмотра тренировки вернуться в тот же месяц
    const first = new Date(now.getFullYear(), now.getMonth() + shift, 1);
    const length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const title = first.toLocaleDateString("ru-RU", { month: "long", year: "numeric" }).replace(" г.", "");
    const blanks = Array.from({ length: (first.getDay() + 6) % 7 }, () => h("li", { "aria-hidden": "true" }));
    const days = Array.from({ length }, (_, i) => {
      const day = dayOf(first) + i;
      const n = state.days.get(day);
      const kinds = rewardsAt(n ?? 0, rules);
      const cell = [h("span", null, String(i + 1)), h("span", { class: "marks" }, kinds.map(rewardIcon))];
      const today = day === dayOf(now) ? "today" : "";
      if (!n) return h("li", { class: today }, cell);
      const done = workouts.findLast((w) => dayOf(new Date(w.s * 1000)) === day);
      return h("li", { class: `done ${today}` }, h("button", {
        type: "button", onclick: () => app.router.go("session", { id: done.id }),
        "aria-label": [i + 1, "тренировка", ...kinds.map((k) => REWARD[k])].join(", "),
      }, cell));
    });
    const forward = iconButton("next", "Следующий месяц", () => draw(shift + 1));
    forward.disabled = shift >= 0;
    const shown = workouts.filter((w) => {
      const at = new Date(w.s * 1000);
      return at.getFullYear() === first.getFullYear() && at.getMonth() === first.getMonth();
    });
    box.replaceChildren(
      h("header", null, iconButton("back", "Предыдущий месяц", () => draw(shift - 1)), h("h2", { "aria-live": "polite" }, title), forward),
      h("ol", { class: "month" },
        ["пн", "вт", "ср", "чт", "пт", "сб", "вс"].map((d) => h("li", { class: "weekday", "aria-hidden": "true" }, d)),
        blanks, days),
      h("p", { class: "note" }, monthTotals(shown)),
      workoutList(app, shown));
  };
  draw(params.month ?? 0);
  return box;
}

// --- сила: главное на вкладке ---

const PERIODS = [[30, "Месяц"], [90, "3 месяца"], [0, "Всё время"]];
const signed = (v) => `${v > 0 ? "+" : ""}${v}%`;

function strength(app, workouts) {
  const box = h("section", { class: "strength" });
  let period = 90;
  let chosen = null;
  const draw = () => {
    const since = period ? Date.now() / 1000 - period * 86_400 : 0;
    const list = trends(workouts.filter((w) => w.s >= since)).slice(0, 8);
    const now = list.find((t) => t.id === chosen) ?? list[0];
    const total = averageGrowth(list);
    const periods = segmented("Период", PERIODS, period, (value) => { period = value; draw(); });
    if (!now) {
      box.replaceChildren(h("h2", null, "Сила"), workouts.length ? periods : "",
        h("p", { class: "note" }, "Здесь будет рост рабочих весов. Для графика нужно сделать одно упражнение хотя бы два раза."));
      return;
    }
    const ex = catalog.exercise(now.id);
    const kg = now.unit === "кг";
    box.replaceChildren(
      h("h2", null, "Сила"),
      h("p", { class: "strength-total" }, h("b", null, signed(total.change)),
        h("span", null, `средний рост в ${total.count === 1 ? "1 упражнении" : `${total.count} упражнениях`}`)),
      periods,
      h("h3", null, ex.name),
      lineChart(now.points, now.unit, `${ex.name}: рост по тренировкам`),
      kg ? h("p", { class: "note" }, "Это расчётный максимум на один раз (1ПМ) по твоим подходам.") : "",
      h("ul", { class: "lifts" }, list.map((t) => h("li", null, h("button", {
        type: "button", "aria-pressed": String(t === now),
        onclick: () => { chosen = t.id; draw(); },
      },
      h("span", null, catalog.exercise(t.id).name,
        h("small", null, `${number(t.points[0].value)} → ${number(t.points.at(-1).value)} ${t.unit}`)),
      curve(t.points.map((p) => p.value)),
      h("b", null, signed(t.change)))))),
      button("Подробнее об упражнении", () => app.router.go("exercise", { id: now.id }), "small"));
  };
  draw();
  return box;
}

function volume(workouts) {
  const weeks = weeklyVolume(workouts, new Date());
  const lifted = weeks.some((w) => w.tonnage);
  const now = weeks.at(-1);
  const what = "Поднятый вес - это вес, умноженный на повторы, по всем подходам. Например, 60 кг на 10 раз - это 600 кг.";
  const open = () => sheet("Последние 8 недель", () => [volumeChart(weeks), lifted ? h("p", { class: "note" }, what) : null]);
  const tile = (title, value, pick) =>
    h("li", null, h("button", { type: "button", onclick: open },
      h("span", { class: "tile-title" }, title), h("b", null, value), bars(weeks.map(pick)), h("small", null, "за эту неделю")));
  return [
    h("h2", null, "Последние 8 недель"),
    h("ul", { class: "tiles" },
      tile("Тренировки", String(now.count), (w) => w.count),
      lifted
        ? tile("Поднятый вес", tons(now.tonnage), (w) => w.tonnage)
        : tile("Подходы", String(now.sets), (w) => w.sets)),
  ];
}

const ENOUGH = 10; // подходов в неделю: ориентир для роста мышц

function muscles(workouts) {
  const list = muscleSets(workouts, Date.now(), Object.keys(catalog.GROUPS));
  const top = Math.max(ENOUGH, ...list.map(([, n]) => n));
  return [
    h("h2", null, "Мышцы за 7 дней"),
    h("ul", { class: "balance" }, list.map(([group, n]) =>
      h("li", { class: `g-${group}` },
        h("span", null, catalog.GROUPS[group]),
        h("progress", { max: top, value: n, "aria-label": `${catalog.GROUPS[group]}: ${plural(n, "подход", "подхода", "подходов")}` }),
        h("b", null, String(n))))),
    h("p", { class: "note" }, `Число - это подходы. Для роста хватает около ${ENOUGH} в неделю. Считаю только главную мышцу упражнения, помогающие не в счёт.`),
  ];
}

function workoutList(app, workouts) {
  return h("ul", { class: "sessions" }, workouts.slice().reverse().map((w) =>
    h("li", null, h("button", { type: "button", onclick: () => app.router.go("session", { id: w.id }) },
      h("span", { class: "when" }, h("b", null, date(w.s, { day: "numeric" })), date(w.s, { month: "short" })),
      h("span", null, w.t, h("small", null,
        [plural(setsOf(w).length, "подход", "подхода", "подходов"), tonnage(w) && tons(tonnage(w))].filter(Boolean).join(", ")))))));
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
      h("span", null, ex.name, oneRm ? h("small", null, `1ПМ около ${number(Math.round(oneRm * 10) / 10)} кг`) : null),
      h("b", { class: "record" }, setLabel(best))));
  }));
}

function badges(workouts) {
  const shown = (v) => number(v < 100 ? Math.floor(v * 10) / 10 : Math.floor(v));
  return [
    h("h2", null, "Достижения"),
    h("ul", { class: "badges" }, achievements(workouts).map((a) => {
      const unit = a.unit && ` ${a.unit}`;
      const text = a.goal ? `${shown(a.value)} из ${a.goal}${unit}` : `${shown(a.value)}${unit}, максимум`;
      return h("li", null, badge(a.level),
        h("div", null,
          h("h3", null, a.title),
          h("progress", { max: a.goal ?? 1, value: a.goal ? a.value : 1, "aria-label": `${a.title}: ${text}` }),
          h("p", { class: "note" }, `${text}. Уровень ${a.level} из 5`)));
    })),
  ];
}

const VIEWS = {
  strength: ["Сила", (app, workouts) => [strength(app, workouts), weightSection(app), volume(workouts), muscles(workouts)]],
  calendar: ["Календарь", calendar],
  rewards: ["Награды", (app, workouts) => [
    hero(app, workouts), badges(workouts),
    workouts.length ? [h("h2", null, "Рекорды"), recordList(app, workouts)] : null]],
};

export function progress(app, params) {
  const tab = VIEWS[params.tab] ? params.tab : "strength";
  const el = h("div", { class: "screen" },
    h("header", { class: "top" }, h("h1", null, "Прогресс")),
    segmented("Что показать", Object.entries(VIEWS).map(([key, [title]]) => [key, title]), tab,
      (value) => app.router.replace("progress", { tab: value })),
    VIEWS[tab][1](app, app.store.workouts(), params));
  return { el, nav: "progress" };
}
