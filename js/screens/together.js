// «Вместе»: календарь на двоих, тренировки партнёра, общие успехи. Обмен - сообщениями в Telegram.

import { achievements, dateOf, dayOf } from "../activity.js";
import * as catalog from "../catalog.js";
import * as wishes from "../jar.js";
import * as partner from "../partner.js";
import * as tg from "../tg.js";
import {
  button, confirmSheet, date, h, icon, iconButton, number, plural, sheet, toast, tons,
} from "../ui.js";
import { sendMate, takeWorkout, unsent } from "./duo.js";
import { rewardsReady } from "./jar.js";
import { badge, rewardIcon } from "./progress.js";

const SEEN = "Партнёр увидит дни и названия тренировок, число подходов, поднятый вес, рост силы, серию и достижения. Вес тела и видео не передаются.";
const WINDOW = 30;

// --- отправка ---

/** Открывает в Telegram выбор чата с готовым сообщением. */
function send(app, text, suggest = null) {
  const at = Date.now();
  const code = partner.encode({ uid: tg.userId(), name: tg.userName(), at, data: partner.mine(app.store, at), suggest });
  if (!tg.share(partner.link(code), text)) {
    toast("Отправить можно только из Telegram.");
    return false;
  }
  app.store.setPartnerSent(at);
  return true;
}

/** После тренировки: что сделано, серия, награды и достижения. */
export function sendSummary(app, data) {
  const parts = [`Тренировка готова: ${data.title}. ${plural(data.sets, "подход", "подхода", "подходов")}${data.tonnage ? `, поднято ${tons(data.tonnage)}` : ""}.`];
  if (data.count > 1) parts.push(`Подряд: ${data.count}.`);
  if (data.rewards?.length) parts.push(`Награда: ${partner.rewardWords(data.rewards)}.`);
  if (data.badges?.length) parts.push(`Новое достижение: ${data.badges.map((b) => b.title).join(", ")}.`);
  send(app, parts.join(" "));
}

const invite = (app) => send(app, "Давай тренироваться вместе в GymBro? Открой ссылку и согласись.");

function pasteSheet(app) {
  const area = h("textarea", { rows: 5, "aria-label": "Сообщение партнёра", placeholder: "Вставь сообщение целиком" });
  const problem = h("p", { class: "error", role: "alert" });
  sheet("Сообщение партнёра", (close) => [
    h("p", { class: "note" }, "Нужно, только если ссылка сама не открыла приложение."),
    area, problem,
    button("Добавить", () => {
      const code = partner.findCode(area.value);
      if (!CODES.some(([read]) => read(code))) {
        problem.textContent = "Не нашёл ссылку GymBro. Скопируй сообщение целиком.";
        return;
      }
      close();
      receive(app, code);
    }, "primary big"),
  ]);
}

// --- приём ---

function offer(app, name, suggest) {
  const { programId } = app.store.profile();
  const title = partner.trainingTitle(suggest.program, suggest.day);
  if (suggest.program !== programId) {
    toast(`${name} предлагает «${title}», но у тебя другая программа.`);
    return;
  }
  sheet("Предложение", (close) => [
    h("p", null, `${name} предлагает следующую тренировку:`),
    h("h3", null, title),
    h("div", { class: "row" },
      button("Не сейчас", close),
      button("Согласиться", () => {
        app.store.setPick({ ...suggest, name });
        tg.haptic("success");
        close();
        app.router.reset("home");
      }, "primary")),
  ]);
}

const OWN = "Это твоя ссылка. Её должен открыть партнёр.";

