// Сборка приложения: хранилище, Telegram, экраны, нижняя панель, таймер отдыха.

import { loadCatalog, setOwn } from "./js/catalog.js";
import { createRouter } from "./js/router.js";
import { createStore } from "./js/store.js";
import * as tg from "./js/tg.js";
import { beep, createTimer, unlockSound } from "./js/timer.js";
import { button, clock, closeAllSheets, closeSheet, h, icon, sheetOpen, toast } from "./js/ui.js";
import * as access from "./js/admin.js";
import { admin } from "./js/screens/admin.js";
import { analyze, camera, live, result } from "./js/screens/camera.js";
import { exerciseScreen } from "./js/screens/exercise.js";
import { exercises } from "./js/screens/exercises.js";
import { home } from "./js/screens/home.js";
import { jar } from "./js/screens/jar.js";
import { programDay, programScreen } from "./js/screens/program.js";
import { progress } from "./js/screens/progress.js";
import { session } from "./js/screens/session.js";
import { settings } from "./js/screens/settings.js";
import { receive, together } from "./js/screens/together.js";
import { summary, workout } from "./js/screens/workout.js";

const screens = {
  home, workout, summary, exercises, exercise: exerciseScreen, progress, session,
  settings, camera, live, analyze, result, together, program: programScreen, programDay, jar, admin,
};
const TABS = [["home", "Сегодня", "today"], ["exercises", "Упражнения", "list"],
  ["camera", "Камера", "camera"], ["progress", "Прогресс", "chart"], ["together", "Вместе", "together"]];

const $ = (id) => document.getElementById(id);
const prefix = `gym:${tg.userId()}:`;

let storage = null;
try {
  storage = window.localStorage;
} catch {
  storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
}

const store = createStore({ storage, prefix });
let cleanups = [];
let router = null;

const app = {
  store,
  admin: false, // открыт ли экран администратора
  applyTheme,
  drafts: new Map(), // набранные, но не записанные значения степперов
  prefill: null, // повторы с камеры: {ex, reps}
  result: null, // последний разбор техники
  inbox: "", // код из ссылки партнёра, пока его не разобрали
  checkInbox() {
    if (!app.inbox || !store.profile().onboarded) return;
    const code = app.inbox;
    app.inbox = "";
    if (access.isAdminCode(code)) takeAdmin(code);
    else receive(app, code);
  },
  waiting: false, // ждём облако перед знакомством
  onLeave: (fn) => cleanups.push(fn),
  setResult(value) {
    app.result?.frames?.forEach((f) => URL.revokeObjectURL(f.url));
    app.result = value;
  },
};

const timer = createTimer({
  storage,
  key: `${prefix}~rest`,
  onAlarm: () => {
    beep();
    tg.haptic("success");
  },
  onChange: drawRest,
});
app.timer = timer;

let restShape = "";
function drawRest(view) {
  const bar = $("restbar");
  const shape = view ? (view.done ? "done" : "run") : "";
  if (shape !== restShape) {
    restShape = shape;
    bar.hidden = !view;
    bar.className = shape;
    bar.replaceChildren();
    if (view) {
      bar.append(
        h("span", { class: "rest-fill", "aria-hidden": "true" }),
        h("span", { class: "rest-text", role: "timer" }, h("span", { class: "rest-label" }), h("b")),
        button("+30 с", () => timer.add(30), "small"),
        button(view.done ? "Понял" : "Пропустить", () => timer.stop(), "small"),
      );
    }
  }
  if (!view) return;
  const late = view.done && view.ago >= 60;
  bar.querySelector(".rest-label").textContent = view.done
    ? (late ? `Отдых кончился ${Math.floor(view.ago / 60)} мин назад` : "Отдых закончен")
    : "Отдых";
  bar.querySelector("b").textContent = view.done ? "" : clock(view.left);
  const part = view.done || !view.total ? 1 : 1 - view.left / view.total;
  bar.querySelector(".rest-fill").style.transform = `scaleX(${Math.min(1, Math.max(0, part))})`;
}

function applyTheme() {
  const { theme } = store.profile();
  document.documentElement.dataset.theme = theme === "auto" ? tg.colorScheme() : theme;
  tg.paint(getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());
}

function drawNav(active) {
  const nav = $("nav");
  nav.hidden = !active;
  nav.replaceChildren(...TABS.map(([name, label, glyph]) =>
    h("button", {
      type: "button", "aria-current": name === active ? "page" : null,
      onclick: () => { tg.haptic("select"); router.reset(name); },
    }, icon(glyph), h("span", null, label))));
}

