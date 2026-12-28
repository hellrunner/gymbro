// «Банка желаний»: награда за серию открывает одно желание - наугад или на выбор.

import { dateOf, nextReward, streak } from "../activity.js";
import * as wishes from "../jar.js";
import * as partner from "../partner.js";
import * as tg from "../tg.js";
import { button, h, icon, plural, segmented, sheet, toast } from "../ui.js";
import { rewardIcon, rewardSheet } from "./progress.js";

const KIND = { treat: "сладкое", adult: "18+" };
const SHAKE = 700;
const MESSAGE = "Новые желания в нашей банке. Открой ссылку.";

const rules = (app) => {
  const { treat, adult } = app.store.profile();
  return { treat, adult };
};

export const rewardsReady = (app) =>
  wishes.available(app.store.workouts(), rules(app), app.store.jar(), Date.now());

const author = (app, item) => (item.from === "me" ? "Моё" : `От: ${app.store.partner()?.name ?? "Партнёр"}`);

function save(app, jar) {
  app.store.setJar(jar);
  app.router.refresh();
}

/** Отправляет записи ссылкой; вошедшие новые желания помечает отправленными. */
function send(app, entries, text) {
  const { code, ids } = wishes.encodeWishes({ uid: tg.userId(), name: tg.userName(), at: Date.now(), entries,
    shown: app.admin ? app.store.profile().jarView === "both" : null });
  if (!tg.share(partner.link(code), text)) {
    toast("Отправить можно только из Telegram.");
    return;
  }
  save(app, wishes.markSent(app.store.jar(), ids));
  if (wishes.unsent(app.store.jar()).some((i) => entries.some((e) => e.id === i.id))) {
    toast("Не всё влезло в одно сообщение. Отправь ещё раз.");
  }
}

/** Настройка администратора: видны ли тексты обоим. */
export const sendView = (app) => send(app, [], app.store.profile().jarView === "both"
  ? "Тексты желаний теперь видны нам обоим. Открой ссылку." : "Тексты желаний скрыты до награды. Открой ссылку.");

/** Новое желание или правка старого. */
function wishSheet(app, { item = null, kind = "treat" } = {}) {
  let chosen = item?.kind ?? kind;
  const locked = Boolean(item?.sent);
  const area = h("textarea", { rows: 3, maxlength: wishes.MAX_TEXT, "aria-label": "Желание", placeholder: "Чего хочется?" });
  area.value = item?.text ?? "";
  const kinds = h("div");
  const paint = () => kinds.replaceChildren(segmented("Награда", [["treat", "Сладкое"], ["adult", "18+"]], chosen, (value) => {
    chosen = value;
    paint();
  }));
  paint();
  const problem = h("p", { class: "error", role: "alert" });
  sheet(item ? "Желание" : "Новое желание", (close) => {
    const submit = () => {
      const data = { text: area.value, kind: chosen };
      const jar = app.store.jar();
      const next = item ? wishes.edit(jar, item.id, data) : wishes.add(jar, data);
      if (!next) {
        problem.textContent = wishes.textProblem(area.value)
          || (item ? "Это желание уже не изменить." : `В банке уже ${wishes.MAX_WISHES} желаний.`);
        return;
      }
      close();
      save(app, next);
    };
    const drop = item && button(locked ? "Убрать из банки" : "Удалить", () => {
      close();
      save(app, wishes.remove(app.store.jar(), item.id));
    }, "danger");
    if (locked) {
      return [h("p", { class: "wish-text" }, item.text),
        h("p", { class: "note" }, "Уже отправлено, поэтому изменить нельзя. Если убрать, у партнёра желание останется."), drop];
    }
    return [area, kinds, problem, h("div", { class: "row" }, drop, button("Сохранить", submit, "primary"))];
  });
}

/** Тратит награду. false - желание или награда уже заняты. */
function spend(app, item, reward) {
  const next = wishes.open(app.store.jar(), item, reward);
  if (!next) return false;
  tg.haptic("success");
  save(app, next);
  return true;
}

function random(app, reward) {
  const item = wishes.draw(app.store.jar(), reward.kind);
  if (!item || !spend(app, item, reward)) return;
  const box = h("div", { class: "reveal", "aria-live": "polite" });
  const show = () => box.replaceChildren(rewardIcon(reward.kind),
    h("p", { class: "wish-text" }, item.text), h("p", { class: "note" }, author(app, item)));
  sheet("Из банки", (close) => [box, button("Готово", close, "primary big")]);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    show();
    return;
  }
  box.replaceChildren(h("span", { class: "jar-shake" }, icon("jar")));
  setTimeout(show, SHAKE);
}

function choose(app, reward) {
  sheet(`Выбрать: ${KIND[reward.kind]}`, (close) => [
    h("ul", { class: "choices" }, wishes.waiting(app.store.jar(), reward.kind).map((item) => h("li", null, h("button", {
      type: "button",
      onclick: () => { close(); spend(app, item, reward); },
    }, h("span", { class: "wish-text" }, item.text, h("small", null, author(app, item))))))),
  ]);
}

