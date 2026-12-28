// Камера: выбор упражнения, живой режим, разбор видео и результат.
// Модуль разбора (js/form) подключаем только когда он нужен.

import * as catalog from "../catalog.js";
import * as tg from "../tg.js";
import { button, h, icon, iconButton, sheet, thumb } from "../ui.js";
import * as duo from "../duo.js";
import { picker } from "./exercises.js";

const loadForm = () => import("../form/live.js");
const LOAD_ERROR = "Разбор техники не загрузился. Проверь сеть и попробуй ещё раз.";
const STATUS = { loading: "Загружаю модель", searching: "Встань в кадр целиком", ready: "Готов, начинай", tracking: "" };
const SIDE = new Set(["squat", "hinge", "hip_thrust"]);

function videoInput(app, exId, label, kind) {
  const input = h("input", {
    type: "file", accept: "video/*", class: "file", "aria-label": label,
    onchange: () => {
      const file = input.files[0];
      if (file) app.router.go("analyze", { ex: exId, file, _memory: true });
    },
  });
  return h("label", { class: `button ${kind}` }, label, input);
}

export function camera(app, params) {
  const active = duo.current(app.store).active();
  const exId = params.ex ?? active?.items[active.pos]?.ex ?? null;
  const ex = exId && catalog.exercise(exId);
  const choose = () => sheet("Какое упражнение?", (close) =>
    picker(app, (id) => { close(); app.router.replace("camera", { ex: id }); }));

  const el = h("div", { class: "screen" },
    h("header", { class: "top" }, h("h1", null, "Камера")),
    h("p", { class: "sub" }, "Считает повторы и смотрит технику прямо на телефоне. Видео никуда не отправляется."),
    h("button", { type: "button", class: "chosen", onclick: choose },
      ex ? thumb(ex) : null,
      h("span", null, ex ? ex.name : "Выбрать упражнение", h("small", null, ex ? "Сменить упражнение" : "Без него камера не поймёт, что считать")),
      icon("next")),
    h("h2", null, "Как снимать"),
    h("ul", { class: "tips" },
      h("li", null, "Телефон стоит неподвижно на высоте бёдер."),
      h("li", null, ex && !SIDE.has(ex.form_profile) ? "Лучше сбоку, всё тело в кадре." : "Строго сбоку, всё тело в кадре."),
      h("li", null, "В кадре только ты, свет хороший.")),
    h("div", { class: "dock" },
      ex
        ? [button("Включить камеру", () => app.router.go("live", { ex: exId }), "primary big"),
          videoInput(app, exId, "Выбрать видео из галереи", "big")]
        : button("Выбрать упражнение", choose, "primary big")));
  return { el, nav: "camera" };
}

function problem(app, exId, message, extra = null) {
  return h("div", { class: "problem", role: "alert" },
    h("p", null, message),
    extra,
    videoInput(app, exId, "Выбрать видео из галереи", "primary big"),
    button("Попробовать снова", () => location.reload(), "big"),
    button("Назад", () => app.router.back(), "big"));
}

export function live(app, { ex: exId }) {
  const video = h("video", { playsinline: true, muted: true, autoplay: true });
  video.muted = true;
  const overlay = h("canvas", { "aria-hidden": "true" });
  const reps = h("b", { class: "rep-count", "aria-live": "polite", "aria-label": "Повторы" }, "0");
  const cue = h("p", { class: "cue", role: "status" }, STATUS.loading);
  const stage = h("div", { class: "live" }, video, overlay);
  let session = null;
  let gone = false;
  let stopping = false;
  let cueUntil = 0;
  let lastReps = 0;

  // Если камера отвалилась посреди подхода, уже посчитанное не теряем.
  const fail = (message) => {
    const salvage = session && lastReps ? button("Показать итог", stop, "big") : null;
    stage.querySelector(".problem")?.remove();
    stage.append(problem(app, exId, message, salvage));
  };

  async function stop() {
    if (!session || stopping) return;
    stopping = true;
    cue.textContent = "Считаю итог";
    try {
      const result = await session.stop();
      session = null;
      if (gone) return result.frames?.forEach((f) => URL.revokeObjectURL(f.url));
      finishCheck(app, exId, result);
    } catch {
      fail("Не получилось разобрать запись. Попробуй ещё раз или выбери видео.");
    }
  }

  const onUpdate = (state) => {
    reps.textContent = String(state.reps ?? 0);
    if (state.reps > lastReps) tg.haptic("tap");
    lastReps = state.reps ?? 0;
    if (state.cue) {
      cue.textContent = state.cue.text;
      cue.className = `cue ${state.cue.tone}`;
      cueUntil = Date.now() + 3000;
    } else if (Date.now() > cueUntil) {
      cue.textContent = STATUS[state.status] ?? "";
      cue.className = "cue";
    }
  };

  (async () => {
    let form;
    try {
      form = await loadForm();
    } catch {
      return fail(LOAD_ERROR);
    }
    if (gone) return;
    if (!form.isCameraSupported()) return fail("Здесь камера не поддерживается. Сними видео и выбери его из галереи.");
    try {
      const started = await form.startLive({
        video, overlay, exercise: catalog.exercise(exId), facing: "environment", onUpdate,
        onError: (error) => { if (!gone) fail(error.message); },
      });
      if (gone) started?.cancel();
      else session = started;
    } catch (error) {
      if (!gone && !stage.querySelector(".problem")) fail(error?.message || "Камера не запустилась.");
    }
  })();

  const hidden = () => { if (document.visibilityState === "hidden") stop(); };
  document.addEventListener("visibilitychange", hidden);
  app.onLeave(() => {
    gone = true;
    document.removeEventListener("visibilitychange", hidden);
    if (!stopping) session?.cancel();
  });

  stage.append(
    h("div", { class: "live-top" },
      iconButton("back", "Назад", () => app.router.back(), "back-own"),
      h("span", null, catalog.exercise(exId).name),
      iconButton("flip", "Сменить камеру", () => session?.flip().catch(() => fail("Не получилось переключить камеру.")))),
    h("div", { class: "live-bottom" }, reps, cue, button("Стоп", stop, "primary big")));
  return { el: stage, nav: null, back: true };
}

