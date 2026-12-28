// Экраны тренировки вдвоём: старт, переключатель «Я / партнёр», финиш, отправка подходов партнёру.

import * as catalog from "../catalog.js";
import * as duo from "../duo.js";
import * as partner from "../partner.js";
import { dayOf } from "../activity.js";
import { setsOf, tonnage } from "../records.js";
import * as tg from "../tg.js";
import { button, date, h, plural, segmented, setLabel, sheet, toast, tons } from "../ui.js";
import * as flow from "../workout.js";

const setsWord = (n) => plural(n, "подход", "подхода", "подходов");

// --- старт ---

/** Кто второй и по какой программе. onStart(name, plan): plan null - упражнения те же. */
export function duoSheet(app, onStart) {
  const known = app.store.partner();
  const profile = app.store.profile();
  const name = h("input", {
    type: "text", class: "search", maxlength: "24", "aria-label": "Имя партнёра", placeholder: "Имя партнёра",
    autocomplete: "off", value: profile.mate ?? "",
  });
  const programs = [...Object.keys(catalog.AUDIENCES).flatMap((a) => [...catalog.programsFor(a), ...catalog.programsFor(a, "home")]),
    ...(catalog.ownPrograms?.() ?? [])];
  const opposite = catalog.programsFor(profile.audience === "male" ? "female" : "male")[0];
  let program = catalog.program(known?.program) ?? opposite;
  let own = false;
  const options = h("div", { class: "duo-plan" });
  const daySelect = h("select", { class: "search", "aria-label": "День" });
  const drawDays = () => {
    const planned = known?.program === program.id ? known.next : flow.nextDay(program, app.store.mateWorkouts()).id;
    daySelect.replaceChildren(...program.days.map((d) => h("option", { value: d.id, selected: d.id === planned }, d.title)));
  };
  const draw = () => {
    const programSelect = h("select", {
      class: "search", "aria-label": "Программа",
      onchange: (e) => { program = catalog.program(e.target.value); drawDays(); },
    }, programs.map((p) => h("option", { value: p.id, selected: p.id === program.id },
      `${p.title}${p.audience ? `, ${catalog.AUDIENCES[p.audience].toLowerCase()}` : ""}`)));
    drawDays();
    options.replaceChildren(
      segmented("Что делает партнёр", [[false, "То же, что и я"], [true, "Другую"]], own, (value) => { own = value; draw(); }),
      ...(own ? [programSelect, daySelect] : [h("p", { class: "note" }, "Одни упражнения, но веса, повторы и отдых у каждого свои.")]));
  };
  draw();
  sheet("Тренировка вдвоём", (close) => [
    h("p", null, "Записал подход - очередь другого. Всё на этом телефоне, интернет не нужен."),
    known ? h("h3", null, `С тобой: ${known.name}`) : name,
    h("h3", null, "Какая тренировка у партнёра?"),
    options,
    button("Поехали", () => {
      const who = known?.name ?? (name.value.trim() || "Партнёр");
      if (!known) app.store.setProfile({ mate: name.value.trim() });
      close();
      onStart(who, own ? { program, day: program.days.find((d) => d.id === daySelect.value) } : null);
    }, "primary big"),
  ]);
}

// --- во время тренировки ---

const progress = (workout) => {
  const item = workout.items[workout.pos];
  return `${item.done.length} из ${item.sets}`;
};

/** Переключатель «я / партнёр» с подходами каждого в его упражнении. */
export function turns(app, pair) {
  const mine = app.store.active();
  const tab = (who, name, workout) => h("button", {
    type: "button", class: who, "aria-pressed": String(pair.who === who),
    onclick: () => {
      if (pair.who === who) return;
      duo.turn(app.store, app.timer, who);
      tg.haptic("select");
      app.router.refresh();
    },
  }, h("b", null, name), h("span", null, progress(workout)));
  return h("div", { class: "turns", role: "group", "aria-label": "Чей подход" },
    tab("me", "Я", mine), tab("her", pair.name, pair.her));
}

/** Финиш для двоих. onDone(итог партнёра или null) - закончили оба. */
export function finishSheet(app, onDone) {
  const { store } = app;
  const { name, her } = store.duo();
  const mine = store.active();
  const line = (who, workout) => h("li", { class: who },
    h("b", null, who === "me" ? "Я" : name),
    h("span", null, `${flow.setCount(workout)} из ${setsWord(workout.items.reduce((n, i) => n + Math.max(i.sets, i.done.length), 0)).replace("подхода", "подходов")}`));
  sheet("Закончить?", (close) => [
    h("ul", { class: "who-list" }, line("me", mine), line("her", her)),
    button("Закончить обоим", () => {
      close();
      onDone(closeHer(app));
    }, "primary big"),
    button(`Закончить только: ${name}`, () => {
      close();
      duo.turn(store, app.timer, "me");
      const summary = closeHer(app);
      app.router.refresh();
      toast(summary ? "Сохранил. Отправить можно во «Вместе»" : "Подходов не было, дальше один телефон - один человек");
    }),
  ]);
}

