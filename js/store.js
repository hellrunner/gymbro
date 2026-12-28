// Данные: сначала localStorage (мгновенно), затем CloudStorage в очереди с повторами.
//
// Каждое значение - JSON с полем updated: при слиянии побеждает более свежее.
// Удалённая тренировка остаётся меткой {del: 1}, чтобы другое устройство её не воскресило.
// Ключ wipe помнит время полного удаления: всё, что старше, выбрасывается.

export const LIMIT = 4096;
const WIPE = "wipe";
const DIRTY = "~dirty";
const CHUNK = /^(.+)__(\d+)$/;
const DATA_KEY = /^(profile|active|fav|weight|partner|pick|duo|jar|admin|wipe|c_\d+|w_\d+|p_\d+|f_[A-Za-z0-9-]+)$/;
const BATCH = 50;
const MAX_DELAY = 60_000;

const parse = (text) => {
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" && typeof value.updated === "number" ? value : null;
  } catch {
    return null;
  }
};

const isWorkout = (v) =>
  v && typeof v.s === "number" && typeof v.e === "number" && Array.isArray(v.x) &&
  v.x.every((g) => Array.isArray(g) && typeof g[0] === "string" && Array.isArray(g[1]) &&
    g[1].every((s) => Array.isArray(s) && typeof s[1] === "number"));

const isProgram = (v) =>
  v && typeof v.title === "string" && (v.place === "gym" || v.place === "home") && Array.isArray(v.days) &&
  v.days.every((d) => typeof d?.id === "string" && typeof d.title === "string" && Array.isArray(d.items) &&
    d.items.every((i) => typeof i?.exercise_id === "string" && Number.isInteger(i.sets) &&
      typeof i.reps === "string" && typeof i.rest_sec === "number"));

/** Значение целое и нужной формы. Битое пропускаем, а не падаем на нём. */
function valid(key, value) {
  if (!value) return false;
  if (/^[wp]_/.test(key)) return value.del === 1 || isWorkout(value);
  if (key.startsWith("c_")) return value.del === 1 || isProgram(value);
  if (key === "active") return value.w === null || Array.isArray(value.w?.items);
  if (key === "duo") return value.w === null || Array.isArray(value.w?.her?.items);
  if (key === "fav") return Array.isArray(value.ids);
  if (key === "weight") {
    return Array.isArray(value.items) &&
      value.items.every((i) => Array.isArray(i) && Number.isInteger(i[0]) && typeof i[1] === "number");
  }
  if (key === "partner") return value.w === null || (Array.isArray(value.w?.days) && Array.isArray(value.w.levels) && Array.isArray(value.w.news));
  if (key === "jar") {
    return Array.isArray(value.items) && Array.isArray(value.used) && value.used.every((u) => typeof u === "string") &&
      value.items.every((i) => typeof i?.id === "string" && typeof i.text === "string");
  }
  if (key.startsWith("f_")) return Array.isArray(value.items);
  return true;
}

/** Режет строку на части под лимит CloudStorage. */
export function split(key, text) {
  if (text.length <= LIMIT) return [[key, text]];
  const parts = [];
  for (let i = 0; i < text.length; i += LIMIT) parts.push(text.slice(i, i + LIMIT));
  const head = JSON.stringify({ chunks: parts.length, length: text.length });
  return [...parts.map((part, i) => [`${key}__${i}`, part]), [key, head]];
}

export function join(key, raw) {
  const text = raw[key];
  if (!text?.startsWith('{"chunks":')) return text;
  try {
    const head = JSON.parse(text);
    let full = "";
    for (let i = 0; i < head.chunks; i += 1) full += raw[`${key}__${i}`] ?? "";
    return full.length === head.length ? full : null;
  } catch {
    return null;
  }
}

function safeStorage(storage) {
  const memory = new Map();
  return {
    get: (k) => {
      if (memory.has(k)) return memory.get(k);
      try { return storage.getItem(k); } catch { return null; }
    },
    set: (k, v) => {
      try { storage.setItem(k, v); memory.delete(k); } catch { memory.set(k, v); }
    },
    remove: (k) => {
      memory.delete(k);
      try { storage.removeItem(k); } catch { /* хранилище недоступно */ }
    },
    keys: () => {
      let stored = [];
      try { stored = Object.keys(storage); } catch { /* недоступно */ }
      return [...new Set([...stored, ...memory.keys()])];
    },
  };
}

