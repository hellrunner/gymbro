// Одна законченная тренировка.

import * as catalog from "../catalog.js";
import { tonnage } from "../records.js";
import { button, confirmSheet, date, h, setLabel, thumb, tons } from "../ui.js";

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
