// Серия, награды и достижения. Всё считается из тренировок, отдельно ничего не хранится.

import { exercise, isAssisted } from "./catalog.js";
import { bestE1rm, bestReps, historyOf, newRecord, tonnage, weekStart } from "./records.js";

/** Серия живёт, если между тренировками не больше трёх дней отдыха: ежедневно ходить не нужно. */
export const GAP = 4;
const FULL_WEEK = 3;

/** Номер календарного дня: перевод часов на него не влияет. */
export const dayOf = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
export const dateOf = (day) => {
  const d = new Date(day * 86_400_000);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
};
const trainedOn = (workout) => dayOf(new Date(workout.s * 1000));

/** {count, best, last, until, days}: days - день -> какая это тренировка в серии. */
export function streak(workouts, today) {
  const days = new Map();
  let last = null;
  let best = 0;
  for (const day of [...new Set(workouts.map(trainedOn))].sort((a, b) => a - b)) {
    const n = last !== null && day - last <= GAP ? days.get(last) + 1 : 1;
    days.set(day, n);
    best = Math.max(best, n);
    last = day;
  }
  const alive = last !== null && dayOf(today) - last <= GAP;
  return { count: alive ? days.get(last) : 0, best, last, until: alive ? last + GAP : null, days };
}

/** Награды за n-ю тренировку серии. every: {treat, adult}, 0 - выключено. */
export const rewardsAt = (n, every) =>
  ["treat", "adult"].filter((kind) => n > 0 && every[kind] > 0 && n % every[kind] === 0);

/** Ближайшая награда: {left, kinds} или null, если все выключены. */
export function nextReward(count, every) {
  for (let left = 1; left <= Math.max(every.treat, every.adult); left += 1) {
    const kinds = rewardsAt(count + left, every);
    if (kinds.length) return { left, kinds };
  }
  return null;
}

// --- достижения: у каждого пять уровней ---

function countRecords(workouts) {
  const seen = new Map();
  let total = 0;
  for (const workout of workouts) {
    for (const id of new Set(workout.x.map((g) => g[0]))) {
      const sets = workout.x.filter((g) => g[0] === id).flatMap((g) => g[1]);
      const before = seen.get(id) ?? [];
      if (newRecord(sets, before, isAssisted(exercise(id)))) total += 1;
      seen.set(id, [...before, ...sets]);
    }
  }
  return total;
}

function fullWeeks(workouts) {
  const weeks = new Map();
  for (const day of new Set(workouts.map(trainedOn))) {
    const week = dayOf(weekStart(dateOf(day)));
    weeks.set(week, (weeks.get(week) ?? 0) + 1);
  }
  return [...weeks.values()].filter((n) => n >= FULL_WEEK).length;
}

/** Лучшие результаты упражнения по тренировкам: {unit, points: [{time, value}]} или null. */
function series(workouts, id) {
  const history = historyOf(workouts, id);
  for (const [unit, pick] of [
    ["кг", (sets) => bestE1rm(sets)],
    ["раз", (sets) => bestReps(sets, false)?.[1]],
    ["сек", (sets) => bestReps(sets, true)?.[1]],
  ]) {
    const points = history
      .map((e) => ({ time: e.workout.e, value: Math.round((pick(e.sets) ?? 0) * 10) / 10 }))
      .filter((p) => p.value);
    if (points.length > 1) return { unit, points };
  }
  return null;
}

const percent = (from, to) => (to / from - 1) * 100;

/** Как вырос результат в упражнениях: сначала с весом, потом по частоте. */
export function trends(workouts) {
  const counts = new Map();
  for (const w of workouts) for (const id of new Set(w.x.map((g) => g[0]))) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts]
    .filter(([id, n]) => n > 1 && !isAssisted(exercise(id)))
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => ({ id, ...series(workouts, id) }))
    .filter((t) => t.points)
    .map((t) => ({ ...t, change: Math.round(percent(t.points[0].value, t.points.at(-1).value)) }))
    .sort((a, b) => (b.unit === "кг") - (a.unit === "кг"));
}

/** Средний рост: по упражнениям с весом, а если их нет, то по всем. */
export function averageGrowth(list) {
  const weighted = list.filter((t) => t.unit === "кг");
  const used = weighted.length ? weighted : list;
  return { count: used.length, change: Math.round(used.reduce((n, t) => n + t.change, 0) / (used.length || 1)) };
}

function bestGrowth(workouts) {
  const kg = trends(workouts).filter((t) => t.unit === "кг");
  return Math.max(0, ...kg.map((t) => Math.floor(percent(t.points[0].value, Math.max(...t.points.map((p) => p.value))) + 1e-6)));
}

const BADGES = [
  ["visits", "Тренировки", "", [1, 10, 25, 50, 100], (w) => w.length],
  ["streak", "Лучшая серия", "", [3, 6, 12, 24, 48], (w) => streak(w, new Date(0)).best],
  ["weeks", "Недели по 3 тренировки", "", [1, 4, 8, 16, 32], fullWeeks],
  ["records", "Личные рекорды", "", [1, 10, 25, 50, 100], countRecords],
  ["growth", "Рост силы в упражнении", "%", [5, 10, 20, 35, 50], bestGrowth],
  ["tonnage", "Поднято всего", "т", [1, 10, 50, 100, 250], (w) => w.reduce((n, x) => n + tonnage(x), 0) / 1000],
];

/** [{id, title, unit, value, level 0-5, goal|null}] */
export const achievements = (workouts) =>
  BADGES.map(([id, title, unit, tiers, measure]) => {
    const value = measure(workouts);
    const level = tiers.filter((t) => value >= t).length;
    return { id, title, unit, value, level, goal: tiers[level] ?? null };
  });

/** Что принесла последняя тренировка: {count, rewards, badges}. */
export function gains(before, workout, every) {
  const at = new Date(workout.s * 1000);
  const after = [...before, workout].sort((a, b) => a.e - b.e);
  const now = streak(after, at);
  const day = dayOf(at);
  const old = achievements(before);
  return {
    count: now.count,
    // Вторая тренировка за день серию не двигает и награду не повторяет.
    rewards: before.some((w) => trainedOn(w) === day) ? [] : rewardsAt(now.days.get(day), every),
    badges: achievements(after)
      .filter((b, i) => b.level > old[i].level)
      .map(({ id, title, level }) => ({ id, title, level })),
  };
}
