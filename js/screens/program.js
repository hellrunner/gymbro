// Своя программа: создание, дни и упражнения. Идущую тренировку правки не меняют: там копия.

import * as catalog from "../catalog.js";
import * as tg from "../tg.js";
import { button, confirmSheet, h, icon, iconButton, plural, segmented, sheet, stepper, thumb, toast } from "../ui.js";

const MAX_TITLE = 40;
const MAX_DAYS = 7;
const MAX_ITEMS = 20;
const PLACES = [["gym", "В зале"], ["home", "Дома"]];
const REPS = /^(\d+)(?:-(\d+))?(.*)$/;

const clip = (text) => [...text.trim()].slice(0, MAX_TITLE).join("").trim();
const find = (app, id) => app.store.programs().find((p) => p.id === id);
const exercisesIn = (n) => plural(n, "упражнение", "упражнения", "упражнений");

/** Берёт свежую программу, даёт изменить и сохраняет. Удалённую не воскрешает. */
function change(app, id, edit) {
  const program = find(app, id);
  if (!program) return;
  edit(program);
  app.store.saveProgram(program);
}

const changeDay = (app, id, dayId, edit) =>
  change(app, id, (p) => {
    const day = p.days.find((d) => d.id === dayId);
    if (day) edit(day);
  });

// --- создание ---

export function newProgramSheet(app) {
  const { audience, programId } = app.store.profile();
  const current = find(app, programId) ?? catalog.program(programId);
  const others = PLACES.flatMap(([place]) => catalog.programsFor(audience, place)).filter((p) => p.id !== current?.id);
  sheet("С чего начать?", (close) => {
    const create = ({ title, place = "gym", days }) => {
      const id = app.store.newProgramId();
      app.store.saveProgram({ id, title, place, days: structuredClone(days) });
      close();
      app.router.go("program", { id });
    };
    const row = (label, note, source) => h("li", null, h("button", { type: "button", onclick: () => create(source) },
      h("span", null, label, note && h("small", null, note))));
    const copy = (p, label) => row(label, p.place === "home" ? "Дома" : "В зале", { ...p, title: clip(`Моя: ${p.title}`) });
    return [h("ul", { class: "choices" },
      current && copy(current, `Скопировать: ${current.title}`),
      others.map((p) => copy(p, p.title)),
      row("С нуля", "Один пустой день", { title: "Моя программа", days: [{ id: "d1", title: "День 1", items: [] }] }))];
  });
}

// --- экраны ---

const gone = (text) => ({ el: h("div", { class: "screen" }, h("p", { class: "empty" }, text)), nav: "home", back: true });

/** Поле названия. Пустое не принимаем; набранное сохраняется и при уходе с экрана. */
function titleField(app, label, value, save) {
  let saved = value;
  const commit = () => {
    const title = clip(input.value);
    if (title && title !== saved) {
      saved = title;
      save(title);
    }
    input.value = saved;
  };
  const input = h("input", {
    type: "text", class: "field", "aria-label": label, value, maxlength: MAX_TITLE,
    autocomplete: "off", enterkeyhint: "done", onchange: commit,
    onkeydown: (e) => { if (e.key === "Enter") input.blur(); },
  });
  app.onLeave(commit);
  return input;
}

export function programScreen(app, { id }) {
  const program = find(app, id);
  if (!program) return gone("Этой программы уже нет.");
  const current = app.store.profile().programId === id;
  const empty = !program.days.some((d) => d.items.length);

  const addDay = () => {
    change(app, id, (p) => {
      let n = 1;
      while (p.days.some((d) => d.id === `d${n}`)) n += 1;
      p.days.push({ id: `d${n}`, title: `День ${p.days.length + 1}`, items: [] });
    });
    app.router.refresh();
  };
  const use = () => {
    app.store.setProfile({ programId: id, onboarded: true });
    tg.haptic("success");
    toast("Программа выбрана");
    app.router.reset("home");
  };
  const remove = async () => {
    if (!(await confirmSheet("Удалить программу?", "Сделанные тренировки останутся в истории. Вернуть программу не получится.", "Удалить"))) return;
    const chosen = app.store.profile().programId === id;
    app.store.deleteProgram(id);
    if (!chosen) return app.router.back();
    app.store.setProfile({ programId: null });
    app.router.reset("home");
  };

  const el = h("div", { class: "screen" },
    h("header", { class: "top" }, h("h1", null, "Программа")),
    titleField(app, "Название программы", program.title, (title) => change(app, id, (p) => { p.title = title; })),
    segmented("Где", PLACES, program.place, (place) => {
      change(app, id, (p) => { p.place = place; });
      app.router.refresh();
    }),
    h("h2", null, "Дни"),
    h("ul", { class: "choices" }, program.days.map((day) =>
      h("li", null, h("button", { type: "button", onclick: () => app.router.go("programDay", { id, day: day.id }) },
        h("span", null, day.title, h("small", null, exercisesIn(day.items.length))),
        icon("next"))))),
    program.days.length < MAX_DAYS && button("Добавить день", addDay),
    button("Удалить программу", remove, "danger"),
    h("div", { class: "dock" },
      current && h("p", { class: "note" }, "Эта программа выбрана"),
      button("Заниматься по ней", use, "primary big", { disabled: empty })));
  return { el, nav: "home", back: true };
}

