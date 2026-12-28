// Экран администратора: всё, что партнёр прислал на этот телефон, и кто видит тексты желаний.

import { achievements, dateOf, rewardsAt } from "../activity.js";
import * as catalog from "../catalog.js";
import * as partner from "../partner.js";
import { tonnage } from "../records.js";
import { button, date, h, plural, segmented, setLabel, tons } from "../ui.js";
import { rewardIcon } from "./progress.js";
import { sendView } from "./jar.js";

const VIEWS = { hidden: "Сюрприз", admin: "Вижу я", both: "Видят оба" };
const HINT = {
  hidden: "Тексты партнёра скрыты до награды и от тебя.",
  admin: "Ты видишь все тексты здесь. В самой банке они остаются скрытыми.",
  both: "Тексты открыты в банке у обоих. Партнёр увидит твои, когда откроет сообщение с настройкой.",
};
const STATE = { in: "в банке", open: "открыто", done: "исполнено" };
const short = (day) => dateOf(day).toLocaleDateString("ru-RU", { weekday: "short", day: "numeric", month: "short" });

/** Подходы, записанные вдвоём на этом телефоне: только про них известны веса. */
function sets(workout) {
  return h("ul", { class: "history" }, workout.x.map(([id, list]) =>
    h("li", null, h("span", null, catalog.exercise(id).name), h("b", null, list.map(setLabel).join(", ")))));
}

function person(app) {
  const her = app.store.partner();
  const shared = app.store.mateWorkouts().slice().reverse();
  const duo = shared.length > 0 && [
    h("h2", null, "Подходы с тренировок вдвоём"),
    shared.map((w) => h("details", { class: "jar-done" },
      h("summary", null, `${date(w.s, { day: "numeric", month: "short" })}: ${w.t}${tonnage(w) ? `, ${tons(tonnage(w))}` : ""}`),
      sets(w))),
  ];
  if (!her) return [h("p", null, "Партнёр не подключён. Пригласи его во «Вместе»."), duo];
  const { days } = partner.daysStreak(her.days);
  const program = catalog.program(her.program);
  const fact = (name, value) => [h("dt", null, name), h("dd", null, value)];
  return [
    h("h2", null, her.name),
    h("dl", { class: "facts" },
      fact("Данные от", date(her.at / 1000, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })),
      fact("Программа", program?.title ?? "Своя или не выбрана"),
      fact("Дальше", partner.trainingTitle(her.program, her.next)),
      fact("Рост силы", her.growth === null ? "Пока нет данных" : `${her.growth}% за 3 месяца`),
      fact("Серия", plural(partner.daysStreak(her.days).count, "тренировка", "тренировки", "тренировок")),
      fact("Награды", `Сладкое: ${her.treat ? `каждая ${her.treat}-я` : "нет"}, 18+: ${her.adult ? `каждая ${her.adult}-я` : "нет"}`)),
    h("p", { class: "note" }, "Здесь только то, что партнёр отправил сообщением. Вес тела и видео не приходят."),
    duo,
    h("h2", null, `Все тренировки: ${her.days.length}`),
    h("ul", { class: "history" }, her.days.slice().reverse().map(([day, p, d, n, kg]) => h("li", null,
      h("span", null, short(day)),
      h("b", null, partner.trainingTitle(p, d)),
      h("small", null, [plural(n, "подход", "подхода", "подходов"), kg && tons(kg)].filter(Boolean).join(", ")),
      rewardsAt(days.get(day), her).map(rewardIcon)))),
    h("h2", null, "Достижения"),
    h("ul", { class: "history" }, achievements([]).map((a, i) =>
      h("li", null, h("span", null, a.title), h("b", null, `${her.levels[i]} из 5`)))),
  ];
}

function wishes(app) {
  const view = app.store.profile().jarView;
  const { items } = app.store.jar();
  const her = app.store.partner();
  const name = her?.name ?? "Партнёр";
  const text = (item) => (item.from === "her" && item.state === "in" && view === "hidden" ? "Текст скрыт" : item.text);
  return [
    h("h2", null, "Кто видит тексты желаний"),
    segmented("Кто видит тексты", Object.entries(VIEWS), view, (value) => {
      app.store.setProfile({ jarView: value });
      app.router.refresh();
    }),
    h("p", { class: "note" }, HINT[view]),
    her && button(`Отправить настройку: ${her.name}`, () => sendView(app)),
    h("h2", null, `Все желания: ${items.length}`),
    items.length
      ? h("ul", { class: "wishes" }, items.slice().reverse().map((item) => h("li", { class: "wish-card" },
        h("p", { class: "wish-text" }, rewardIcon(item.kind), h("span", null, text(item))),
        h("p", { class: "note" }, [item.from === "me" ? "Моё" : `От: ${name}`, STATE[item.state],
          date(item.at / 1000, { day: "numeric", month: "short" }), item.from === "me" && !item.sent && "не отправлено"].filter(Boolean).join(", ")))))
      : h("p", { class: "note" }, "Пока пусто."),
  ];
}

const TABS = { person: ["Партнёр", person], jar: ["Банка желаний", wishes] };

export function admin(app, params) {
  if (!app.admin) return { el: h("div", { class: "screen" }, h("p", { class: "empty" }, "Этот экран только для администратора.")), nav: "home", back: true };
  const tab = TABS[params.tab] ? params.tab : "person";
  const el = h("div", { class: "screen admin" },
    h("header", { class: "top" }, h("h1", null, "Администратор")),
    segmented("Раздел", Object.entries(TABS).map(([key, [title]]) => [key, title]), tab,
      (value) => app.router.replace("admin", { tab: value })),
    TABS[tab][1](app));
  return { el, nav: "home", back: true };
}
