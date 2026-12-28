// Настройки, выгрузка и загрузка данных.

import * as catalog from "../catalog.js";
import * as tg from "../tg.js";
import { button, confirmSheet, h, number, plural, segmented, sheet, toast } from "../ui.js";
import { newProgramSheet } from "./program.js";
import { rewardSheet } from "./progress.js";
import { programList } from "./home.js";

export function toCsv(data) {
  const cell = (v) => `"${String(v).replaceAll('"', '""')}"`;
  const rows = [["date", "program", "day", "exercise", "weight", "reps", "timed"]];
  for (const w of data.workouts) {
    for (const [exId, sets] of w.x) {
      for (const [weight, reps, timed] of sets) {
        rows.push([new Date(w.s * 1000).toISOString(), w.p, w.t, catalog.exercise(exId).name, weight ?? "", reps, timed]);
      }
    }
  }
  return rows.map((r) => r.map(cell).join(";")).join("\n");
}

/** Скачивание в Telegram ненадёжно: сначала «Поделиться», потом буфер, потом текст на экране. */
async function hand(text, title) {
  if (navigator.share) {
    try {
      await navigator.share({ title, text });
      return;
    } catch (error) {
      if (error.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    toast("Скопировал. Вставь в «Избранное» или заметки.");
  } catch {
    sheet(title, () => [h("p", null, "Выдели всё и скопируй."),
      h("textarea", { readonly: true, rows: 10, "aria-label": title, onfocus: (e) => e.target.select() }, text)]);
  }
}

function importSheet(app) {
  const area = h("textarea", { rows: 8, "aria-label": "Текст выгрузки", placeholder: "Вставь сюда выгрузку JSON" });
  const problem = h("p", { class: "error", role: "alert" });
  const file = h("input", {
    type: "file", accept: ".json,application/json,text/plain", "aria-label": "Файл выгрузки",
    onchange: async (e) => { area.value = (await e.target.files[0]?.text()) ?? ""; },
  });
  sheet("Загрузить данные", (close) => [
    area, file, problem,
    button("Загрузить", () => {
      try {
        const count = app.store.importData(JSON.parse(area.value));
        close();
        app.router.refresh();
        toast(`Загрузил: ${plural(count, "тренировка", "тренировки", "тренировок")}`);
      } catch (error) {
        problem.textContent = error instanceof SyntaxError ? "Это не JSON. Скопируй выгрузку целиком." : error.message;
      }
    }, "primary big"),
  ]);
}

function syncText({ state, pending }) {
  if (state === "local") return "Данные только на этом устройстве. Открой через Telegram, чтобы они синхронизировались.";
  if (state === "syncing") return "Отправляю в Telegram.";
  if (state === "pending") return `Жду сеть, не отправлено записей: ${pending}. Они сохранены на телефоне.`;
  return "Всё сохранено в Telegram.";
}

export function settings(app) {
  const { store, router } = app;
  const profile = store.profile();
  const save = (patch) => { store.setProfile(patch); router.refresh(); };
  const sync = h("p", { class: "note", role: "status" }, syncText(store.status()));
  const onSync = () => { sync.textContent = syncText(store.status()); };
  document.addEventListener("syncchange", onSync);
  app.onLeave(() => document.removeEventListener("syncchange", onSync));

  const wipe = async () => {
    if (!(await confirmSheet("Удалить всё?", "Пропадут все тренировки, вес, избранное и настройки, в том числе в Telegram. Вернуть не получится.", "Удалить всё"))) return;
    store.wipe();
    app.timer.stop();
    app.drafts.clear();
    router.reset("home");
  };
  const restId = "rest-timer";

  const el = h("div", { class: "screen" },
    h("header", { class: "top" }, h("h1", null, "Настройки")),
    h("h2", null, "Программа"),
    segmented("Чья программа", Object.entries(catalog.AUDIENCES), profile.audience, (audience) => save({ audience })),
    programList(profile.audience, profile.programId, (p) => {
      if (!catalog.program(p.id)) { // пустую сначала надо наполнить
        router.go("program", { id: p.id });
        return;
      }
      save({ programId: p.id });
      tg.haptic("success");
      toast("Программа выбрана");
    }, { own: store.programs(), onEdit: (p) => router.go("program", { id: p.id }) }),
    button("Собрать свою программу", () => newProgramSheet(app)),
    h("h2", null, "Гриф штанги"),
    segmented("Вес грифа", [20, 15, 10].map((kg) => [kg, `${number(kg)} кг`]), profile.bar, (bar) => save({ bar })),
    h("label", { class: "switch", for: restId },
      h("span", null, "Таймер отдыха"),
      h("input", { type: "checkbox", id: restId, checked: profile.restTimer, onchange: (e) => {
        store.setProfile({ restTimer: e.target.checked });
        if (!e.target.checked) app.timer.stop();
      } })),
    h("h2", null, "Оформление"),
    segmented("Тема", [["auto", "Авто"], ["light", "Светлая"], ["dark", "Тёмная"]], profile.theme, (theme) => {
      save({ theme });
      app.applyTheme();
    }),
    h("p", { class: "note" }, "Авто - как в Telegram."),
    button("Настроить награды", () => rewardSheet(app)),
    h("h2", null, "Данные"),
    sync,
    button("Выгрузить JSON", () => hand(JSON.stringify(store.exportData()), "GymBro: данные")),
    button("Выгрузить CSV", () => hand(toCsv(store.exportData()), "GymBro: подходы")),
    button("Загрузить из JSON", () => importSheet(app)),
    button("Удалить всё", wipe, "danger"),
    h("h2", null, "Откуда что взято"),
    h("p", { class: "note" }, "Гифки - © Gym visual, gymvisual.com. Набор упражнений hasaneyldrm/exercises-dataset (MIT). Разбор техники - MediaPipe, видео не покидает телефон."));
  return { el, nav: "home", back: true };
}