/** Сохраняет короткий разбор в историю и показывает результат. */
function finishCheck(app, exId, result) {
  app.setResult(result);
  // Пустой разбор («не вижу тебя») в историю не нужен.
  // Снимали второго: его разбор в мою историю не идёт.
  if (!duo.isHer(app.store) && (result.reps || result.good.length || result.issues.length)) {
    app.store.addForm(exId, {
      t: Math.floor(Date.now() / 1000), reps: result.reps, summary: result.summary,
      good: result.good, issues: result.issues.map(({ title, fix }) => ({ title, fix })), next: result.next,
    });
  }
  app.router.replace("result", { ex: exId, _memory: true });
}

export function analyze(app, { ex: exId, file }) {
  const bar = h("progress", { max: 1, value: 0, "aria-label": "Разбор видео" });
  const el = h("div", { class: "screen" },
    h("header", { class: "top" }, h("h1", null, "Смотрю видео")),
    h("p", { class: "sub" }, catalog.exercise(exId).name),
    bar,
    h("p", { class: "note" }, "Всё считается на телефоне, это может занять минуту."));
  let gone = false;
  app.onLeave(() => { gone = true; });
  (async () => {
    let form;
    try {
      form = await loadForm();
    } catch {
      if (!gone) el.replaceChildren(problem(app, exId, LOAD_ERROR));
      return;
    }
    try {
      const result = await form.analyzeFile({
        file, exercise: catalog.exercise(exId), onProgress: (value) => { bar.value = value; },
      });
      if (gone) return result.frames?.forEach((f) => URL.revokeObjectURL(f.url));
      finishCheck(app, exId, result);
    } catch (error) {
      if (!gone) el.replaceChildren(problem(app, exId, error?.message || "Не получилось прочитать это видео."));
    }
  })();
  return { el, nav: null, back: true };
}

const list = (title, items, kind) =>
  items?.length ? h("section", { class: `verdict ${kind}` }, h("h2", null, title), h("ul", null, items)) : null;

export function result(app, { ex: exId }) {
  const data = app.result;
  if (!data) {
    return {
      el: h("div", { class: "screen" }, h("p", { class: "empty" }, "Разбор уже закрыт."),
        button("К камере", () => app.router.reset("camera"), "primary")),
      nav: "camera",
    };
  }
  const record = () => {
    duo.addExercise(app.store, exId);
    if (data.reps) app.prefill = { ex: exId, reps: data.reps };
    app.router.reset("home", "workout");
  };
  const el = h("div", { class: "screen" },
    h("header", { class: "top" }, h("h1", null, data.reps === null ? "Разбор" : `Повторов: ${data.reps}`)),
    h("p", { class: "sub" }, catalog.exercise(exId).name),
    ...data.summary.split("\n").map((line) => h("p", null, line)),
    data.frames?.length
      ? h("ul", { class: "frames" }, data.frames.map((f) => h("li", null, h("img", { src: f.url, alt: f.label }), h("span", null, f.label))))
      : null,
    list("Хорошо", data.good?.map((t) => h("li", null, t)), "good"),
    list("Исправить", data.issues?.map((i) => h("li", null,
      h("b", null, i.title),
      h("p", null, i.seen),
      h("p", null, i.fix),
      i.reps?.length ? h("small", null, `Повторы: ${i.reps.join(", ")}`) : null)), "fix"),
    data.next ? h("section", { class: "verdict next" }, h("h2", null, "В следующем подходе"), h("p", null, data.next)) : null,
    list("Не было видно", data.hidden?.map((t) => h("li", null, t)), ""),
    data.cameraTip ? h("p", { class: "note" }, data.cameraTip) : null,
    h("div", { class: "dock" },
      app.store.active() ? button("Записать подход", record, "primary big") : null,
      button("Снять ещё", () => app.router.replace("camera", { ex: exId }), "big")));
  return { el, nav: "camera", back: true };
}
