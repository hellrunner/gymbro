// «Сегодня»: знакомство, следующий день по очереди, незаконченная тренировка.

import * as catalog from "../catalog.js";
import { setsOf, weekStart } from "../records.js";
import * as tg from "../tg.js";
import { button, date, h, iconButton, plural, segmented, sheet, thumb } from "../ui.js";
import * as duo from "../duo.js";
import * as flow from "../workout.js";
import { duoSheet } from "./duo.js";

/** Выбор программы: и при знакомстве, и из настроек. */
export function programList(audience, activeId, onPick, { own = catalog.ownPrograms(), onEdit } = {}) {
  const size = (p) => [
    plural(p.days.length, "день", "дня", "дней"),
    plural(p.days.reduce((n, d) => n + d.items.length, 0), "упражнение", "упражнения", "упражнений"),
  ].join(", ");
  const mine = own.length ? [
    h("h2", null, "Свои"),
    h("ul", { class: "programs" }, own.map((p) =>
      h("li", { class: "own-program" },
        h("button", { type: "button", "aria-pressed": String(p.id === activeId), onclick: () => onPick(p) },
          h("b", null, p.title), h("span", null, size(p))),
        onEdit && button("Изменить", () => onEdit(p), "small own-edit", { "aria-label": `Изменить: ${p.title}` })))),
  ] : [];
  return [mine, ...[["gym", "В зале"], ["home", "Дома"]].map(([place, title]) => [
    h("h2", null, title),
    h("ul", { class: "programs" }, catalog.programsFor(audience, place).map((p) =>
      h("li", null, h("button", { type: "button", "aria-pressed": String(p.id === activeId), onclick: () => onPick(p) },
        h("b", null, p.title), h("span", null, p.description))))),
  ])];
}

function onboarding(app) {
  const { audience } = app.store.profile();
  const pick = (program) => {
    const { audience: whose, id } = program; // у своей программы аудитории нет
    app.store.setProfile({ ...(whose && { audience: whose }), programId: id, onboarded: true });
    tg.haptic("success");
    app.router.reset("home");
    app.checkInbox();
  };
  const choose = (value) => {
    app.store.setProfile({ audience: value });
    app.router.refresh();
  };
  return h("div", { class: "screen" },
    h("header", { class: "top" }, h("h1", null, "Какую программу берём?")),
    segmented("Чья программа", Object.entries(catalog.AUDIENCES), audience, choose),
    programList(audience, null, pick),
    h("p", { class: "note" }, "Программу можно поменять в настройках."));
}

function weekStrip(workouts) {
  const monday = weekStart(new Date());
  const today = new Date().toDateString();
  const days = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"].map((name, i) => {
    const day = new Date(monday);
    day.setDate(day.getDate() + i);
    const done = workouts.some((w) => new Date(w.s * 1000).toDateString() === day.toDateString());
    return h("li", {
      class: `${done ? "done" : ""} ${day.toDateString() === today ? "today" : ""}`,
      "aria-label": `${name}: ${done ? "была тренировка" : "без тренировки"}`,
    }, h("i"), h("span", null, name));
  });
  return h("ol", { class: "week", "aria-label": "Тренировки на этой неделе" }, days);
}

function planRows(items) {
  return h("ol", { class: "plan" }, items.map((item) => {
    const ex = catalog.exercise(item.ex ?? item.exercise_id);
    const done = item.done?.length;
    return h("li", null,
      thumb(ex),
      h("span", { class: "plan-name" }, ex.name),
      h("span", { class: "plan-sets" }, done === undefined ? `${item.sets} × ${item.reps}` : `${done} из ${item.sets}`));
  }));
}

/** Какие мышцы сегодня работают: заодно объясняет цвета у картинок. */
function muscleTags(items) {
  const groups = new Set(items.map((item) => catalog.exercise(item.ex ?? item.exercise_id).group));
  return h("ul", { class: "muscles", "aria-label": "Мышцы сегодня" },
    Object.keys(catalog.GROUPS).filter((g) => groups.has(g)).map((g) =>
      h("li", { class: `g-${g}` }, catalog.GROUPS[g])));
}

function chooseDay(app, program, current, onPick) {
  sheet("Что сегодня делаем?", (close) => [
    h("ul", { class: "choices" }, program.days.map((day) =>
      h("li", null, h("button", {
        type: "button", "aria-pressed": String(day.id === current.id),
        onclick: () => { close(); onPick(day); },
      }, day.title)))),
    button("Другая программа", () => { close(); app.router.go("settings"); }),
  ]);
}

function lastWorkout(app, workouts) {
  const last = workouts.at(-1);
  if (!last) return h("p", { class: "note" }, "Тренировок пока нет. Первая задаст веса на следующие.");
  return h("button", { type: "button", class: "last", onclick: () => app.router.go("session", { id: last.id }) },
    h("span", null, `Прошлая: ${date(last.e, { weekday: "short", day: "numeric", month: "long" })}`),
    h("b", null, last.t),
    h("span", null, plural(setsOf(last).length, "подход", "подхода", "подходов")));
}

export function home(app, params) {
  if (app.waiting) return { el: h("p", { class: "boot" }, "Синхронизирую"), nav: null };
  const profile = app.store.profile();
  const program = catalog.program(profile.programId);
  if (!profile.onboarded || !program) return { el: onboarding(app), nav: null };

  const workouts = app.store.workouts();
  const active = app.store.active();
  const pick = app.store.pick();
  const picked = program.days.find((d) => d.id === pick?.day);
  const day = program.days.find((d) => d.id === params.day) ?? picked ?? flow.nextDay(program, workouts);
  const start = () => {
    flow.start(app.store, program, day);
    tg.haptic("tap");
    app.router.go("workout");
  };

  const pair = duo.running(app.store);
  const startPair = () => duoSheet(app, (name, plan) => {
    if (!active) flow.start(app.store, program, day);
    duo.join(app.store, name, plan);
    tg.haptic("tap");
    app.router.go("workout");
  });

  const body = active
    ? [
      h("h2", { class: "day" }, active.t),
      h("p", { class: "sub" }, `Идёт тренировка, ${plural(flow.setCount(active), "подход", "подхода", "подходов")}`),
      pair && h("p", { class: "note" }, `Вдвоём: ${pair.name}, ${plural(flow.setCount(pair.her), "подход", "подхода", "подходов")}`),
      muscleTags(active.items),
      planRows(active.items),
    ]
    : [
      h("h2", { class: "day" }, day.title),
      h("div", { class: "sub-row" },
        h("p", { class: "sub" }, program.title),
        button("Другой день", () => chooseDay(app, program, day, (chosen) => app.router.replace("home", { day: chosen.id })), "small")),
      picked === day ? h("p", { class: "note" }, `Предложение: ${pick.name}`) : null,
      muscleTags(day.items),
      planRows(day.items),
    ];

  const el = h("div", { class: "screen" },
    h("header", { class: "top" },
      h("h1", null, "Сегодня"),
      h("div", { class: "top-actions" },
        app.admin && iconButton("shield", "Администратор", () => app.router.go("admin")),
        iconButton("gear", "Настройки", () => app.router.go("settings")))),
    weekStrip(workouts),
    body,
    lastWorkout(app, workouts),
    h("div", { class: "dock" },
      !pair && button(active ? "Подключить партнёра" : "Начать вдвоём", startPair),
      active
        ? button("Продолжить тренировку", () => app.router.go("workout"), "primary big")
        : button("Начать", start, "primary big")));
  return { el, nav: "home" };
}