/** Желания принимаем только от подключённого партнёра. */
function receiveWishes(app, fresh) {
  if (fresh.uid === tg.userId()) {
    toast(OWN);
    return;
  }
  if (app.store.partner()?.uid !== fresh.uid) {
    toast("Сначала подключите друг друга во «Вместе».");
    return;
  }
  const { jar, added, opened, done } = wishes.merge(app.store.jar(), fresh);
  // Telegram повторяет ссылку при каждом перезапуске: без новостей с экрана не уводим.
  const view = fresh.shown ? "both" : "hidden";
  // Сам администратор свою настройку хранит у себя, чужую не принимает.
  const changed = !app.admin && fresh.shown !== null && app.store.profile().jarView !== view;
  if (changed) app.store.setProfile({ jarView: view });
  if (!added && !opened && !done && !changed) {
    toast("В банке ничего нового.");
    return;
  }
  app.store.setJar(jar);
  app.router.reset("together", "jar");
  toast(changed ? (fresh.shown ? "Тексты желаний теперь видны обоим." : "Тексты желаний снова скрыты.") : added ? `Новых желаний в банке: ${added}` : "Банка обновлена.");
}

// Виды кодов в ссылке: [разобрать, принять].
const CODES = [
  [wishes.decodeWishes, receiveWishes],
  [partner.decodeWorkout, takeWorkout],
  [partner.decode, receivePartner],
];

export function receive(app, code) {
  for (const [read, take] of CODES) {
    const data = read(code);
    if (data) return take(app, data);
  }
  toast("Ссылка повреждена. Попроси прислать ещё раз.");
}

/** Приглашение, свежие данные или предложение тренировки. */
function receivePartner(app, fresh) {
  if (fresh.uid === tg.userId()) {
    toast(OWN);
    return;
  }
  const old = app.store.partner();
  if (old?.uid === fresh.uid) {
    if (fresh.at <= old.at) return; // ту же или старую ссылку открыли ещё раз
    app.store.setPartner(partner.merge(old, fresh, app.store.mateWorkouts().map((w) => dayOf(new Date(w.s * 1000)))));
    app.router.reset("together");
    if (fresh.suggest) offer(app, fresh.name, fresh.suggest);
    else toast(`Обновил: ${fresh.name}`);
    return;
  }
  sheet("Тренируемся вместе?", (close) => [
    h("p", null, `Приглашает ${fresh.name}. ${old ? `Сейчас с тобой ${old.name}, эта связь заменится.` : ""}`),
    h("p", { class: "note" }, `Данные уходят, только когда ты нажимаешь «Отправить». ${SEEN}`),
    h("div", { class: "row" },
      button("Не сейчас", close),
      button("Согласиться", () => {
        app.store.setPartner(partner.merge(null, fresh));
        if (old) app.store.setJar(wishes.dropHer(app.store.jar())); // желания прежнего партнёра
        tg.haptic("success");
        close();
        app.router.reset("together");
      }, "primary")),
  ]);
}

// --- экран ---

function jarCard(app) {
  const count = wishes.waiting(app.store.jar()).length;
  return h("button", { type: "button", class: "jar-link", onclick: () => app.router.go("jar") },
    icon("jar"),
    h("span", null, h("b", null, "Банка желаний"), h("small", null, `Желаний в банке: ${count}`),
      rewardsReady(app).length > 0 && h("strong", null, "Можно открыть!")),
    icon("next"));
}

function empty(app) {
  return [
    unsent(app),
    h("p", null, "Общий календарь, тренировки друг друга, серия и достижения на двоих."),
    h("p", { class: "note" }, SEEN),
    button("Пригласить", () => invite(app), "primary big"),
    button("Вставить сообщение партнёра", () => pasteSheet(app), "text"),
  ];
}

const sent = (app, her) => app.store.workouts().every((w) => w.e * 1000 <= her.sent);

function exchange(app, her) {
  const fresh = sent(app, her);
  const text = her.sent ? "Мои тренировки в GymBro. Открой, чтобы обновить." : "Давай тренироваться вместе! Вот мои тренировки в GymBro.";
  return h("section", { class: "exchange" },
    h("p", { class: "note" }, `Данные партнёра от ${date(her.at / 1000, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}.`),
    button(fresh && her.sent ? "Отправить ещё раз" : "Отправить мои тренировки", () => send(app, text), fresh && her.sent ? "" : "primary big"));
}

const common = (me, her) => {
  const days = new Set(her.days.map((d) => d[0]));
  return me.days.filter((d) => days.has(d[0]));
};

