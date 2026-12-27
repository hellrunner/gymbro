// Вес тела: одна запись в день, график и изменение.

import { dateOf, dayOf } from "../activity.js";
import * as tg from "../tg.js";
import { button, h, iconButton, number, sheet, stepper, toast } from "../ui.js";
import { lineChart } from "./progress.js";

const SHOWN_DAYS = 120;
const FIRST = 70; // с чего начинается степпер, пока записей нет
const RANGE = [20, 400];

const label = (day, options = { day: "numeric", month: "long" }) => dateOf(day).toLocaleDateString("ru-RU", options);

function record(app) {
  const today = dayOf(new Date());
  let kg = app.store.weights().at(-1)?.[1] ?? FIRST;
  const list = h("ul", { class: "weights" });
  const draw = () => list.replaceChildren(...app.store.weights().slice(-7).reverse().map(([day, value]) =>
    h("li", null, h("span", null, label(day)), h("b", null, `${number(value)} кг`),
      iconButton("close", `Удалить запись: ${label(day)}`, () => { app.store.setWeight(day, null); draw(); }))));
  draw();
  sheet("Вес сегодня", (close) => [
    stepper({
      label: "Вес тела", unit: "кг", value: kg, step: 0.1, min: RANGE[0], max: RANGE[1], decimals: true,
      onChange: (value) => { kg = value; },
    }),
    button("Сохранить", () => {
      app.store.setWeight(today, kg);
      tg.haptic("success");
      close();
      toast("Вес записан");
    }, "primary big"),
    list,
  ], { onClose: () => app.router.refresh() });
}

export function weightSection(app) {
  const all = app.store.weights();
  const add = button(all.length ? "Записать вес" : "Записать первый вес", () => record(app), "small");
  if (!all.length) {
    return h("section", { class: "weight" }, h("h2", null, "Вес тела"),
      h("p", { class: "note" }, "Записывай хотя бы раз в неделю, лучше утром. Вес видно только тебе."), add);
  }
  const [day, kg] = all.at(-1);
  const from = all.filter(([d]) => d > day - SHOWN_DAYS);
  const [firstDay, first] = from[0];
  const change = Math.round((kg - first) * 10) / 10;
  const text = change ? `${change > 0 ? "+" : "-"}${number(Math.abs(change))} кг с ${label(firstDay)}` : `Без изменений с ${label(firstDay)}`;
  return h("section", { class: "weight" },
    h("h2", null, "Вес тела"),
    h("p", { class: "weight-now" }, h("b", null, `${number(kg)} кг`), from.length > 1 ? h("span", null, text) : null),
    from.length > 1
      ? lineChart(from.map(([d, value]) => ({ time: dateOf(d) / 1000, value })), "кг", "Вес тела по дням")
      : h("p", { class: "note" }, "График появится после записи в другой день."),
    add);
}