export function createStore({ storage, prefix = "gym:", now = () => Date.now(), retryMs = 1000 } = {}) {
  const local = safeStorage(storage);
  const listeners = new Set();
  let cloud = null;
  let remoteKeys = new Set();
  let flushing = null;
  let timer = null;
  let delay = retryMs;
  let merged = false;
  let failed = false;

  const raw = (key) => local.get(prefix + key);
  const read = (key) => {
    const value = parse(raw(key));
    return valid(key, value) ? value : null;
  };
  const dataKeys = () =>
    local.keys().filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length))
      .filter((k) => DATA_KEY.test(k));

  const dirty = () => {
    try { return new Set(JSON.parse(raw(DIRTY)) ?? []); } catch { return new Set(); }
  };
  const saveDirty = (set) => local.set(prefix + DIRTY, JSON.stringify([...set]));
  const emit = (reason = "write") => listeners.forEach((fn) => fn(reason));

  function mark(...keys) {
    const set = dirty();
    keys.forEach((k) => set.add(k));
    saveDirty(set);
    schedule(0);
  }

  function stamp(key) {
    // Новая запись всегда свежее прежней, даже если часы устройств расходятся.
    return Math.max(now(), (read(key)?.updated ?? 0) + 1, (read(WIPE)?.updated ?? 0) + 1);
  }

  function write(key, value) {
    local.set(prefix + key, JSON.stringify({ ...value, updated: stamp(key) }));
    mark(key);
    emit();
  }

  function schedule(ms) {
    if (!cloud) return;
    clearTimeout(timer);
    timer = setTimeout(() => flush(), ms);
  }

  async function push(key) {
    const text = raw(key);
    const entries = text === null ? [] : split(key, text);
    for (const [k, v] of entries) {
      await cloud.setItem(k, v);
      remoteKeys.add(k);
    }
    const keep = new Set(entries.map(([k]) => k));
    const stale = [...remoteKeys].filter(
      (k) => !keep.has(k) && (k === key || CHUNK.exec(k)?.[1] === key),
    );
    for (const k of stale) {
      await cloud.removeItem(k);
      remoteKeys.delete(k);
    }
    return text;
  }

  async function drain() {
    // Сначала облако читаем, иначе свежая пустая запись затёрла бы чужую.
    if (!merged) await mergeNow();
    for (const key of dirty()) {
      const sent = await push(key);
      // Пока отправляли, значение могло измениться: тогда ключ остаётся в очереди.
      if (raw(key) === sent) {
        const set = dirty();
        set.delete(key);
        saveDirty(set);
      }
    }
  }

  function flush() {
    if (!cloud) return Promise.resolve();
    flushing ??= drain()
      .then(() => {
        delay = retryMs;
        failed = false;
        if (dirty().size) schedule(0);
      })
      .catch(() => {
        failed = true;
        schedule(delay);
        delay = Math.min(delay * 2, MAX_DELAY);
      })
      .finally(() => {
        flushing = null;
        emit("sync");
      });
    return flushing;
  }

  async function fetchRemote() {
    const keys = (await cloud.getKeys()) ?? [];
    const values = {};
    for (let i = 0; i < keys.length; i += BATCH) {
      Object.assign(values, await cloud.getItems(keys.slice(i, i + BATCH)));
    }
    remoteKeys = new Set(keys);
    return values;
  }

  async function mergeNow() {
    const remote = await fetchRemote();
    const keys = new Set([...dataKeys(), ...Object.keys(remote).filter((k) => DATA_KEY.test(k))]);
    const theirs = (key) => {
      const text = join(key, remote);
      const value = text ? parse(text) : null;
      return valid(key, value) ? { text, value } : null;
    };
    const wipedAt = Math.max(read(WIPE)?.updated ?? 0, theirs(WIPE)?.value.updated ?? 0);
    const set = dirty();
    let changed = false;
    for (const key of keys) {
      const mine = read(key);
      const other = theirs(key);
      const latest = Math.max(mine?.updated ?? 0, other?.value.updated ?? 0);
      if (key !== WIPE && latest <= wipedAt) {
        if (raw(key) !== null) changed = true;
        local.remove(prefix + key);
        if (remoteKeys.has(key)) set.add(key);
      } else if (other && other.value.updated > (mine?.updated ?? -1)) {
        local.set(prefix + key, other.text);
        set.delete(key);
        changed = true;
      } else if (mine && raw(key) !== other?.text) {
        set.add(key);
      }
    }
    saveDirty(set);
    merged = true;
    if (changed) emit("merge");
  }

  const listWorkouts = (letter) => dataKeys()
    .filter((k) => k.startsWith(`${letter}_`))
    .map((k) => [k, read(k)])
    .filter(([, v]) => v && !v.del)
    .map(([k, v]) => ({ ...v, id: Number(k.slice(2)) }))
    .sort((a, b) => a.e - b.e);

  return {
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    /** Подключает облако: читает, сливает и досылает очередь. */
    attachCloud(backend) {
      cloud = backend;
      merged = false;
      return flush();
    },

    /** Повторить сейчас (вернулась сеть, приложение открыли снова). */
    sync({ reread = false } = {}) {
      if (reread) merged = false;
      delay = retryMs;
      return flush();
    },

    status() {
      const pending = dirty().size;
      if (!cloud) return { state: "local", pending };
      if (flushing) return { state: "syncing", pending };
      return { state: failed || pending ? "pending" : "ok", pending };
    },

    profile() {
      const saved = read("profile");
      return {
        v: 1, audience: "male", programId: null, restTimer: true, bar: 20, onboarded: false,
        jarView: "hidden", // тексты желаний партнёра: hidden, admin или both
        theme: "auto", treat: 3, adult: 6, // награды: раз в сколько тренировок серии, 0 - выключено
        updated: 0, ...saved,
      };
    },
    setProfile(patch) {
      write("profile", { ...this.profile(), ...patch });
    },

    /** Занят ли этот номер тренировкой, в том числе удалённой. */
    used: (id) => raw(`w_${id}`) !== null,

    active() {
      const w = read("active")?.w ?? null;
      // Её уже закончили на другом устройстве.
      return w && !read(`w_${w.id}`) ? w : null;
    },
    setActive(workout) {
      write("active", { v: 1, w: workout });
    },

    workouts() {
      return listWorkouts("w");
    },
    saveWorkout({ id, ...workout }) {
      write(`w_${id}`, workout);
    },
    deleteWorkout(id) {
      write(`w_${id}`, { v: 1, del: 1 });
    },

    /** Идущая тренировка второго человека на этом телефоне: см. duo.js. */
    duo() {
      return read("duo")?.w ?? null;
    },
    setDuo(duo) {
      write("duo", { v: 1, w: duo });
    },
    /** Законченные тренировки второго: по ним его веса, отсюда же их отправляют. sent - уже отправлена. */
    mateWorkouts() {
      return listWorkouts("p");
    },
    saveMateWorkout({ id, ...workout }) {
      write(`p_${id}`, workout);
    },
    usedMate: (id) => raw(`p_${id}`) !== null,
    forgetMate() {
      for (const { id } of listWorkouts("p")) write(`p_${id}`, { v: 1, del: 1 });
    },

    /** Свои программы, старые первыми. */
    programs() {
      return dataKeys().filter((k) => k.startsWith("c_"))
        .sort((a, b) => Number(a.slice(2)) - Number(b.slice(2)))
        .map((id) => [id, read(id)])
        .filter(([, v]) => v && !v.del)
        .map(([id, { title, place, days }]) => ({ id, title, place, days }));
    },
    /** Свободный номер новой программы: удалённые тоже заняты. */
    newProgramId() {
      let at = Math.floor(now() / 1000);
      while (raw(`c_${at}`) !== null) at += 1;
      return `c_${at}`;
    },
    saveProgram({ id, title, place, days }) {
      write(id, { v: 1, title, place, days });
    },
    deleteProgram(id) {
      write(id, { v: 1, del: 1 });
    },

    adminCode() {
      return read("admin")?.code ?? "";
    },
    setAdminCode(code) {
      write("admin", { v: 1, code });
    },

    favorites() {
      return read("fav")?.ids ?? [];
    },
    toggleFavorite(id) {
      const ids = this.favorites();
      const on = !ids.includes(id);
      write("fav", { v: 1, ids: on ? [...ids, id] : ids.filter((x) => x !== id) });
      return on;
    },

    /** Вес тела: [[номер дня, кг]], старые первыми. */
    weights() {
      return read("weight")?.items ?? [];
    },
    /** Одна запись в день; null удаляет её. */
    setWeight(day, kg) {
      const items = this.weights().filter(([d]) => d !== day);
      if (kg !== null) items.push([day, kg]);
      write("weight", { v: 1, items: items.sort((a, b) => a[0] - b[0]) });
    },

    /** Последняя сводка партнёра или null. */
    partner() {
      return read("partner")?.w ?? null;
    },
    setPartner(data) {
      write("partner", { v: 1, w: data });
    },
    /** Когда я в последний раз отправлял свои данные. */
    setPartnerSent(at) {
      const data = this.partner();
      if (data) this.setPartner({ ...data, sent: at });
    },

    /** Тренировка, предложенная партнёром и принятая: {program, day, name}. Живёт до начала тренировки. */
    pick() {
      const pick = read("pick")?.w ?? null;
      return pick?.program === this.profile().programId ? pick : null;
    },
    setPick(pick) {
      write("pick", { v: 1, w: pick });
    },

    /** «Банка желаний». В выгрузку не входит: это личное. */
    jar() {
      const saved = read("jar");
      return { items: saved?.items ?? [], used: saved?.used ?? [] };
    },
    setJar({ items, used }) {
      write("jar", { v: 1, items, used });
    },

    forms(exId) {
      return read(`f_${exId}`)?.items ?? [];
    },
    addForm(exId, entry) {
      const items = [entry, ...this.forms(exId)].slice(0, 5);
      // Разбор техники не критичен: лишнее отрезаем, чтобы влезть в одно значение.
      while (items.length > 1 && JSON.stringify(items).length > LIMIT - 100) items.pop();
      write(`f_${exId}`, { v: 1, items });
    },

    exportData() {
      const forms = {};
      for (const key of dataKeys().filter((k) => k.startsWith("f_"))) {
        forms[key.slice(2)] = this.forms(key.slice(2));
      }
      const { updated: _, ...profile } = this.profile();
      return {
        app: "gymbro", v: 1, exported: new Date(now()).toISOString(),
        profile, fav: this.favorites(), weight: this.weights(), workouts: this.workouts(), forms,
        programs: this.programs(),
      };
    },

    /** Добавляет данные из выгрузки. Возвращает число принятых тренировок. */
    importData(data) {
      if (data?.app !== "gymbro" || !Array.isArray(data.workouts)) {
        throw new Error("Это не похоже на выгрузку GymBro");
      }
      const workouts = data.workouts.filter((w) => Number.isInteger(w?.id) && w.id > 0 && isWorkout(w));
      for (const { updated: _, ...w } of workouts) this.saveWorkout(w);
      for (const program of Array.isArray(data.programs) ? data.programs : []) {
        if (/^c_\d+$/.test(program?.id) && isProgram(program)) this.saveProgram(program);
      }
      if (data.profile && typeof data.profile === "object") {
        const { updated: _, ...profile } = data.profile;
        this.setProfile(profile);
      }
      if (Array.isArray(data.fav)) {
        write("fav", { v: 1, ids: [...new Set([...this.favorites(), ...data.fav])] });
      }
      if (valid("weight", { items: data.weight }) && data.weight.length) {
        const days = new Map([...this.weights(), ...data.weight.map(([day, kg]) => [day, kg])]);
        write("weight", { v: 1, items: [...days].sort((a, b) => a[0] - b[0]) });
      }
      for (const [exId, items] of Object.entries(data.forms ?? {})) {
        if (DATA_KEY.test(`f_${exId}`) && Array.isArray(items)) write(`f_${exId}`, { v: 1, items });
      }
      return workouts.length;
    },

    wipe() {
      const at = stamp(WIPE);
      const keys = new Set([...dataKeys(), ...[...remoteKeys].filter((k) => DATA_KEY.test(k))]);
      keys.delete(WIPE);
      keys.forEach((k) => local.remove(prefix + k));
      local.set(prefix + WIPE, JSON.stringify({ v: 1, updated: at }));
      mark(WIPE, ...keys);
      emit();
    },
  };
}
