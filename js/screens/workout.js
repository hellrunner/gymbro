// Экран тренировки и итог после неё.

import * as catalog from "../catalog.js";
import { badge, rewardList } from "./progress.js";
import { drawPlates, plateText } from "../plates.js";
import * as tg from "../tg.js";
import { beep } from "../timer.js";
import {
  button, clock, confirmSheet, date, gif, h, iconButton, icon, number, plural, setLabel,
  sheet, stepper, thumb, toast, tons,
} from "../ui.js";
import * as duo from "../duo.js";
import * as flow from "../workout.js";
import { finishSheet, mateResult, turns } from "./duo.js";
import { sendSummary } from "./together.js";

const WEIGHT_STEP = 2.5;

// --- степперы ---

/** Поля одного подхода: вес, повторы или секунды и блины для штанги. */
function setFields(ex, timed, draft, bar) {
  const plates = h("div", { class: "plates" });
  const drawBar = () => {
    if (!catalog.isBarbell(ex) || timed) return;
    plates.replaceChildren(drawPlates(draft.weight ?? 0, bar), h("p", null, plateText(draft.weight ?? 0, bar)));
  };
  const rows = [];
  // Без веса: показываем степпер веса только по просьбе.
  const plain = catalog.isBodyweight(ex) || timed || ex.group === "cardio";
  const weightRow = () => stepper({
    label: catalog.isAssisted(ex) ? "Противовес" : "Вес",
    unit: catalog.isAssisted(ex) ? "кг противовес" : plain ? "кг сверху" : "кг",
    value: draft.weight, step: WEIGHT_STEP, max: 1000, decimals: true,
    onChange: (v) => { draft.weight = v || null; drawBar(); },
  });
  if (!plain || draft.weight) rows.push(weightRow());
  else {
    const add = button("Добавить вес", () => add.replaceWith(weightRow()), "text");
    rows.push(add);
  }
  const reps = stepper({
    label: timed ? "Секунды" : "Повторы", unit: timed ? "сек" : "повторов",
    value: draft.reps, step: timed ? 5 : 1, min: 1, max: timed ? 7200 : 1000,
    onChange: (v) => { draft.reps = v; },
  });
  rows.push(reps);
  drawBar();
  return { rows, plates: catalog.isBarbell(ex) && !timed ? plates : null };
}

// --- секундомер ---

function stopwatch(plan, onDone) {
  const [low, high] = (plan.match(/\d+/g) ?? []).map(Number);
  let started = 0;
  let interval = null;
  let next = [low, high].filter(Boolean);
  const face = h("b", { class: "watch-face" }, "0:00");
  const goal = h("p", null, low ? `Цель: ${high ? `${low}-${high}` : low} сек` : "Держи, сколько сможешь");
  const elapsed = () => Math.floor((Date.now() - started) / 1000);
  sheet("Секундомер", (close) => {
    const go = button("Старт", () => {
      if (!started) {
        // Три секунды, чтобы встать в позицию.
        started = Date.now() + 3000;
        go.textContent = "Стоп";
        interval = setInterval(() => {
          const passed = elapsed();
          face.textContent = passed < 0 ? `-${-passed}` : clock(passed);
          if (next.length && passed >= next[0]) {
            next = next.slice(1);
            beep(2);
            tg.haptic("success");
          }
        }, 200);
        face.textContent = "-3";
        return;
      }
      const seconds = elapsed();
      close();
      if (seconds > 0) onDone(seconds);
    }, "primary big");
    return [goal, face, go];
  }, { onClose: () => clearInterval(interval) });
}

// --- шторки ---

/** Подсказка по весу перед первым подходом. */
function adviceBox(app, tip, ex, draft) {
  const kg = `${number(tip.weight)} кг`;
  const assisted = catalog.isAssisted(ex);
  const text = {
    up: [assisted ? "Пора убавить противовес" : "Пора прибавить",
      `${kg} на ${tip.reps}. В прошлый раз все подходы дошли до ${tip.high}.`],
    harder: ["Пора усложнить", `Все подходы дошли до ${tip.high}. Добавь вес или опускайся медленнее.`],
    hold: [tip.weight ? `Вес тот же, ${kg}` : "Цель на сегодня",
      `Доведи все подходы до ${tip.high}, потом ${tip.weight ? (assisted ? "убавим противовес" : "прибавим") : "усложним"}.`],
    break: ["Был перерыв", "Начни не тяжелее прошлого раза, рекорды подождут."],
  }[tip.kind];
  return h("section", { class: `advice ${tip.kind}` },
    h("div", null, h("b", null, text[0]), h("p", null, text[1])),
    tip.kind === "up" && button("Поставить", () => {
      Object.assign(draft, { weight: tip.weight || null, reps: tip.reps });
      tg.haptic("select");
      app.router.refresh();
    }, "small"));
}

