// «Банка желаний»: вся логика без DOM. Функции не меняют переданную банку, а возвращают новую.
// jar: {items: [{id, text, kind, from: "me"|"her", state: "in"|"open"|"done", sent, at}], used: ["день:вид"]}

import { dayOf, rewardsAt, streak } from "./activity.js";
import { MAX_CODE, pack, unpack } from "./partner.js";

export const MAX_WISHES = 60; // желаний в банке: всё, что ещё не исполнено
export const MAX_TEXT = 100;
const MAX_BYTES = 220; // чтобы любое желание влезло в одну ссылку
const KEEP_DONE = 20;
const KEEP_USED = 30; // дней
const WINDOW = 7; // сколько дней награду можно потратить
const NAME = 24;
const ROW = "\x1e";
const FIELD = "\x1f";
const KINDS = { treat: "t", adult: "a" };
const STATES = { in: "i", open: "o", done: "d" };
const flip = (map) => Object.fromEntries(Object.entries(map).map(([k, v]) => [v, k]));
const KIND_OF = flip(KINDS);

export const cleanText = (text) => String(text ?? "").replace(/[|\s\p{Cc}]+/gu, " ").trim();

export const textProblem = (text) => {
  const value = cleanText(text);
  if (!value) return "Напиши желание.";
  if ([...value].length > MAX_TEXT || new TextEncoder().encode(value).length > MAX_BYTES) return "Слишком длинно, сократи.";
  return "";
};

export const waiting = (jar, kind) => jar.items.filter((i) => i.state === "in" && (!kind || i.kind === kind));
export const unsent = (jar) => jar.items.filter((i) => i.from === "me" && i.state === "in" && !i.sent);
const full = (items) => items.filter((i) => i.state !== "done").length >= MAX_WISHES;

/** Убирает старое: лишние исполненные и давние отметки о наградах. */
function tidy({ items, used }, now) {
  const done = items.filter((i) => i.state === "done");
  const drop = new Set(done.slice(0, Math.max(0, done.length - KEEP_DONE)));
  const since = dayOf(new Date(now)) - KEEP_USED;
  return { items: items.filter((i) => !drop.has(i)), used: used.filter((u) => Number(u.split(":")[0]) > since) };
}

/** Заслуженные за неделю и ещё не потраченные награды: [{kind, day}], старые первыми. */
export function available(workouts, rewards, jar, now = Date.now()) {
  const today = dayOf(new Date(now));
  return [...streak(workouts, new Date(now)).days]
    .filter(([day]) => day > today - WINDOW && day <= today)
    .flatMap(([day, n]) => rewardsAt(n, rewards).map((kind) => ({ kind, day })))
    .filter(({ kind, day }) => !jar.used.includes(`${day}:${kind}`));
}

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const newId = (random) => Array.from({ length: 6 }, () => ALPHABET[Math.floor(random() * ALPHABET.length)]).join("");

/** Новое своё желание или null, если текст не годится или банка полна. */
export function add(jar, { text, kind }, now = Date.now(), random = Math.random) {
  if (textProblem(text) || !KINDS[kind] || full(jar.items)) return null;
  let id = newId(random);
  while (jar.items.some((i) => i.id === id)) id = newId(Math.random);
  const item = { id, text: cleanText(text), kind, from: "me", state: "in", sent: false, at: now };
  return tidy({ ...jar, items: [...jar.items, item] }, now);
}

const change = (jar, id, patch) => ({ ...jar, items: jar.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) });

/** Изменить можно только своё и ещё не отправленное. */
export function edit(jar, id, { text, kind }) {
  const item = jar.items.find((i) => i.id === id);
  if (item?.from !== "me" || item.state !== "in" || item.sent || textProblem(text) || !KINDS[kind]) return null;
  return change(jar, id, { text: cleanText(text), kind });
}

export const remove = (jar, id) => ({ ...jar, items: jar.items.filter((i) => i.id !== id || i.from !== "me") });

export const dropHer = (jar) => ({ ...jar, items: jar.items.filter((i) => i.from !== "her") });

export function draw(jar, kind, random = Math.random) {
  const list = waiting(jar, kind);
  return list[Math.floor(random() * list.length)] ?? null;
}

/** Тратит награду на желание. null - уже нельзя. */
export function open(jar, wish, reward, now = Date.now()) {
  const key = `${reward.day}:${reward.kind}`;
  const item = waiting(jar, reward.kind).find((i) => i.id === wish.id);
  if (!item || jar.used.includes(key)) return null;
  return tidy({ ...change(jar, item.id, { state: "open" }), used: [...jar.used, key] }, now);
}

/** Исполненное уходит в конец: так последние 20 - это последние исполненные. */
function finish(items, id) {
  const item = items.find((i) => i.id === id);
  return [...items.filter((i) => i !== item), { ...item, state: "done" }];
}

