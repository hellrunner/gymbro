// Обмен с партнёром без сервера: сводка тренировок лежит прямо в ссылке, которую шлют в Telegram.
// В сводке нет веса тела, отдельных подходов и видео.

import { achievements, averageGrowth, dayOf, rewardsAt, streak, trends } from "./activity.js";
import * as catalog from "./catalog.js";
import { setsOf, tonnage } from "./records.js";
import { nextDay } from "./workout.js";

const BOT = "https://t.me/hlrn_GymBro_bot?startapp=";
export const MAX_CODE = 500; // Telegram принимает параметр до 512 знаков
const KEEP_DAYS = 120;
const KEEP_NEWS = 6;
const GROWTH_DAYS = 90;
const NAME = 24;

const clean = (text) => String(text ?? "").replace(/[|\p{Cc}]/gu, "").trim();
const b36 = (n) => Math.max(0, Math.round(n)).toString(36);
const from36 = (text) => (/^[0-9a-z]{1,8}$/.test(text) ? parseInt(text, 36) : NaN);

export function pack(text) {
  const bytes = new TextEncoder().encode(text);
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function unpack(code) {
  const binary = atob(code.replaceAll("-", "+").replaceAll("_", "/"));
  return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

/** Тренировки по дням: [[день, программа, день программы, подходы, кг]], старые первыми. */
export function daysOf(workouts) {
  const days = new Map();
  for (const w of workouts) {
    const day = dayOf(new Date(w.s * 1000));
    const [, , , sets, kg] = days.get(day) ?? [0, 0, 0, 0, 0];
    days.set(day, [day, w.p, w.d, sets + setsOf(w).length, kg + tonnage(w)]);
  }
  return [...days.values()].sort((a, b) => a[0] - b[0]);
}

export const trainingTitle = (programId, dayId) =>
  catalog.program(programId)?.days.find((d) => d.id === dayId)?.title ?? "Тренировка";

/** Мои данные в том же виде, в каком приходят данные партнёра. */
export function mine(store, now = Date.now()) {
  const workouts = store.workouts();
  const { programId, treat, adult } = store.profile();
  const program = catalog.program(programId);
  const pick = store.pick();
  const recent = workouts.filter((w) => w.s * 1000 > now - GROWTH_DAYS * 86_400_000);
  const list = trends(recent);
  return {
    program: programId,
    growth: list.length ? averageGrowth(list).change : null,
    levels: achievements(workouts).map((a) => a.level),
    treat, adult,
    next: pick?.day ?? (program ? nextDay(program, workouts).id : ""),
    days: daysOf(workouts),
  };
}

/** Код для ссылки. suggest - {program, day}: какую тренировку предлагаю партнёру. */
export function encode({ uid, name, at, data, suggest }) {
  const today = dayOf(new Date(at));
  const letters = [...clean(name)].slice(0, NAME).join("");
  const head = [
    "1", clean(uid), letters, b36(at / 1000), data.program ?? "", data.growth ?? "",
    data.levels.join(""), `${data.treat}.${data.adult}`, data.next,
    suggest ? `${suggest.program}.${suggest.day}` : "",
  ].join("|");
  const rows = data.days.slice().reverse().map(([day, program, id, sets, kg]) =>
    [b36(today - day), program === data.program ? id : "", b36(sets), b36(kg / 10)].join("."));
  let code = pack(`${head}|`);
  for (let n = 1; n <= rows.length; n += 1) {
    const longer = pack(`${head}|${rows.slice(0, n).join(";")}`);
    if (longer.length > MAX_CODE) break;
    code = longer;
  }
  return code;
}

export const link = (code) => BOT + code;

/** Находит код в ссылке или во всём пересланном сообщении. */
export const findCode = (text) =>
  /startapp=([A-Za-z0-9_-]+)/.exec(text)?.[1] ?? /^\s*([A-Za-z0-9_-]{20,})\s*$/.exec(text)?.[1] ?? "";

/** Сводка из кода или null. Ссылку мог собрать кто угодно, поэтому проверяем каждое поле. */
export function decode(code) {
  let parts;
  try {
    parts = unpack(code).split("|");
  } catch {
    return null;
  }
  const [version, uid, name, time, program, growth, levels, rules, next, offer, list] = parts;
  const at = from36(time) * 1000;
  const every = /^(\d{1,2})\.(\d{1,2})$/.exec(rules);
  if (version !== "1" || parts.length !== 11 || !/^\d{1,20}$/.test(uid) || !every) return null;
  if (!Number.isFinite(at) || at > Date.now() + 86_400_000 || !/^[0-5]{6}$/.test(levels)) return null;
  const known = catalog.program(program)?.id ?? null;
  const today = dayOf(new Date(at));
  const days = list.split(";").filter(Boolean).map((row) => {
    const [ago, id, sets, tens] = row.split(".");
    return [today - from36(ago), id ? known : null, id, from36(sets), from36(tens ?? "") * 10];
  }).filter((d) => [d[0], d[3], d[4]].every(Number.isFinite)).reverse();
  const [offerProgram, offerDay] = offer.split(".");
  return {
    uid, at, days, next,
    name: [...clean(name)].slice(0, NAME).join("") || "Партнёр",
    program: known,
    growth: /^-?\d{1,4}$/.test(growth) ? Number(growth) : null,
    levels: [...levels].map(Number),
    treat: Number(every[1]), adult: Number(every[2]),
    suggest: offerDay && catalog.program(offerProgram)?.days.some((d) => d.id === offerDay)
      ? { program: offerProgram, day: offerDay } : null,
  };
}

// --- тренировка вдвоём: подходы партнёра с моего телефона ---

const packSet = ([weight, reps, timed]) => `${weight ? b36(weight * 100) : ""}.${b36(reps)}${timed ? "!" : ""}`;

/** Код с подходами партнёра и моей строкой для общего календаря. mine - [день, программа, день программы, подходы, кг]. */
export function encodeWorkout({ uid, name, at, workout, mine: row }) {
  const known = trainingTitle(workout.p, workout.d) === workout.t && !workout.p.startsWith("c_");
  const list = workout.x.map(([id, sets]) => {
    const runs = [];
    for (const set of sets.map(packSet)) {
      if (runs.at(-1)?.[0] === set) runs.at(-1)[1] += 1;
      else runs.push([set, 1]);
    }
    return `${id}:${runs.map(([set, n]) => (n > 1 ? `${set}*${n}` : set)).join(",")}`;
  }).join(";");
  return pack([
    "2", clean(uid), [...clean(name)].slice(0, NAME).join(""), b36(at / 1000),
    workout.p, workout.d, known ? "" : [...clean(workout.t)].slice(0, NAME).join(""),
    b36(workout.s), b36(workout.e - workout.s), row ? `${b36(row[3])}.${b36(row[4] / 10)}` : "", list,
  ].join("|"));
}

/** Тренировка из кода или null. Проверяем всё: ссылку мог собрать кто угодно. */
export function decodeWorkout(code) {
  let parts;
  try {
    parts = unpack(code).split("|");
  } catch {
    return null;
  }
  const [version, uid, name, time, p, d, title, start, length, row, list] = parts;
  if (version !== "2" || parts.length !== 11 || !/^\d{1,20}$/.test(uid)) return null;
  if (!/^[\w-]{1,20}$/.test(p) || !/^[\w-]{1,20}$/.test(d)) return null;
  const at = from36(time) * 1000;
  const s = from36(start);
  const seconds = from36(length);
  const limit = Date.now() / 1000 + 86_400;
  if (!(at <= limit * 1000) || !(s > 1_600_000_000 && s <= limit) || !(seconds <= 86_400)) return null;
  const x = [];
  for (const group of list.split(";")) {
    const [id, text = ""] = group.split(":");
    if (!catalog.exercise(id).group) return null;
    const sets = [];
    for (const run of text.split(",")) {
      const [, weight, reps, timed, times] = /^([0-9a-z]*)\.([0-9a-z]+)(!?)(?:\*(\d{1,2}))?$/.exec(run) ?? [];
      const set = [weight ? from36(weight) / 100 : null, from36(reps ?? ""), timed ? 1 : 0];
      if (!(set[0] <= 1000) || !(set[1] > 0 && set[1] <= 7200)) return null;
      for (let i = 0; i < Number(times ?? 1); i += 1) sets.push([...set]);
    }
    if (!sets.length || sets.length > 50) return null;
    x.push([id, sets]);
  }
  if (x.length > 40) return null;
  const [sets, tens] = row.split(".").map(from36);
  return {
    uid, at, name: [...clean(name)].slice(0, NAME).join("") || "Партнёр",
    workout: { v: 1, p, d, t: title || trainingTitle(p, d), s, e: s + seconds, x },
    mine: sets > 0 && tens >= 0 ? [dayOf(new Date(s * 1000)), catalog.program(p)?.id ?? null, d, sets, tens * 10] : null,
  };
}

/** Дописывает день, если его ещё нет: были вместе, новость не нужна. */
export function addDay(data, day) {
  if (data.days.some((d) => d[0] === day[0])) return data;
  return { ...data, days: [...data.days, day].sort((a, b) => a[0] - b[0]) };
}

/** Серия по дням: те же правила, что у своих тренировок. */
export function daysStreak(days, today = new Date()) {
  return streak(days.map(([day]) => ({ s: day * 86_400 + 43_200 + new Date().getTimezoneOffset() * 60 })), today);
}

const REWARD = { treat: "сладкое", adult: "18+" };
export const rewardWords = (kinds) => kinds.map((k) => REWARD[k]).join(" и ");

/** Новая запись о партнёре: дни копятся, а новости - это разница с прошлой сводкой. */
export function merge(old, { suggest: _, ...fresh }, keep = []) {
  // Дня нет в свежей сводке, хотя она его захватывает, - партнёр удалил тренировку. keep - дни, записанные у меня.
  const from = fresh.days[0]?.[0] ?? 0;
  const here = new Set([...keep, ...fresh.days.map((d) => d[0])]);
  const days = new Map((old?.days ?? []).filter((d) => d[0] < from || here.has(d[0])).map((d) => [d[0], d]));
  const seen = new Set(days.keys());
  fresh.days.forEach((d) => {
    // Тренировку вдвоём партнёр мог сделать по моей программе: её название знаю только я.
    const was = days.get(d[0]);
    days.set(d[0], d[1] || !was ? d : [d[0], was[1], was[2], d[3], d[4]]);
  });
  const all = [...days.values()].sort((a, b) => a[0] - b[0]).slice(-KEEP_DAYS);
  const news = [];
  if (old) {
    const state = daysStreak(all);
    for (const [day, program, id] of all.filter((d) => !seen.has(d[0]))) {
      news.push([day, "done", trainingTitle(program, id)]);
      const kinds = rewardsAt(state.days.get(day), fresh);
      if (kinds.length) news.push([day, kinds.includes("adult") ? "adult" : "treat", `Награда: ${rewardWords(kinds)}`]);
    }
    const today = dayOf(new Date(fresh.at));
    achievements([]).forEach((a, i) => {
      if (fresh.levels[i] > (old.levels[i] ?? 0)) {
        news.push([today, "badge", `Достижение «${a.title}», уровень ${fresh.levels[i]}`]);
      }
    });
  }
  return { ...fresh, days: all, sent: old?.sent ?? 0, news: [...news.reverse(), ...(old?.news ?? [])].slice(0, KEEP_NEWS) };
}
