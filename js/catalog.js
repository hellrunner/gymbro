// Каталог упражнений и программы. Данные - копия из hlrn_gym/data.

export const GROUPS = {
  legs: "Ноги", glutes: "Ягодицы", back: "Спина", chest: "Грудь",
  shoulders: "Плечи", arms: "Руки", core: "Пресс и кор", cardio: "Кардио",
};
export const AUDIENCES = { male: "Мужская", female: "Женская" };
export const CREDIT = "© Gym visual";

const MEDIA =
  "https://raw.githubusercontent.com/hasaneyldrm/exercises-dataset/7455efae41b330c265e7cd4b78dfa848e7ce5ebd/";
const ASSISTED = new Set(["0009", "0017", "0019"]); // гравитрон: вес - это противовес
const BODYWEIGHT = new Set(["вес тела", "турник", "брусья", "скамья", "скакалка", "гриф в стойке", "ролик"]);
// Домашний набор: гантели, турник, свой вес. Кроме того, что без скамьи или тумбы не сделать.
const HOME = new Set(["гантели", "гантель", "вес тела", "турник"]);
const NEEDS_BENCH = new Set(["0308", "0314", "0318", "0319", "0327", "0431", "0489"]);
const TIMED = new Set(["2135", "0705"]);

let exercises = [];
let programs = [];
let own = []; // свои программы из хранилища
const byId = new Map();

export async function loadCatalog() {
  const read = async (name) => {
    const response = await fetch(new URL(`../data/${name}.json`, import.meta.url));
    if (!response.ok) throw new Error(`${name}: ${response.status}`);
    return response.json();
  };
  [exercises, programs] = await Promise.all([read("exercises"), read("programs")]);
  exercises.forEach((ex) => byId.set(ex.id, ex));
}

export const allExercises = () => exercises;

/** Упражнение могли убрать из каталога, а история и тренировка остались. */
export const exercise = (id) =>
  byId.get(id) ?? {
    id, name: `Упражнение ${id}`, name_en: "", group: "", equipment: "", target: "",
    secondary: [], steps: [], gif: "", form_profile: "generic", alternatives: [],
  };

export const programsFor = (audience, place = "gym") =>
  programs.filter((p) => p.audience === audience && (p.place ?? "gym") === place);
export const program = (id) => programs.find((p) => p.id === id) ?? own.find((p) => p.id === id) ?? null;

/** Пустые дни не тренируют, а программу без упражнений не выбрать. */
export function setOwn(list) {
  own = list.map((p) => ({ ...p, days: p.days.filter((d) => d.items.length) })).filter((p) => p.days.length);
}
export const ownPrograms = () => own;

export const gifUrl = (ex) => (ex.gif ? MEDIA + ex.gif : "");
export const thumbUrl = (ex) =>
  ex.gif ? MEDIA + ex.gif.replace(/^videos\//, "images/").replace(/\.gif$/, ".jpg") : "";

export const isHome = (ex) => HOME.has(ex.equipment) && !NEEDS_BENCH.has(ex.id);
export const isBarbell = (ex) => ex.equipment === "штанга";
export const isAssisted = (ex) => ASSISTED.has(ex.id);
export const isBodyweight = (ex) => BODYWEIGHT.has(ex.equipment);
export const isTimed = (ex, plan = "") =>
  /сек|мин/i.test(plan) || (!plan && (TIMED.has(ex.id) || ex.group === "cardio"));

const normalize = (text) =>
  (text.toLowerCase().replaceAll("ё", "е").match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");

/** Все слова запроса должны найтись в названии, мышце или снаряде; названия - первыми. */
export function search(query, list = exercises) {
  const phrase = normalize(query);
  if (!phrase) return list;
  const words = phrase.split(" ");
  const found = [];
  list.forEach((ex, order) => {
    const names = [normalize(ex.name), normalize(ex.name_en)];
    const extra = normalize(`${ex.target} ${ex.equipment} ${GROUPS[ex.group] ?? ""}`);
    const wide = `${extra} ${normalize(ex.secondary.join(" "))}`;
    const has = (text) => words.every((w) => text.includes(w));
    let rank;
    if (names.some((n) => n.startsWith(phrase))) rank = 0;
    else if (has(names.join(" "))) rank = 1;
    else if (has(`${names.join(" ")} ${extra}`)) rank = 2;
    else if (has(`${names.join(" ")} ${wide}`)) rank = 3; // помогающие мышцы - в конце
    else return;
    found.push({ rank, order, ex });
  });
  return found.sort((a, b) => a.rank - b.rank || a.order - b.order).map((f) => f.ex);
}