function hero(me, her) {
  const both = common(me, her);
  const { count, best } = partner.daysStreak(both);
  const recent = both.filter((d) => d[0] > dayOf(new Date()) - WINDOW).length;
  return h("section", { class: "streak" },
    h("h2", null, "Серия вдвоём"),
    h("p", { class: "streak-count" }, h("b", null, String(count)),
      h("span", null, `${plural(count, "тренировка", "тренировки", "тренировок").split(" ")[1]} в один день`)),
    h("p", { class: "note" }, `Лучшая: ${best}. За ${WINDOW} дней вместе: ${recent}.`));
}

function daySheet(app, day, me, her) {
  const mate = app.store.mateWorkouts().filter((w) => dayOf(new Date(w.s * 1000)) === day);
  const line = (name, who, found) => h("li", { class: who },
    h("b", null, name),
    h("span", null, found ? partner.trainingTitle(found[1], found[2]) : "Нет тренировки",
      found && h("small", null, [plural(found[3], "подход", "подхода", "подходов"), found[4] && tons(found[4])].filter(Boolean).join(", "))));
  const on = (data) => data.days.find((d) => d[0] === day);
  sheet(dateOf(day).toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" }), () => [
    h("ul", { class: "who-list" }, line("Я", "me", on(me)), line(her.name, "her", on(her))),
    mate.map((w) => button(w.sent ? "Отправить подходы партнёра ещё раз" : "Отправить подходы партнёра", () => sendMate(app, w))),
  ]);
}

function calendar(app, me, her, params) {
  const box = h("section", { class: "calendar pair" });
  const now = new Date();
  const mineDays = new Set(me.days.map((d) => d[0]));
  const herDays = new Set(her.days.map((d) => d[0]));
  const draw = (shift) => {
    params.month = shift;
    const first = new Date(now.getFullYear(), now.getMonth() + shift, 1);
    const length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const title = first.toLocaleDateString("ru-RU", { month: "long", year: "numeric" }).replace(" г.", "");
    const forward = iconButton("next", "Следующий месяц", () => draw(shift + 1));
    forward.disabled = shift >= 0;
    const cells = Array.from({ length }, (_, i) => {
      const day = dayOf(first) + i;
      const who = [mineDays.has(day) && "me", herDays.has(day) && "her"].filter(Boolean);
      const cell = [h("span", null, String(i + 1)), h("span", { class: "who" }, who.map((w) => h("i", { class: w })))];
      const today = day === dayOf(now) ? "today" : "";
      if (!who.length) return h("li", { class: today }, cell);
      const label = who.length > 1 ? "вместе" : who[0] === "me" ? "я" : her.name;
      return h("li", { class: `done ${today} ${who.length > 1 ? "both" : ""}` },
        h("button", { type: "button", "aria-label": `${i + 1}, ${label}`, onclick: () => daySheet(app, day, me, her) }, cell));
    });
    box.replaceChildren(
      h("header", null, iconButton("back", "Предыдущий месяц", () => draw(shift - 1)), h("h2", { "aria-live": "polite" }, title), forward),
      h("ol", { class: "month" },
        ["пн", "вт", "ср", "чт", "пт", "сб", "вс"].map((d) => h("li", { class: "weekday", "aria-hidden": "true" }, d)),
        Array.from({ length: (first.getDay() + 6) % 7 }, () => h("li", { "aria-hidden": "true" })), cells),
      h("p", { class: "legend" }, h("span", { class: "me" }, "Я"), h("span", { class: "her" }, her.name)));
  };
  draw(params.month ?? 0);
  return box;
}

function next(app, her) {
  const program = catalog.program(her.program);
  if (!program) return null;
  const day = program.days.find((d) => d.id === her.next) ?? program.days[0];
  const choose = () => sheet("Что предложить?", (close) => [
    h("ul", { class: "choices" }, program.days.map((d) => h("li", null, h("button", {
      type: "button", "aria-pressed": String(d === day),
      onclick: () => {
        close();
        send(app, `Предлагаю тренировку: ${d.title}. Открой, чтобы согласиться.`, { program: program.id, day: d.id });
      },
    }, d.title)))),
    h("p", { class: "note" }, "Уйдёт сообщением. Тренировка поменяется, только если партнёр согласится."),
  ]);
  return [
    h("h2", null, `Дальше: ${her.name}`),
    h("div", { class: "next-card" },
      h("b", null, day.title),
      h("p", { class: "note" }, day.items.slice(0, 4).map((i) => catalog.exercise(i.exercise_id).name).join(", ")),
      button("Предложить другую", choose, "small")),
  ];
}