export function complete(jar, id, now = Date.now()) {
  return jar.items.some((i) => i.id === id && i.state === "open") ? tidy({ ...jar, items: finish(jar.items, id) }, now) : jar;
}

/** back - когда вернули: старая ссылка «открыто» его уже не откроет. */
export const putBack = (jar, id, now = Date.now()) =>
  jar.items.some((i) => i.id === id && i.state === "open") ? change(jar, id, { state: "in", back: now }) : jar;

export const markSent = (jar, ids) =>
  ({ ...jar, items: jar.items.map((i) => (i.from === "me" && ids.includes(i.id) ? { ...i, sent: true } : i)) });

// --- обмен: 3|uid|имя|время|список или 3|uid|имя|время|тексты видны обоим 0/1|список ---

/** Что уйдёт с кнопкой «Отправить желания»: новые, затем исполненные (свежие первыми). */
export const outgoing = (jar) => [...unsent(jar), ...jar.items.filter((i) => i.state === "done").reverse()];

/** Кладёт в ссылку, сколько влезет. ids - какие записи вошли. */
export function encodeWishes({ uid, name, at, entries, shown = null }) {
  const letters = [...String(name ?? "").replace(/[|\p{Cc}]/gu, "").trim()].slice(0, NAME).join("");
  const head = ["3", uid, letters, Math.round(at / 1000).toString(36), ...(shown === null ? [] : [shown ? 1 : 0]), ""].join("|");
  const rows = [];
  const ids = [];
  let code = pack(head);
  for (const item of entries) {
    const row = [item.id, KINDS[item.kind], STATES[item.state]];
    if (item.state === "in") row.push(cleanText(item.text));
    const longer = pack(head + [...rows, row.join(FIELD)].join(ROW));
    if (longer.length > MAX_CODE) continue;
    rows.push(row.join(FIELD));
    ids.push(item.id);
    code = longer;
  }
  return { code, ids };
}

/** Желания из кода или null. Ссылку мог собрать кто угодно, поэтому проверяем каждое поле. */
export function decodeWishes(code) {
  if (typeof code !== "string" || code.length > MAX_CODE || !/^[A-Za-z0-9_-]+$/.test(code)) return null;
  let parts;
  try {
    parts = unpack(code).split("|");
  } catch {
    return null;
  }
  const flag = parts.length === 6 ? parts.splice(4, 1)[0] : null; // настройка администратора
  const [version, uid, name, time, list] = parts;
  if (flag !== null && flag !== "0" && flag !== "1") return null;
  if (version !== "3" || parts.length !== 5 || !/^\d{1,20}$/.test(uid) || !/^[0-9a-z]{1,8}$/.test(time)) return null;
  if (!list && flag === null) return null;
  const at = parseInt(time, 36) * 1000;
  const rows = list ? list.split(ROW) : [];
  if (at > Date.now() + 86_400_000 || rows.length > MAX_WISHES) return null;
  const seen = new Set();
  const wishes = [];
  for (const row of rows) {
    const fields = row.split(FIELD);
    const [id, kind, state, text] = fields;
    if (!/^[a-z0-9]{6}$/.test(id) || seen.has(id) || !["t", "a"].includes(kind) || !["i", "o", "d"].includes(state)) return null;
    if (fields.length !== (state === "i" ? 4 : 3)) return null;
    if (state === "i" && (textProblem(text) || cleanText(text) !== text)) return null;
    seen.add(id);
    wishes.push({ id, kind: KIND_OF[kind], state, ...(state === "i" && { text }) });
  }
  const who = [...name.replace(/\p{Cc}/gu, "").trim()].slice(0, NAME).join("") || "Партнёр";
  return { uid, at, name: who, shown: flag === null ? null : flag === "1", list: wishes };
}

/** Добавляет новые желания партнёра и двигает состояния известных. Назад в банку ничего не возвращает. */
export function merge(jar, decoded, now = Date.now()) {
  let { items } = jar;
  let added = 0;
  let opened = 0;
  let done = 0;
  for (const wish of decoded.list) {
    const item = items.find((i) => i.id === wish.id);
    if (!item) {
      if (wish.state !== "i" || full(items)) continue;
      items = [...items, { id: wish.id, text: wish.text, kind: wish.kind, from: "her", state: "in", sent: true, at: decoded.at }];
      added += 1;
    } else if (wish.state === "o" && item.state === "in" && decoded.at > (item.back ?? 0)) {
      items = items.map((i) => (i === item ? { ...i, state: "open" } : i));
      opened += 1;
    } else if (wish.state === "d" && item.state !== "done") {
      items = finish(items, item.id);
      done += 1;
    }
  }
  return { jar: tidy({ ...jar, items }, now), added, opened, done };
}