function rewardCard(app, reward) {
  const day = dateOf(reward.day).toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
  const has = wishes.waiting(app.store.jar(), reward.kind).length > 0;
  return h("section", { class: "reward-today jar-reward" },
    h("p", { class: "jar-head" }, rewardIcon(reward.kind),
      h("span", null, h("b", null, `Можно открыть: ${KIND[reward.kind]}`), h("small", null, `За тренировку ${day}`))),
    has
      ? h("div", { class: "row" },
        button("Наугад", () => random(app, reward), "primary"),
        button("Выбрать", () => choose(app, reward)))
      : [h("p", null, `В банке нет желаний на «${KIND[reward.kind]}».`),
        button("Добавить такое желание", () => wishSheet(app, { kind: reward.kind }))]);
}

function upcoming(app) {
  const every = rules(app);
  const next = nextReward(streak(app.store.workouts(), new Date()).count, every);
  if (next) {
    return h("p", { class: "note" },
      `Следующая награда (${next.kinds.map((k) => KIND[k]).join(" и ")}) через ${plural(next.left, "тренировку", "тренировки", "тренировок")}.`);
  }
  return [h("p", { class: "note" }, "Награды выключены, открывать желания не за что."),
    button("Настроить награды", () => rewardSheet(app), "small")];
}

function opened(app, list, her) {
  if (!list.length) return null;
  return [
    h("h2", null, "Открыто"),
    h("ul", { class: "wishes" }, list.map((item) => h("li", { class: "wish-card" },
      h("p", { class: "wish-text" }, item.text),
      h("p", { class: "note" }, `${author(app, item)}, ${KIND[item.kind]}`),
      h("div", { class: "row" },
        button("Исполнено", () => save(app, wishes.complete(app.store.jar(), item.id)), "small"),
        button("Вернуть в банку", () => save(app, wishes.putBack(app.store.jar(), item.id)), "small")),
      her && button("Сообщить партнёру", () => send(app, [item], `Открыто желание: ${item.text}`), "small")))),
  ];
}

function inside(app, jar, her) {
  const all = wishes.waiting(jar);
  const own = all.filter((i) => i.from === "me");
  const hers = all.filter((i) => i.from === "her");
  const theirs = hers.length;
  const shown = app.store.profile().jarView === "both";
  return [
    h("h2", null, "В банке"),
    !all.length && h("p", { class: "note" }, "Пока пусто. Загадай первое желание."),
    own.length > 0 && h("ul", { class: "choices" }, own.map((item) => h("li", null, h("button", {
      type: "button", onclick: () => wishSheet(app, { item }),
    }, rewardIcon(item.kind), h("span", { class: "wish-text" }, item.text, h("small", null, KIND[item.kind])))))),
    theirs > 0 && h("p", { class: "wish-hidden" }, `От: ${her?.name ?? "Партнёр"} - ${theirs}`),
    theirs > 0 && shown && h("ul", { class: "wishes" }, hers.map((item) => h("li", { class: "wish-card" },
      h("p", { class: "wish-text" }, rewardIcon(item.kind), h("span", null, item.text))))),
    button("Добавить желание", () => wishSheet(app)),
  ];
}

function sending(app, jar, her) {
  if (!her) return h("p", { class: "note" }, "Банка живёт на этом телефоне, пока не подключишь партнёра во «Вместе».");
  if (!wishes.unsent(jar).length) {
    // Окно отправки могли закрыть, не выбрав чат: повтор безопасен, у партнёра копий не будет.
    const again = jar.items.filter((i) => i.from === "me" && i.state === "in").reverse();
    return again.length > 0 && button("Отправить желания ещё раз", () => send(app, again, MESSAGE), "text");
  }
  return h("section", { class: "exchange" },
    button(`Отправить желания: ${her.name}`, () => send(app, wishes.outgoing(app.store.jar()), MESSAGE), "primary big"),
    h("p", { class: "note" }, app.store.profile().jarView === "both"
      ? "Тексты желаний видны вам обоим."
      : `${her.name} увидит, сколько желаний в банке. Текст откроется за награду: наугад или при выборе.${app.admin ? "" : " Администратор приложения может посмотреть тексты раньше."}`));
}

function history(app, list) {
  if (!list.length) return null;
  return h("details", { class: "jar-done" },
    h("summary", null, `Исполнено: ${list.length}`),
    h("ul", { class: "wishes" }, list.slice().reverse().map((item) => h("li", { class: "wish-card" },
      h("p", { class: "wish-text" }, item.text),
      h("p", { class: "note" }, `${author(app, item)}, ${KIND[item.kind]}`)))));
}

export function jar(app) {
  const data = app.store.jar();
  const her = app.store.partner();
  const ready = rewardsReady(app);
  const el = h("div", { class: "screen jar" },
    h("header", { class: "top" },
      h("button", { type: "button", class: "back-own icon-button", "aria-label": "Назад", onclick: () => app.router.back() }, icon("back")),
      h("h1", null, "Банка желаний")),
    ready.length ? ready.map((reward) => rewardCard(app, reward)) : upcoming(app),
    opened(app, data.items.filter((i) => i.state === "open"), her),
    inside(app, data, her),
    sending(app, data, her),
    history(app, data.items.filter((i) => i.state === "done")));
  return { el, nav: "together", back: true };
}