const signed = (v) => (v === null ? "-" : `${v > 0 ? "+" : ""}${v}%`);

function compare(me, her) {
  const since = dayOf(new Date()) - WINDOW;
  const stats = (data) => {
    const days = data.days.filter((d) => d[0] > since);
    return {
      count: days.length, sets: days.reduce((n, d) => n + d[3], 0), kg: days.reduce((n, d) => n + d[4], 0),
      growth: data.growth, streak: partner.daysStreak(data.days).count,
    };
  };
  const [a, b] = [stats(me), stats(her)];
  const row = (title, pick, show) => {
    const [x, y] = [pick(a), pick(b)];
    const top = Math.max(x ?? 0, y ?? 0, 1);
    const bar = (who, value) => h("progress", { class: who, max: top, value: Math.max(0, value ?? 0), "aria-hidden": "true" });
    return h("li", null,
      h("b", null, show(x)), h("span", null, title), h("b", null, show(y)), bar("me", x), bar("her", y));
  };
  return [
    h("h2", null, `За ${WINDOW} дней`),
    h("p", { class: "legend ends" }, h("span", { class: "me" }, "Я"), h("span", { class: "her" }, her.name)),
    h("ul", { class: "versus" },
      row("Тренировки", (v) => v.count, String),
      row("Подходы", (v) => v.sets, String),
      row("Поднято", (v) => v.kg, tons),
      row("Рост силы за 3 месяца", (v) => v.growth, signed),
      row("Серия сейчас", (v) => v.streak, number)),
  ];
}

function badges(me, her) {
  return [
    h("h2", null, "Достижения"),
    h("p", { class: "legend ends" }, h("span", { class: "me" }, "Я"), h("span", { class: "her" }, her.name)),
    h("ul", { class: "pair-badges" }, achievements([]).map((a, i) =>
      h("li", { "aria-label": `${a.title}: я ${me.levels[i]} из 5, ${her.name} ${her.levels[i]} из 5` },
        badge(me.levels[i]), h("span", null, a.title, h("small", null, `${me.levels[i]} и ${her.levels[i]} из 5`)), badge(her.levels[i])))),
  ];
}

const newsIcon = (kind) => (kind === "treat" || kind === "adult" ? rewardIcon(kind) : icon(kind === "badge" ? "star" : "check"));

function news(her) {
  if (!her.news.length) return null;
  return [
    h("h2", null, `Новости: ${her.name}`),
    h("ul", { class: "news" }, her.news.map(([day, kind, text]) =>
      h("li", null, newsIcon(kind), h("span", null, text), h("small", null, dateOf(day).toLocaleDateString("ru-RU", { day: "numeric", month: "short" }))))),
  ];
}

export function together(app, params) {
  const her = app.store.partner();
  const top = h("header", { class: "top" }, h("h1", null, "Вместе"),
    her && iconButton("paste", "Вставить сообщение партнёра", () => pasteSheet(app)));
  if (!her) return { el: h("div", { class: "screen" }, top, empty(app), jarCard(app)), nav: "together" };
  const me = partner.mine(app.store);
  const leave = async () => {
    if (!(await confirmSheet("Отключить партнёра?", `Данные партнёра удалятся у тебя. То, что уже отправлено, останется у партнёра.`, "Отключить"))) return;
    app.store.setPartner(null);
    app.store.forgetMate();
    app.store.setJar(wishes.dropHer(app.store.jar()));
    app.router.refresh();
  };
  const el = h("div", { class: "screen" }, top,
    unsent(app), exchange(app, her), news(her), hero(me, her), jarCard(app), calendar(app, me, her, params), next(app, her),
    compare(me, her), badges(me, her), button("Отключить партнёра", leave, "text"));
  return { el, nav: "together" };
}