function editSet(app, pos, index) {
  const store = duo.current(app.store);
  const workout = store.active();
  const item = workout.items[pos];
  const [weight, reps, timed] = item.done[index];
  const draft = { weight, reps };
  sheet(`Подход ${index + 1}`, (close) => {
    const fields = setFields(catalog.exercise(item.ex), Boolean(timed), draft, app.store.profile().bar);
    return [
      fields.rows,
      fields.plates,
      h("div", { class: "row" },
        button("Удалить", () => {
          flow.removeSet(store, pos, index);
          close();
          app.router.refresh();
        }, "danger"),
        button("Сохранить", () => {
          flow.editSet(store, pos, index, draft.weight, draft.reps);
          close();
          app.router.refresh();
        }, "primary")),
    ];
  });
}

function technique(ex) {
  sheet("Техника", () => [
    h("h3", null, ex.name),
    ex.steps.length ? h("ol", { class: "steps" }, ex.steps.map((step) => h("li", null, step)))
      : h("p", null, "Описания для этого упражнения нет."),
  ]);
}

function swapSheet(app, pos) {
  const workout = duo.current(app.store).active();
  const home = flow.atHome(workout);
  const choices = flow.alternatives(workout.items[pos], home);
  sheet(home ? "Чем заменить?" : "Тренажёр занят?", (close) => [
    choices.length
      ? h("ul", { class: "choices" }, choices.map((id) => {
        const ex = catalog.exercise(id);
        return h("li", null, h("button", {
          type: "button",
          onclick: () => {
            duo.swap(app.store, pos, id);
            tg.haptic("success");
            close();
            app.router.refresh();
            toast("Заменил");
          },
        }, thumb(ex), h("span", null, ex.name, h("small", null, ex.equipment))));
      }))
      : h("p", null, "Замен для этого упражнения нет."),
  ]);
}

function jumpList(app) {
  const workout = duo.current(app.store).active();
  sheet("Упражнения дня", (close) => [
    h("ul", { class: "choices" }, workout.items.map((item, pos) => {
      const ex = catalog.exercise(item.ex);
      return h("li", null, h("button", {
        type: "button", "aria-current": pos === workout.pos ? "step" : null,
        onclick: () => { duo.goTo(app.store, pos); close(); app.router.refresh(); },
      }, thumb(ex), h("span", null, ex.name, h("small", null, `${item.done.length} из ${item.sets}`))));
    })),
    button("Добавить упражнение", () => { close(); app.router.go("exercises", { pick: true }); }),
  ]);
}

// --- действия ---

function log(app, draft) {
  const store = duo.current(app.store);
  const pair = duo.running(app.store);
  const { pos } = store.active();
  const workout = flow.logSet(store, pos, draft.weight, draft.reps);
  const index = workout.items[pos].done.length - 1;
  tg.haptic("success");
  if (app.store.profile().restTimer && flow.needsRest(workout, pos)) app.timer.start(workout.items[pos].rest);
  else app.timer.stop();
  const record = flow.isRecord(workout, pos, index, store.workouts());
  const passed = pair && duo.passTurn(app.store, app.timer);
  app.router.refresh();
  const names = pair?.who === "her" ? [pair.name, "ты"] : ["Ты", pair?.name];
  const done = `${record ? "Рекорд!" : "Записал"} ${setLabel(workout.items[pos].done[index])}`;
  toast(pair ? `${names[0]}: ${setLabel(workout.items[pos].done[index])}${record ? ", рекорд!" : ""}${passed ? `. Теперь ${names[1]}` : ""}` : done, {
    action: "Отменить",
    onAction: () => {
      if (pair) duo.turn(app.store, app.timer, pair.who);
      flow.removeSet(store, pos, index);
      app.timer.stop();
      app.router.refresh();
    },
  });
}

function showSummary(app, summary, mate = null) {
  app.timer.stop();
  app.drafts.clear();
  if (summary || mate) {
    tg.haptic("success");
    app.router.reset("home", { name: "summary", params: { summary, mate } });
  } else app.router.reset("home");
}

async function finish(app) {
  if (duo.running(app.store)) {
    finishSheet(app, (mate) => showSummary(app, flow.finish(app.store), mate));
    return;
  }
  const workout = app.store.active();
  if (!flow.setCount(workout)) {
    if (!(await confirmSheet("Закончить?", "Подходов нет, тренировку не сохраняю.", "Закончить"))) return;
  } else if (!flow.isComplete(workout)) {
    if (!(await confirmSheet("Закончить?", "Сделано не всё. Всё равно закончить?", "Да, закончить"))) return;
  }
  showSummary(app, flow.finish(app.store));
}

