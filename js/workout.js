// Идущая тренировка. Каждое изменение сразу пишется в хранилище.
// {id, p, d, t, s, pos, items: [{ex, planned, sets, reps, rest, note, done: [[вес, повторы, timed, когда]]}]}

import * as catalog from "./catalog.js";
import { gains } from "./activity.js";
import { historyOf, newRecord, tonnage } from "./records.js";

const IDLE_LIMIT = 3600;
const EXTRA = { sets: 3, rest: 90, note: "" };

const unix = () => Math.floor(Date.now() / 1000);

const makeItem = ({ exercise_id: ex, sets, reps, rest_sec: rest, note = "" }) =>
  ({ ex, planned: ex, sets, reps, rest, note, done: [] });

export function nextDay(program, workouts) {
  const last = workouts.findLast((w) => w.p === program.id);
  const index = program.days.findIndex((d) => d.id === last?.d);
  return program.days[(index + 1) % program.days.length];
}

export function start(store, program, day) {
  const now = unix();
  let id = now;
  while (store.used(id)) id += 1;
  const workout = {
    id, p: program.id, d: day.id, t: day.title, s: now, pos: 0, items: day.items.map(makeItem),
  };
  store.setActive(workout);
  if (store.pick()) store.setPick(null);
  return workout;
}

/** Читает тренировку, даёт её изменить и сохраняет. */
export function update(store, change) {
  const workout = store.active();
  if (!workout) return null;
  change(workout);
  store.setActive(workout);
  return workout;
}

export const isTimedItem = (item) => catalog.isTimed(catalog.exercise(item.ex), item.reps);

export const goTo = (store, pos) =>
  update(store, (w) => {
    w.pos = Math.max(0, Math.min(pos, w.items.length - 1));
  });

export const logSet = (store, pos, weight, reps) =>
  update(store, (w) => {
    const item = w.items[pos];
    item.done.push([weight || null, reps, isTimedItem(item) ? 1 : 0, unix()]);
  });

export const editSet = (store, pos, index, weight, reps) =>
  update(store, (w) => {
    const set = w.items[pos].done[index];
    if (set) w.items[pos].done[index] = [weight || null, reps, set[2], set[3]];
  });

export const removeSet = (store, pos, index) =>
  update(store, (w) => {
    w.items[pos].done.splice(index, 1);
  });

export const atHome = (workout) => catalog.program(workout.p)?.place === "home";

/** Замены исходного упражнения плюс оно само, кроме текущего. Дома - только то, что можно сделать дома. */
export function alternatives(item, home = false) {
  const planned = catalog.exercise(item.planned);
  let ids = planned.alternatives;
  if (home) {
    const same = catalog.allExercises()
      .filter((ex) => ex.group === planned.group && ex.id !== planned.id && catalog.isHome(ex));
    const close = same.filter((ex) => ex.target === planned.target);
    ids = [
      ...ids.filter((id) => catalog.isHome(catalog.exercise(id))),
      ...(close.length ? close : same).map((ex) => ex.id),
    ];
  }
  return [...new Set([item.planned, ...ids])].filter((id) => id !== item.ex).slice(0, 5);
}

/** Уже сделанные подходы остаются за прежним упражнением, новое встаёт следом. */
export const swap = (store, pos, exId) =>
  update(store, (w) => {
    const item = w.items[pos];
    const timed = catalog.isTimed(catalog.exercise(exId));
    const reps = timed === isTimedItem(item) ? item.reps : timed ? "30-45 сек" : "8-12";
    if (!item.done.length) {
      Object.assign(item, { ex: exId, reps });
      return;
    }
    const left = Math.max(1, item.sets - item.done.length);
    item.sets = item.done.length;
    w.items.splice(pos + 1, 0, { ...item, ex: exId, reps, sets: left, done: [] });
    w.pos = pos + 1;
  });

export const addExercise = (store, exId) =>
  update(store, (w) => {
    const ex = catalog.exercise(exId);
    let index = w.items.findIndex((i) => i.ex === exId);
    if (index < 0) {
      const reps = catalog.isTimed(ex) ? "30-45 сек" : "8-12";
      w.items.push({ ...EXTRA, ex: exId, planned: exId, reps, done: [] });
      index = w.items.length - 1;
    }
    w.pos = index;
  });

export const lastTime = (workouts, exId) => historyOf(workouts, exId).at(-1) ?? null;