/** Сохраняет тренировку партнёра и ставит её в общий календарь. */
function closeHer(app) {
  const summary = duo.finishHer(app.store);
  const her = app.store.partner();
  if (summary && her) {
    const workout = app.store.mateWorkouts().find((w) => w.id === summary.id);
    app.store.setPartner(partner.addDay(her, partner.daysOf([workout])[0]));
  }
  return summary;
}

// --- отправка подходов партнёру ---

/** Одна ссылка: подходы партнёра и мой день для общего календаря. */
export function sendMate(app, workout) {
  const at = Date.now();
  const day = dayOf(new Date(workout.s * 1000));
  const code = partner.encodeWorkout({
    uid: tg.userId(), name: tg.userName(), at, workout,
    mine: partner.daysOf(app.store.workouts()).find((d) => d[0] === day),
  });
  const long = code.length > partner.MAX_CODE ? " Ссылка длинная: скопируй сообщение целиком и вставь в GymBro, вкладка «Вместе»." : "";
  if (!tg.share(partner.link(code), `Твои подходы с нашей тренировки: ${workout.t}. Открой, чтобы добавить их себе.${long}`)) {
    toast("Отправить можно только из Telegram.");
    return;
  }
  app.store.saveMateWorkout({ ...workout, sent: 1 });
  app.router.refresh();
}

/** Итог партнёра на экране после тренировки. */
export function mateResult(app, mate, record) {
  const workout = app.store.mateWorkouts().find((w) => w.id === mate.id);
  return h("section", { class: "mate-result" },
    h("h2", null, mate.name),
    h("p", null, [setsWord(mate.sets), mate.tonnage && `поднято ${tons(mate.tonnage)}`].filter(Boolean).join(", ")),
    mate.records.length > 0 && h("ul", { class: "records" }, mate.records.map((r) =>
      h("li", null, h("span", null, catalog.exercise(r.exId).name), h("b", null, record[r.kind](r))))),
    workout && button(workout.sent ? "Отправить ещё раз" : `Отправить: ${mate.name}`, () => sendMate(app, workout), "big"),
    h("p", { class: "note" }, "Партнёр откроет сообщение, и тренировка появится в его истории. Нет сети - отправь позже из «Вместе»."));
}

/** Во «Вместе»: что ещё не отправлено. */
export function unsent(app) {
  const list = app.store.mateWorkouts().filter((w) => !w.sent);
  if (!list.length) return null;
  return h("section", { class: "exchange" },
    h("h2", null, "Не отправлено партнёру"),
    list.map((w) => button(`${w.t}, ${date(w.s, { day: "numeric", month: "short" })}: отправить`, () => sendMate(app, w))));
}

// --- приём ---

/** Мои подходы, записанные на телефоне партнёра. */
export function takeWorkout(app, code) {
  const data = partner.decodeWorkout(code);
  if (!data) return false;
  const { store } = app;
  const { workout, name } = data;
  if (data.uid === tg.userId()) {
    toast("Это твоя ссылка. Её должен открыть партнёр.");
    return true;
  }
  if (store.used(workout.s)) {
    toast("Эта тренировка уже есть в истории.");
    return true;
  }
  const sameDay = store.workouts().some((w) => dayOf(new Date(w.s * 1000)) === dayOf(new Date(workout.s * 1000)));
  sheet("Тренировка вдвоём", (close) => [
    h("p", null, `От: ${name}. Твои подходы, ${date(workout.s)}:`),
    h("h3", null, workout.t),
    h("ul", { class: "records" }, workout.x.map(([id, sets]) =>
      h("li", null, h("span", null, catalog.exercise(id).name), h("b", null, sets.map(setLabel).join(", "))))),
    h("p", { class: "note" }, [setsWord(setsOf(workout).length), tonnage(workout) && tons(tonnage(workout))].filter(Boolean).join(", ")),
    sameDay && h("p", { class: "error" }, "За этот день у тебя уже есть тренировка. Не добавляй, если это она же."),
    h("div", { class: "row" },
      button("Не сейчас", close),
      button("Добавить", () => {
        store.saveWorkout({ id: workout.s, ...workout });
        const her = store.partner();
        if (her?.uid === data.uid && data.mine) store.setPartner(partner.addDay(her, data.mine));
        tg.haptic("success");
        close();
        app.router.reset("home", { name: "session", params: { id: workout.s } });
        toast("Добавил в историю");
      }, "primary")),
  ]);
  return true;
}