/** Свайп влево и вправо листает упражнения. */
function swipeable(element, onSwipe) {
  let from = null;
  element.addEventListener("touchstart", (e) => {
    from = e.touches.length === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null;
  }, { passive: true });
  element.addEventListener("touchend", (e) => {
    if (!from) return;
    const dx = e.changedTouches[0].clientX - from[0];
    const dy = e.changedTouches[0].clientY - from[1];
    if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) onSwipe(dx < 0 ? 1 : -1);
  }, { passive: true });
}

/** Экран не гаснет, пока идёт тренировка. */
function keepAwake(app) {
  let lock = null;
  let left = false;
  const request = async () => {
    if (document.visibilityState !== "visible") return;
    try {
      lock = await navigator.wakeLock?.request("screen");
      if (left) lock?.release();
    } catch { /* не критично */ }
  };
  request();
  document.addEventListener("visibilitychange", request);
  app.onLeave(() => {
    left = true;
    document.removeEventListener("visibilitychange", request);
    lock?.release().catch(() => {});
  });
}

export function workout(app) {
  const store = duo.current(app.store);
  const pair = duo.running(app.store);
  const active = store.active();
  if (!active) {
    return {
      el: h("div", { class: "screen" },
        h("p", { class: "empty" }, "Тренировка уже закончена."),
        button("На главную", () => app.router.reset("home"), "primary")),
      nav: "home",
    };
  }
  keepAwake(app);
  const { pos } = active;
  const item = active.items[pos];
  const ex = catalog.exercise(item.ex);
  const timed = flow.isTimedItem(item);
  const workouts = store.workouts();
  const bar = app.store.profile().bar;

  const key = `${pair?.who ?? "me"}:${active.id}:${pos}:${item.ex}:${item.done.length}`;
  if (!app.drafts.has(key)) app.drafts.set(key, flow.suggestion(active, pos, workouts, bar));
  const draft = app.drafts.get(key);
  if (app.prefill?.ex === item.ex) {
    draft.reps = app.prefill.reps;
    app.prefill = null;
  }

  const move = (delta) => {
    const next = pos + delta;
    if (next < 0 || next >= active.items.length) return;
    duo.goTo(app.store, next);
    tg.haptic("select");
    app.router.refresh();
    document.getElementById("screen").scrollTop = 0;
  };
  // Новое общее упражнение снова начинаю я.
  const forward = () => {
    if (pair?.same) duo.turn(app.store, app.timer, "me");
    duo.goTo(app.store, pos + 1);
    tg.haptic("select");
    app.router.refresh();
    document.getElementById("screen").scrollTop = 0;
  };
  const fields = setFields(ex, timed, draft, bar);
  const last = flow.lastTime(workouts, item.ex);
  const complete = item.done.length >= item.sets;
  const tip = flow.advice(active, pos, workouts);

  const main = h("div", { class: `exercise ${fields.plates ? "barbell-day" : ""}` },
    gif(ex),
    h("h1", { class: "exercise-name" }, ex.name),
    h("p", { class: "target" },
      h("b", null, `${item.sets} × ${item.reps}`), ` отдых ${clock(item.rest)}`),
    h("div", { class: "today" },
      h("h2", null, `Сегодня ${item.done.length} из ${item.sets}`),
      h("ul", { class: "chips" }, item.done.map((set, index) => {
        const record = flow.isRecord(active, pos, index, workouts);
        return h("li", null, h("button", {
          type: "button", class: `chip done ${record ? "gold" : ""}`,
          "aria-label": `Подход ${index + 1}: ${setLabel(set)}${record ? ", рекорд" : ""}. Изменить`,
          onclick: () => editSet(app, pos, index),
        }, record && icon("star"), setLabel(set)));
      }),
      Array.from({ length: Math.max(0, item.sets - item.done.length) }, () =>
        h("li", { class: "chip todo", "aria-hidden": "true" })))),
    h("p", { class: "last-time" }, last
      ? `Прошлый раз, ${date(last.workout.e, { day: "numeric", month: "short" })}: ${last.sets.map(setLabel).join(", ")}`
      : pair?.who === "her" ? "На этом телефоне ещё нет прошлых подходов" : "Ещё не делал это упражнение"),
    tip && adviceBox(app, tip, ex, draft),
    h("div", { class: "tools" },
      h("button", { type: "button", onclick: () => technique(ex) }, icon("info"), "Техника"),
      h("button", { type: "button", onclick: () => swapSheet(app, pos) }, icon("swap"), "Замена"),
      h("button", { type: "button", onclick: () => app.router.go("camera", { ex: item.ex }) }, icon("camera"), "Камера")),
    item.note && h("p", { class: "note" }, item.note));
  swipeable(main, move);

  const next = complete && pos < active.items.length - 1;
  const logButton = button(pair ? `Записать: ${pair.who === "her" ? pair.name : "я"}` : "Записать подход", () => log(app, draft),
    `${next ? "big" : "primary big"} ${pair?.who === "her" ? "her" : ""}`);
  const dock = h("div", { class: "dock panel" },
    fields.plates,
    fields.rows,
    timed && button("Секундомер", () => stopwatch(item.reps, (seconds) => {
      draft.reps = seconds;
      app.router.refresh();
    }), ""),
    logButton,
    next && button("Следующее упражнение", forward, "primary big"),
    complete && flow.isComplete(active) && (!pair || (flow.isComplete(app.store.active()) && flow.isComplete(pair.her))) && button("Завершить тренировку", () => finish(app), "primary big"));

  const segments = active.items.map((it, i) =>
    h("i", { class: `${it.done.length >= it.sets ? "full" : it.done.length ? "part" : ""} ${i === pos ? "here" : ""}` }));
  const el = h("div", { class: "screen workout" },
    h("header", { class: "top" },
      h("button", { type: "button", class: "back-own icon-button", "aria-label": "Назад", onclick: () => app.router.back() }, icon("back")),
      iconButton("back", "Предыдущее упражнение", () => move(-1), pos === 0 ? "off" : ""),
      h("button", { type: "button", class: "progress", "aria-label": `Упражнение ${pos + 1} из ${active.items.length}. Открыть список`, onclick: () => jumpList(app) },
        h("span", null, `${pos + 1} из ${active.items.length}`), h("span", { class: "segments" }, segments)),
      iconButton("next", "Следующее упражнение", () => move(1), pos === active.items.length - 1 ? "off" : ""),
      button("Финиш", () => finish(app), "small")),
    pair && turns(app, pair),
    main,
    dock);
  return { el, nav: null, back: true };
}