/** Что подставить в степперы: прошлый подход сегодня, иначе такой же из прошлой тренировки. */
export function suggestion(workout, pos, workouts, bar) {
  const item = workout.items[pos];
  const today = workout.items.filter((i) => i.ex === item.ex).flatMap((i) => i.done);
  if (today.length) return { weight: today.at(-1)[0], reps: today.at(-1)[1] };
  const last = lastTime(workouts, item.ex);
  if (last) {
    const set = last.sets[Math.min(item.done.length, last.sets.length - 1)];
    return { weight: set[0], reps: set[1] };
  }
  const ex = catalog.exercise(item.ex);
  return { weight: catalog.isBarbell(ex) ? bar : null, reps: parseInt(item.reps, 10) || 10 };
}

const LONG_BREAK = 21 * 86_400;

/**
 * Что делать с весом сегодня: {kind: "up"|"break"|"harder"|"hold", weight, reps, high} или null.
 * Прибавляем, когда в прошлый раз все плановые подходы дошли до верха диапазона.
 */
export function advice(workout, pos, workouts) {
  const item = workout.items[pos];
  if (isTimedItem(item) || workout.items.some((i) => i.ex === item.ex && i.done.length)) return null;
  const last = lastTime(workouts, item.ex);
  const [low, high = low] = (item.reps.match(/\d+/g) ?? []).map(Number);
  const sets = last?.sets.filter((s) => !s[2]) ?? [];
  if (!sets.length || !low) return null;
  const ex = catalog.exercise(item.ex);
  const assisted = catalog.isAssisted(ex);
  const weights = sets.map((s) => s[0] ?? 0);
  const weight = assisted ? Math.min(...weights) : Math.max(...weights);
  if (unix() - last.workout.e > LONG_BREAK) return { kind: "break", weight, reps: low, high };
  const full = sets.filter((s) => (s[0] ?? 0) === weight && s[1] >= high).length >= item.sets;
  if (!full) return { kind: "hold", weight, reps: low, high };
  if (!weight) return { kind: "harder", weight, reps: low, high };
  // Лёгкие гантели и блоки: 2,5 кг сразу - слишком большой шаг.
  const step = weight < 20 && !catalog.isBarbell(ex) ? 1 : 2.5;
  return { kind: "up", weight: assisted ? Math.max(0, weight - step) : weight + step, reps: low, high };
}

/** Побил ли подход всё, что было до него. Без прошлых тренировок рекордов нет. */
export function isRecord(workout, pos, index, workouts) {
  const item = workout.items[pos];
  const past = historyOf(workouts, item.ex).flatMap((h) => h.sets);
  if (!past.length) return false;
  const earlier = workout.items.slice(0, pos).filter((i) => i.ex === item.ex).flatMap((i) => i.done);
  const before = [...past, ...earlier, ...item.done.slice(0, index)];
  return Boolean(newRecord([item.done[index]], before, catalog.isAssisted(catalog.exercise(item.ex))));
}

export const isComplete = (workout) => workout.items.every((i) => i.done.length >= i.sets);
export const setCount = (workout) => workout.items.reduce((n, i) => n + i.done.length, 0);

/** Нужен ли отдых после подхода: после самого последнего уже нет. */
export function needsRest(workout, pos) {
  const item = workout.items[pos];
  const last = pos === workout.items.length - 1 && item.done.length >= item.sets;
  return item.rest > 0 && !last;
}

/** Закрывает тренировку. null - подходов не было и сохранять нечего. */
export function finish(store) {
  const active = store.active();
  if (!active) return null;
  const times = active.items.flatMap((i) => i.done.map((s) => s[3]));
  if (!times.length) {
    store.setActive(null);
    return null;
  }
  const lastSet = Math.max(...times);
  const now = unix();
  const end = now - lastSet > IDLE_LIMIT ? lastSet : now;
  const groups = active.items
    .filter((i) => i.done.length)
    .map((i) => [i.ex, i.done.map((s) => s.slice(0, 3))]);
  const workout = { v: 1, id: active.id, p: active.p, d: active.d, t: active.t, s: active.s, e: end, x: groups };

  // Рекорды считаем до сохранения: в истории пока нет этой тренировки.
  const history = store.workouts().filter((w) => w.id !== active.id);
  const records = [...new Set(groups.map((g) => g[0]))].flatMap((exId) => {
    const current = groups.filter((g) => g[0] === exId).flatMap((g) => g[1]);
    const before = historyOf(history, exId).flatMap((h) => h.sets);
    const record = newRecord(current, before, catalog.isAssisted(catalog.exercise(exId)));
    return record ? [{ exId, ...record }] : [];
  });

  const { treat, adult } = store.profile();
  const gained = gains(history, workout, { treat, adult });

  store.saveWorkout(workout);
  store.setActive(null);
  return {
    title: workout.t,
    minutes: Math.max(1, Math.round((end - workout.s) / 60)),
    sets: times.length,
    tonnage: tonnage(workout),
    records,
    ...gained,
  };
}
