// Карточка упражнения: техника, замены, своя история и рекорд.

import * as catalog from "../catalog.js";
import { bestE1rm, bestReps, bestWeighted, historyOf } from "../records.js";
import { button, date, gif, h, icon, number, setLabel, thumb } from "../ui.js";
import * as flow from "../workout.js";
import { exerciseChart } from "./progress.js";

function records(history) {
  const sets = history.flatMap((e) => e.sets);
  const heavy = bestWeighted(sets);
  const oneRm = bestE1rm(sets);
  const plain = heavy ? null : bestReps(sets, false) ?? bestReps(sets, true);
  const stat = (value, label) => h("div", null, h("b", null, value), h("span", null, label));
  return h("div", { class: "stats" },
    heavy && stat(setLabel(heavy), "лучший подход"),
    oneRm && stat(`${number(Math.round(oneRm * 10) / 10)} кг`, "расчётный максимум"),
    plain && stat(setLabel(plain), "лучший подход"));
}

export function exerciseScreen(app, { id }) {
  const ex = catalog.exercise(id);
  const history = historyOf(app.store.workouts(), id);
  const favorite = app.store.favorites().includes(id);
  const forms = app.store.forms(id);

  const el = h("div", { class: "screen" },
    gif(ex),
    h("div", { class: "title-row" },
      h("h1", { class: "exercise-name" }, ex.name),
      h("button", {
        type: "button", class: "star", "aria-label": "В избранное", "aria-pressed": String(favorite),
        onclick: () => { app.store.toggleFavorite(id); app.router.refresh(); },
      }, icon("star"))),
    h("p", { class: "sub" }, ex.name_en),
    h("dl", { class: "facts" },
      h("dt", null, "Мышцы"), h("dd", null, [ex.target, ...ex.secondary].join(", ")),
      h("dt", null, "Инвентарь"), h("dd", null, ex.equipment)),
    h("div", { class: "row" },
      app.store.active() && button("В тренировку", () => {
        flow.addExercise(app.store, id);
        app.router.reset("home", "workout");
      }, "primary"),
      button("Проверить технику", () => app.router.go("camera", { ex: id }))),
    ex.steps.length > 0 && [h("h2", null, "Как делать"), h("ol", { class: "steps" }, ex.steps.map((s) => h("li", null, s)))],
    h("h2", null, "Твои результаты"),
    history.length
      ? [records(history), exerciseChart(history),
        h("ul", { class: "history" }, history.slice(-5).reverse().map((entry) =>
          h("li", null,
            h("span", null, date(entry.workout.e, { day: "numeric", month: "short" })),
            h("b", null, entry.sets.map(setLabel).join(", ")))))]
      : h("p", { class: "note" }, "Пока пусто. Запиши подход на тренировке."),
    forms.length > 0 && [h("h2", null, "Разборы техники"),
      h("ul", { class: "history" }, forms.map((f) => h("li", null,
        h("span", null, date(f.t, { day: "numeric", month: "short" })),
        h("p", null, [f.summary, f.next].filter(Boolean).join(" ")))))],
    ex.alternatives.length > 0 && [h("h2", null, "Чем заменить"),
      h("ul", { class: "choices" }, ex.alternatives.map((alt) => {
        const other = catalog.exercise(alt);
        return h("li", null, h("button", { type: "button", onclick: () => app.router.go("exercise", { id: alt }) },
          thumb(other), h("span", null, other.name, h("small", null, other.equipment))));
      }))]);
  return { el, nav: "exercises" };
}
