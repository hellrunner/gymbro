// Рекорды и статистика. Правила те же, что в hlrn_gym/bot/logic.py.
// Подход - массив [вес|null, повторы или секунды, по времени 0|1].

import { isAssisted, exercise } from "./catalog.js";

/** Оценка повторного максимума, только до 12 повторов. */
export function epley(weight, reps) {
  if (!(reps > 0 && reps <= 12)) return null;
  return reps === 1 ? weight : weight * (1 + reps / 30);
}

const max = (list, score) =>
  list.reduce((best, item) => (best === null || score(item, best) > 0 ? item : best), null);

export const bestWeighted = (sets) =>
  max(sets.filter((s) => s[0] && !s[2]), (a, b) => a[0] - b[0] || a[1] - b[1]);

export const bestE1rm = (sets) =>
  max(sets.filter((s) => s[0] && !s[2]).map((s) => epley(s[0], s[1])).filter((v) => v !== null), (a, b) => a - b);

/** Лучший подход без веса или самый долгий по времени. */
export const bestReps = (sets, timed) =>
  max(sets.filter((s) => Boolean(s[2]) === timed && (timed || !s[0])), (a, b) => a[1] - b[1]);

/** {kind: "weight"|"e1rm"|"reps", set|value} или null. Без истории рекордов нет. */
export function newRecord(current, history, assisted = false) {
  if (!history.length) return null;
  if (!assisted) {
    const [now, old] = [bestWeighted(current), bestWeighted(history)];
    if (now && old && now[0] > old[0]) return { kind: "weight", set: now };
    const [value, before] = [bestE1rm(current), bestE1rm(history)];
    if (value && before && value > before + 0.01) return { kind: "e1rm", value };
  }
  for (const timed of [false, true]) {
    const [now, old] = [bestReps(current, timed), bestReps(history, timed)];
    if (now && old && now[1] > old[1]) return { kind: "reps", set: now };
  }
  return null;
}

/** Тренировки с этим упражнением, старые первыми: [{workout, sets}]. */
export function historyOf(workouts, exId) {
  return workouts
    .map((workout) => ({ workout, sets: workout.x.filter((g) => g[0] === exId).flatMap((g) => g[1]) }))
    .filter((entry) => entry.sets.length);
}

export const setsOf = (workout) => workout.x.flatMap((g) => g[1]);

export const tonnage = (workout) =>
  workout.x
    .filter(([exId]) => !isAssisted(exercise(exId)))
    .flatMap((g) => g[1])
    .reduce((sum, [weight, reps, timed]) => sum + (weight && !timed ? weight * reps : 0), 0);

/** Понедельник недели, в которую попадает дата. */
export function weekStart(date) {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return day;
}

/** Подходы на каждую группу мышц за последние 7 дней: [[группа, подходы]]. Кардио не считаем. */
export function muscleSets(workouts, now, groups) {
  const since = now / 1000 - 7 * 86_400;
  const counts = new Map(groups.filter((g) => g !== "cardio").map((g) => [g, 0]));
  for (const [exId, sets] of workouts.filter((w) => w.s > since).flatMap((w) => w.x)) {
    const { group } = exercise(exId);
    if (counts.has(group)) counts.set(group, counts.get(group) + sets.length);
  }
  return [...counts];
}

/** Объём по неделям, последняя - текущая. */
export function weeklyVolume(workouts, today, weeks = 8) {
  const first = weekStart(today);
  return Array.from({ length: weeks }, (_, i) => {
    const start = new Date(first);
    start.setDate(start.getDate() - 7 * (weeks - 1 - i));
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    const inside = workouts.filter((w) => w.s * 1000 >= start && w.s * 1000 < end);
    return {
      start,
      count: inside.length,
      sets: inside.reduce((n, w) => n + setsOf(w).length, 0),
      tonnage: inside.reduce((n, w) => n + tonnage(w), 0),
    };
  });
}