function render(route, { keepScroll, depth }) {
  const root = $("screen");
  const scroll = keepScroll ? root.scrollTop : 0;
  cleanups.forEach((fn) => fn());
  cleanups = [];
  if (!keepScroll) closeAllSheets();
  if (route.name !== "result") app.setResult(null);
  const view = screens[route.name](app, route.params ?? {});
  root.replaceChildren(view.el);
  root.dataset.screen = route.name;
  root.scrollTop = scroll;
  drawNav(view.nav);
  const canGoBack = depth > 1 || view.back === true;
  tg.showBack(canGoBack);
  document.body.classList.toggle("own-back", canGoBack && !tg.hasBackButton());
  tg.confirmClosing(Boolean(store.active()));
}

function onBack() {
  if (sheetOpen()) closeSheet();
  else router.back();
}

/** Ссылка администратора подписана для одного человека, у других не сработает. */
async function takeAdmin(code) {
  if (app.admin) return; // Telegram повторяет ссылку при каждом перезапуске
  app.admin = await access.accept(store, code);
  if (app.admin) router.reset("home", "admin");
  else toast("Эта ссылка не для твоего аккаунта.");
}

let connected = false;

/** Без сети скрипт Telegram не загрузится, поэтому пробуем ещё раз, когда она появится. */
async function connectTelegram() {
  if (connected) return;
  await tg.loadTelegram(connectTelegram);
  if (connected) return;
  if (!tg.isReady()) {
    if (app.waiting) {
      app.waiting = false;
      router.refresh();
    }
    return;
  }
  connected = true;
  tg.setup({ onTheme: applyTheme, onBack });
  applyTheme();
  const cloud = tg.cloudStorage();
  if (cloud) await Promise.race([store.attachCloud(cloud), new Promise((r) => setTimeout(r, 6000))]);
  app.admin = await access.check(store);
  // Появилась кнопка «Назад» и, возможно, данные из облака. Камеру не перезапускаем.
  const busy = ["live", "analyze", "result"].includes(router.current().name);
  app.waiting = false;
  if (busy) return;
  // Открытую шторку не трогаем: экран обновится при следующем действии.
  if (!sheetOpen()) router.refresh();
  app.inbox = tg.startParam();
  app.checkInbox();
}

function registerWorker() {
  if (!("serviceWorker" in navigator)) return;
  let touched = false;
  addEventListener("pointerdown", () => { touched = true; }, { once: true });
  // Новую версию применяем только сразу после запуска и никогда во время тренировки.
  const apply = (worker) => {
    if (worker && !touched && !store.active()) worker.postMessage("skipWaiting");
  };
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController && !touched && !store.active()) location.reload();
  });
  navigator.serviceWorker.register("sw.js").then((registration) => {
    if (navigator.serviceWorker.controller) apply(registration.waiting);
    registration.addEventListener("updatefound", () => {
      const worker = registration.installing;
      worker?.addEventListener("statechange", () => {
        if (worker.state === "installed" && navigator.serviceWorker.controller) apply(worker);
      });
    });
  }).catch(() => { /* в этом WebView без офлайна */ });
}

async function main() {
  applyTheme();
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
  addEventListener("pointerdown", unlockSound, { passive: true });
  try {
    await loadCatalog();
  } catch {
    $("screen").replaceChildren(h("div", { class: "screen" },
      h("p", { class: "empty" }, "Не удалось загрузить упражнения. Проверь сеть."),
      button("Повторить", () => location.reload(), "primary")));
    return;
  }
  setOwn(store.programs());
  router = createRouter({ render, screens });
  app.router = router;
  app.admin = await access.check(store);
  app.waiting = tg.looksLikeTelegram() && !store.profile().onboarded;
  router.restore("home");
  timer.refresh();

  store.onChange((reason) => {
    setOwn(store.programs()); // до любой перерисовки
    // Из облака приехали свежие данные: перерисуем, если это никому не помешает.
    if (reason === "merge") applyTheme();
    if (reason === "merge" && !sheetOpen() && !["live", "analyze", "result", "summary"].includes(router.current().name)) {
      router.refresh();
    }
    if (reason === "sync") document.dispatchEvent(new Event("syncchange"));
  });
  addEventListener("online", () => (connected ? store.sync() : connectTelegram()));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    timer.refresh();
    if (connected) store.sync({ reread: true });
    else connectTelegram();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && sheetOpen()) closeSheet(); });

  registerWorker();
  await connectTelegram();
}

main();
