// Справочник: поиск, группы, избранное. В режиме выбора добавляет упражнение в тренировку.

import * as catalog from "../catalog.js";
import { h, icon, thumb } from "../ui.js";
import * as flow from "../workout.js";
import { addToDay } from "./program.js";

/** Поле поиска, фильтры и список. onPick получает id. */
export function picker(app, onPick, state = { query: "", group: "" }) {
  const list = h("ul", { class: "catalog" });
  const draw = () => {
    const favorites = app.store.favorites();
    let found = catalog.search(state.query);
    if (state.group === "fav") found = found.filter((ex) => favorites.includes(ex.id));
    else if (state.group === "home") found = found.filter(catalog.isHome);
    else if (state.group) found = found.filter((ex) => ex.group === state.group);
    list.replaceChildren(...found.map((ex) => h("li", null,
      h("button", { type: "button", class: "item", onclick: () => onPick(ex.id) },
        thumb(ex),
        h("span", null, ex.name, h("small", null, `${ex.target}, ${ex.equipment}`))),
      h("button", {
        type: "button", class: "star", "aria-label": `В избранное: ${ex.name}`,
        "aria-pressed": String(favorites.includes(ex.id)),
        onclick: () => { app.store.toggleFavorite(ex.id); draw(); },
      }, icon("star")))));
    if (!found.length) {
      list.append(h("li", { class: "empty" }, state.group === "fav" && !state.query
        ? "Отметь упражнения звёздочкой, и они появятся здесь."
        : "Ничего не нашлось. Попробуй мышцу или тренажёр."));
    }
  };
  const chips = h("div", { class: "filters", role: "group", "aria-label": "Группа мышц" });
  const drawChips = () => {
    const options = [["", "Все"], ["fav", "Избранное"], ["home", "Дома"], ...Object.entries(catalog.GROUPS)];
    chips.replaceChildren(...options.map(([key, title]) => h("button", {
      type: "button", class: `chip ${catalog.GROUPS[key] ? `dot g-${key}` : ""}`, "aria-pressed": String(state.group === key),
      onclick: () => { state.group = key; drawChips(); draw(); },
    }, title)));
  };
  const input = h("input", {
    type: "search", class: "search", placeholder: "Название, мышца, тренажёр",
    "aria-label": "Поиск упражнения", value: state.query, autocomplete: "off", enterkeyhint: "search",
    oninput: (e) => { state.query = e.target.value; draw(); },
  });
  drawChips();
  draw();
  return [input, chips, list, h("p", { class: "credit" }, `Картинки и гифки ${catalog.CREDIT}`)];
}

export function exercises(app, params) {
  // Запрос и группа переживают уход в карточку упражнения и обратно.
  params.filter ??= { query: "", group: "" };
  const pick = params.pick && app.store.active();
  const forDay = Boolean(params.program); // выбор упражнения для своей программы
  const open = (id) => {
    if (forDay) return addToDay(app, params, id);
    if (!pick) return app.router.go("exercise", { id });
    flow.addExercise(app.store, id);
    app.router.back();
  };
  const el = h("div", { class: "screen" },
    h("header", { class: "top" }, h("h1", null, pick || forDay ? "Добавить" : "Упражнения")),
    picker(app, open, params.filter));
  return { el, nav: forDay ? "home" : pick ? null : "exercises", back: forDay };
}
