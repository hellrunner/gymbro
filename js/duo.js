// Тренировка вдвоём с одного телефона. Моя тренировка лежит как обычно в active, вторая - в duo:
// {who: "me"|"her", same, name, her: тренировка, rest: {me, her}}. Её история на этом телефоне - ключи p_<id>.

import * as flow from "./workout.js";

const NO_REWARDS = { treat: 0, adult: 0 };

/** То же хранилище глазами второго человека: логика тренировки работает с ним без изменений. */
export const mateStore = (store) => ({
  active: () => store.duo()?.her ?? null,
  setActive: (her) => store.setDuo({ ...store.duo(), her }),
  workouts: () => store.mateWorkouts(),
  saveWorkout: (workout) => store.saveMateWorkout(workout),
  used: (id) => store.usedMate(id),
  profile: () => ({ ...store.profile(), ...NO_REWARDS }),
  pick: () => null,
  setPick: () => {},
});

/** Идущая тренировка вдвоём или null. */
export const running = (store) => (store.active() ? store.duo() : null);

const side = (store, who) => (who === "her" ? mateStore(store) : store);
export const isHer = (store) => running(store)?.who === "her";
/** Хранилище того, чья сейчас очередь. */
export const current = (store) => side(store, running(store)?.who);
const other = (store) => {
  const duo = running(store);
  return duo && side(store, duo.who === "her" ? "me" : "her");
};

/** Подключает второго к идущей тренировке. plan - {program, day}, без него упражнения те же. */
export function join(store, name, plan = null) {
  const old = store.duo();
  // Прошлую не закончили: подходы не теряем.
  if (old?.her && flow.setCount(old.her)) flow.finish(mateStore(store));
  store.setDuo({ who: "me", same: !plan, name, her: { items: [] }, rest: {} });
  const mate = mateStore(store);
  if (plan) flow.start(mate, plan.program, plan.day);
  else {
    const mine = store.active();
    const her = flow.start(mate, { id: mine.p }, { id: mine.d, title: mine.t, items: [] });
    her.items = mine.items.map((item) => ({ ...item, done: [] }));
    her.pos = mine.pos;
    mate.setActive(her);
  }
}

/** Передаёт очередь. У каждого свой отдых, таймер показывает отдых того, чья очередь. */
export function turn(store, timer, who) {
  const duo = running(store);
  if (!duo || duo.who === who) return;
  const rest = { ...duo.rest, [duo.who]: timer.snapshot() };
  store.setDuo({ ...duo, who, rest });
  if (rest[who]?.end > Date.now()) timer.resume(rest[who]);
  else timer.stop();
}

/** После подхода очередь другого, если ему ещё есть что делать в его упражнении. */
export function passTurn(store, timer) {
  const workout = other(store)?.active();
  const item = workout?.items[workout.pos];
  if (!item || item.done.length >= item.sets) return false;
  turn(store, timer, isHer(store) ? "me" : "her");
  return true;
}

/** Общие упражнения: второй переходит туда же. */
function follow(store) {
  if (!running(store)?.same) return;
  const mine = current(store).active();
  const mate = other(store);
  const { items } = mate.active();
  const { ex, planned } = mine.items[mine.pos];
  let pos = items.findLastIndex((i) => i.ex === ex);
  if (pos < 0) pos = items.findIndex((i) => i.planned === planned);
  if (pos >= 0) flow.goTo(mate, pos);
}

export function goTo(store, pos) {
  flow.goTo(current(store), pos);
  follow(store);
}

/** Тренажёр занят для обоих, поэтому и замена общая. */
export function swap(store, pos, exId) {
  const was = current(store).active().items[pos].ex;
  flow.swap(current(store), pos, exId);
  if (!running(store)?.same) return;
  const mate = other(store);
  const at = mate.active().items.findLastIndex((i) => i.ex === was);
  if (at >= 0) flow.swap(mate, at, exId);
}

export function addExercise(store, exId) {
  flow.addExercise(current(store), exId);
  if (running(store)?.same) flow.addExercise(other(store), exId);
}

/** Закрывает тренировку второго. Возвращает итог с id и именем или null, если подходов не было. */
export function finishHer(store) {
  const duo = store.duo();
  if (!duo) return null;
  const { id } = duo.her;
  const summary = flow.finish(mateStore(store));
  store.setDuo(null);
  return summary && { ...summary, id, name: duo.name };
}