/** Подходы, повторы и отдых одного упражнения. Каждое изменение сохраняется сразу. */
function itemSheet(app, id, dayId, item) {
  const ex = catalog.exercise(item.exercise_id);
  const update = (edit) => changeDay(app, id, dayId, (day) => {
    const found = day.items.find((i) => i.exercise_id === item.exercise_id);
    if (found) edit(found);
  });
  // Непонятную запись повторов не трогаем, пока её не поменяют.
  const [, low = "8", high, suffix = ""] = REPS.exec(item.reps) ?? [];
  let from = Number(low);
  let to = Number(high ?? (REPS.test(item.reps) ? low : 12));
  const timed = catalog.isTimed(ex, item.reps);
  const amount = !timed ? "Повторы" : /мин/i.test(item.reps) ? "Минуты" : "Секунды";
  const step = amount === "Секунды" ? 5 : 1;
  const max = amount === "Секунды" ? 600 : 100;
  const save = () => update((i) => { i.reps = `${from === to ? from : `${from}-${to}`}${suffix}`; });
  const field = (label, value, options, onChange) =>
    stepper({ label, unit: label.toLowerCase(), value, ...options, onChange });

  const upper = h("div");
  const drawUpper = () => upper.replaceChildren(field(`${amount} до`, to, { step, min: from, max }, (v) => {
    to = v;
    save();
  }));
  drawUpper();

  sheet(ex.name, (close) => [
    field("Подходы", item.sets, { step: 1, min: 1, max: 10 }, (v) => update((i) => { i.sets = v; })),
    field(`${amount} от`, from, { step, min: 1, max }, (v) => {
      from = v;
      to = Math.max(to, from);
      drawUpper();
      save();
    }),
    upper,
    field("Отдых, сек", item.rest_sec, { step: 15, min: 0, max: 600 }, (v) => update((i) => { i.rest_sec = v; })),
    button("Убрать из дня", () => {
      changeDay(app, id, dayId, (day) => { day.items = day.items.filter((i) => i.exercise_id !== item.exercise_id); });
      close();
    }, "danger"),
  ], { onClose: () => app.router.refresh() });
}

export function programDay(app, { id, day: dayId }) {
  const program = find(app, id);
  const day = program?.days.find((d) => d.id === dayId);
  if (!day) return gone("Этого дня уже нет.");

  const move = (index, shift) => {
    changeDay(app, id, dayId, (d) => {
      const [item] = d.items.splice(index, 1);
      d.items.splice(index + shift, 0, item);
    });
    tg.haptic("select");
    app.router.refresh();
  };
  const row = (item, index) => {
    const ex = catalog.exercise(item.exercise_id);
    const up = iconButton("up", `Выше: ${ex.name}`, () => move(index, -1));
    const down = iconButton("down", `Ниже: ${ex.name}`, () => move(index, 1));
    up.disabled = index === 0;
    down.disabled = index === day.items.length - 1;
    return h("li", null,
      h("button", { type: "button", class: "item", onclick: () => itemSheet(app, id, dayId, item) },
        thumb(ex),
        h("span", null, ex.name, h("small", null, `${item.sets} × ${item.reps}`))),
      up, down);
  };
  const add = () => app.router.go("exercises", {
    program: id, day: dayId, filter: { query: "", group: program.place === "home" ? "home" : "" },
  });
  const remove = async () => {
    if (!(await confirmSheet("Удалить день?", "Его упражнения пропадут из программы. Сделанные тренировки останутся в истории.", "Удалить"))) return;
    change(app, id, (p) => { p.days = p.days.filter((d) => d.id !== dayId); });
    app.router.back();
  };

  const el = h("div", { class: "screen" },
    h("header", { class: "top" }, h("h1", null, "День")),
    titleField(app, "Название дня", day.title, (title) => changeDay(app, id, dayId, (d) => { d.title = title; })),
    day.items.length
      ? h("ol", { class: "day-items" }, day.items.map(row))
      : h("p", { class: "note" }, "Пока пусто. Добавь первое упражнение."),
    day.items.length < MAX_ITEMS
      ? button("Добавить упражнение", add, "primary")
      : h("p", { class: "note" }, `В дне не больше ${MAX_ITEMS} упражнений.`),
    program.days.length > 1 && button("Удалить день", remove, "danger"));
  return { el, nav: "home", back: true };
}

/** Из справочника: ставит упражнение в конец дня и возвращает к нему. */
export function addToDay(app, { program: id, day: dayId }, exId) {
  const day = find(app, id)?.days.find((d) => d.id === dayId);
  if (day?.items.some((i) => i.exercise_id === exId)) {
    toast("Уже есть в этом дне");
    return;
  }
  if (day && day.items.length < MAX_ITEMS) {
    const reps = catalog.isTimed(catalog.exercise(exId)) ? "30-45 сек" : "8-12";
    changeDay(app, id, dayId, (d) => { d.items.push({ exercise_id: exId, sets: 3, reps, rest_sec: 90 }); });
  }
  app.router.back();
}