const RECORD = {
  weight: (r) => `${setLabel(r.set)} - новый вес`,
  e1rm: (r) => `расчётный максимум ${number(Math.round(r.value * 10) / 10)} кг`,
  reps: (r) => (r.set[2] ? `${r.set[1]} сек` : plural(r.set[1], "повтор", "повтора", "повторов")),
};

/** Только слово в нужной форме, без числа. */
const word = (n, ...forms) => plural(n, ...forms).split(" ")[1];

export function summary(app, { summary: data, mate }) {
  if (!data) {
    return {
      el: h("div", { class: "screen" },
        h("header", { class: "top" }, h("h1", null, "Готово")),
        mateResult(app, mate, RECORD),
        h("div", { class: "dock" }, button("На главную", () => app.router.reset("home"), "primary big"))),
      nav: null, back: true,
    };
  }
  const stat = (value, label) => h("div", null, h("b", null, value), h("span", null, label));
  const her = app.store.partner();
  const el = h("div", { class: "screen" },
    h("header", { class: "top" }, h("h1", null, "Готово")),
    h("p", { class: "sub" }, data.title),
    h("div", { class: "stats" },
      stat(String(data.minutes), word(data.minutes, "минута", "минуты", "минут")),
      stat(String(data.sets), word(data.sets, "подход", "подхода", "подходов")),
      data.tonnage ? stat(tons(data.tonnage), "поднято") : null,
      data.count > 1 ? stat(String(data.count), "подряд") : null),
    data.rewards?.length
      ? h("section", { class: "reward-today" }, h("h2", null, "Сегодня заслужили"), rewardList(data.rewards)) : null,
    data.badges?.length
      ? [h("h2", null, "Новые достижения"),
        h("ul", { class: "badges" }, data.badges.map((b) =>
          h("li", null, badge(b.level), h("div", null, h("h3", null, b.title), h("p", { class: "note" }, `Уровень ${b.level} из 5`)))))]
      : null,
    data.records.length
      ? [h("h2", null, "Новые рекорды"),
        h("ul", { class: "records" }, data.records.map((r) =>
          h("li", null, h("span", null, catalog.exercise(r.exId).name), h("b", null, RECORD[r.kind](r)))))]
      : h("p", { class: "note" }, "Без рекордов, но работа засчитана."),
    mate && mateResult(app, mate, RECORD),
    h("div", { class: "dock" },
      // После тренировки вдвоём одна ссылка несёт и её подходы, и мой день.
      her && !mate && button(`Отправить: ${her.name}`, () => sendSummary(app, data), "big"),
      data.rewards?.length ? button("Открыть банку желаний", () => app.router.go("jar"), "big") : null,
      button("На главную", () => app.router.reset("home"), "primary big")));
  return { el, nav: null, back: true };
}
