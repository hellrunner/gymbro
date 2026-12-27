// Локальный тренер по правилам. Перенос hlrn_gym/form/coach.py: те же пороги и тексты.
// Правило ошибки срабатывает только с большим запасом поверх погрешности позы и только там,
// где ракурс и видимость точек это позволяют. Лучше промолчать, чем выдумать ошибку.

import * as m from "./metrics.js";

const SQUAT_HIGH_HIP = -0.25, SQUAT_DEEP_HIP = -0.05, SQUAT_SHALLOW_KNEE = 100, SQUAT_MAX_LEAN = 65;
const HIPS_FIRST_LEAN = 15;
const LOCKOUT_KNEE = 150, LOCKOUT_HIP = 155, LOCKOUT_ELBOW = 145, LOCKOUT_ELBOW_PULL = 140;
const HINGE_KNEE = 90, HINGE_KNEE_ROMANIAN = 115;
const LEAN_BACK = 18, PRESS_LEAN_BACK = 20;
const LUNGE_SHALLOW_KNEE = 120, LUNGE_MAX_LEAN = 45;
const PRESS_SHALLOW_ELBOW = 110, PULL_SHALLOW_ELBOW = 115, CURL_SHALLOW_ELBOW = 80;
const BODY_LINE_HIP = 145, SWING = 20, ELBOW_DRIFT = 40;
export const FAST_ECCENTRIC_SEC = 0.6;
const UNEVEN_DEG = 30, UNEVEN_RATIO = 0.7, MIN_SEEN = 0.8;

const ROMANIAN = new Set(["0085", "1459"]);
const DEEP_KNEE_HINGE = new Set(["0117", "0811"]);
const BACK_SUPPORTED_HINGE = new Set(["0489"]);
const BODY_ROW = new Set(["0499"]);
const STEP_UP = new Set(["0431"]);
const PUSHUPS = new Set(["0662", "0493", "3211"]);
const NO_TEMPO = new Set([
  "0549", "3666", "0684", "2138", "2141", "2311", "2142", "2331", "2612", "0630", "1160",
]);

const NO_BACK = "округление спины: по точкам тела его не видно";
const NO_FEET = "давление в стопах и отрыв пяток";
const NO_KNEES = "заваливаются ли колени внутрь (нужна съёмка спереди)";
const NO_PATH = "траекторию грифа или гантелей";
const NO_SHOULDERS = "работу лопаток и положение плеч";
const UNSEEN = {
  squat: [NO_BACK, NO_KNEES, NO_FEET],
  hinge: [NO_BACK, "насколько близко вес к ногам", NO_FEET],
  hip_thrust: ["прогиб в пояснице и положение таза", NO_FEET],
  lunge: [NO_KNEES, NO_FEET],
  bench: [NO_PATH, "отрыв таза и касание грифом груди", "угол локтей в стороны"],
  overhead_press: [NO_PATH, "прогиб в пояснице"],
  row: [NO_BACK, NO_SHOULDERS],
  vertical_pull: [NO_SHOULDERS, "касается ли гриф груди и где подбородок"],
  curl: ["положение запястий", NO_SHOULDERS],
  generic: [NO_BACK, NO_SHOULDERS, "подходит ли вес"],
};

// как f"{x:.0f}" и f"{x:.1f}" в Python: ровно посередине округляем к чётному
export function fixed(value, digits = 0) {
  const scaled = value * 10 ** digits;
  if (Math.abs(scaled % 1) === 0.5) {
    const low = Math.floor(scaled);
    return ((low % 2 ? low + 1 : low) / 10 ** digits).toFixed(digits);
  }
  return value.toFixed(digits);
}

const capitalize = (text) => text[0].toUpperCase() + text.slice(1);
const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length;
const max = (values) => values.reduce((a, b) => Math.max(a, b), -Infinity);
const min = (values) => values.reduce((a, b) => Math.min(a, b), Infinity);
const spread = (part) => (part === null ? null : m.percentile(part, 95) - m.percentile(part, 5));

export function repsText(numbers, total) {
  if (total >= 3 && numbers.length === total) return "во всех повторах";
  if (numbers.length === 1) return `в повторе ${numbers[0]}`;
  if (numbers.length > 5) return `в ${numbers.length} повторах из ${total}`;
  return `в повторах ${numbers.slice(0, -1).join(", ")} и ${numbers.at(-1)}`;
}

/** Ряды углов по кадрам (только хорошо видимые точки) и окна повторов. */
class Video {
  constructor(analysis, frames) {
    this.analysis = analysis;
    this.frames = frames;
    this.side = m.SIDES.indexOf(analysis.side);
    this.reps = analysis.reps;
    this.cache = new Map();
  }

  series(name) {
    if (!this.cache.has(name)) {
      const raw = name === "lean"
        ? m.torsoLean(this.frames, this.side, true)
        : m.angleSeries(this.frames, name, this.side);
      // медиана по 3 кадрам: одиночный выброс позы не должен стать ошибкой
      const last = raw.length - 1;
      this.cache.set(name, raw.map((value, i) => {
        const part = [raw[Math.max(i - 1, 0)], value, raw[Math.min(i + 1, last)]];
        return part.every(Number.isFinite) ? m.median(part) : value;
      }));
    }
    return this.cache.get(name);
  }

  window(name, a, b) {
    const part = this.series(name).slice(Math.max(0, a), b + 1);
    const seen = part.filter(Number.isFinite);
    return seen.length && seen.length >= MIN_SEEN * part.length ? seen : null;
  }

  moving(name, rep) {
    return this.window(name, rep.start, rep.end);
  }

  atBottom(name, frame) {
    const part = this.window(name, frame - 1, frame + 1);
    return part === null ? null : m.median(part);
  }

  bottom(rep) {
    return this.analysis.start === "high" ? rep.extreme : rep.start;
  }

  top(name, rep) {
    let part;
    if (this.analysis.start === "high") {
      if (rep.end >= this.frames.length - 2) return null; // ролик кончился раньше, чем человек встал
      part = this.window(name, rep.extreme, rep.end + 6);
    } else part = this.window(name, rep.extreme - 6, rep.extreme + 6);
    return part === null ? null : max(part);
  }

  widest(name, rep) {
    const part = this.window(name, rep.start - 6, rep.end + 6);
    return part === null ? null : max(part);
  }

  tightest(name, rep) {
    const part = this.window(name, rep.start - 6, rep.end + 6);
    return part === null ? null : min(part);
  }

  /** 1 - лицом вправо по кадру, -1 - влево, 0 - непонятно. */
  facing() {
    const diff = [];
    const ear = 7 + this.side;
    for (const f of this.frames) {
      if (m.at(f, 0, 3) >= m.MIN_VISIBILITY && m.at(f, ear, 3) >= m.MIN_VISIBILITY) {
        diff.push(m.at(f, 0, 0) - m.at(f, ear, 0));
      }
    }
    if (diff.length < MIN_SEEN * this.frames.length * 0.5) return 0;
    for (const sign of [1, -1]) {
      if (diff.filter((d) => d * sign > 0).length / diff.length >= 0.85) return sign;
    }
    return 0;
  }
}

class Coach {
  constructor(video) {
    this.video = video;
    this.total = video.reps.length;
    this.review = { good: [], issues: [], cue: "", unseen: [], checked: [] };
    this.praise = [];
  }

  /** values - по значению на повтор (null - не видно). seen содержит {reps} и {value}. */
  check(label, values, bad, { title, seen, fix, cue, weight, good = null, ok = () => true }) {
    const known = values.map((v, i) => [i + 1, v]).filter(([, v]) => v !== null);
    if (!known.length || known.length < this.total / 2) return;
    this.review.checked.push(label);
    const wrong = known.filter(([, v]) => bad(v));
    if (wrong.length && wrong.length >= Math.ceil(known.length / 3)) {
      const middle = m.median(wrong.flatMap(([, v]) => v));
      const reps = wrong.map(([n]) => n);
      const text = seen.replace("{reps}", repsText(reps, this.total)).replace("{value}", fixed(middle));
      this.review.issues.push({ title, seen: capitalize(text), fix, cue, weight, reps });
    } else if (good && !wrong.length && known.length === this.total && known.every(([, v]) => ok(v))) {
      this.praise.push(good);
    }
  }

  lockout(joint, limit, title, part, fix, cue, values = null) {
    values ??= this.video.reps.map((r) => this.video.top(joint, r));
    this.check(`выпрямление ${part}`, values, (v) => v < limit, {
      title,
      seen: `{reps} угол остаётся около {value} градусов - выпрямление ${part} неполное.`,
      fix, cue, weight: 60,
      good: `Полное выпрямление ${part}.`,
      ok: (v) => v >= limit + 10,
    });
  }

  swing() {
    const values = this.video.reps.map((rep) => spread(this.video.moving("lean", rep)));
    this.check("раскачку корпусом", values, (v) => v > SWING, {
      title: "Раскачка корпусом",
      seen: "{reps} корпус качается примерно на {value} градусов.",
      fix: "Зафиксируй корпус и напряги пресс. Если не выходит - возьми вес полегче.",
      cue: "Корпус как вмурованный, двигаются только руки.",
      weight: 70,
      good: "Корпус держишь неподвижно, без раскачки.",
      ok: (v) => v <= 12,
    });
  }

  leanBack(limit) {
    const video = this.video;
    const facing = video.facing();
    if (!facing) return;
    const values = video.reps.map((rep) => {
      // весь повтор с запасом: угол в тазу "складывается" при отклонении, и верх лежит чуть дальше
      const lean = video.window("lean", rep.start - 6, rep.end + 6);
      return lean === null ? null : m.percentile(lean.map((x) => -facing * x), 90);
    });
    this.check("отклонение назад", values, (v) => v > limit, {
      title: "Отклоняешься назад",
      seen: "{reps} корпус уходит назад примерно на {value} градусов от вертикали.",
      fix: "Напряги пресс и ягодицы, в верхней точке просто встань ровно, не откидываясь.",
      cue: "Рёбра вниз, пресс напряжён.",
      weight: 80,
    });
  }

  /** Только для приседа: там повтор начинается стоя и низ найден надёжно. */
  hipsFirst() {
    const video = this.video;
    const values = video.reps.map((rep) => {
      const a = rep.extreme, b = rep.end;
      const lean = video.window("lean", a, a + Math.floor((b - a) / 2));
      const start = video.atBottom("lean", a);
      if (lean === null || start === null || b - a < 4) return null;
      return max(lean.map(Math.abs)) - Math.abs(start);
    });
    this.check("что таз и плечи поднимаются вместе", values, (v) => v > HIPS_FIRST_LEAN, {
      title: "Таз уходит вверх раньше плеч",
      seen: "{reps} в начале подъёма корпус наклоняется ещё на {value} градусов.",
      fix: "Поднимай грудь и таз одновременно, толкай пол ногами. Если не получается - сбавь вес.",
      cue: "Грудь и таз идут вверх вместе.",
      weight: 85,
    });
  }

  // правила по видам упражнений; side - снято строго сбоку

  squat(exId, side) {
    const video = this.video;
    if (!side) return;
    const depth = video.reps.map((rep) => {
      const knee = video.tightest("knee", rep);
      const seen = video.moving("knee", rep) !== null && rep.hipBelowKnee !== null;
      return seen && knee !== null ? [rep.hipBelowKnee, knee] : null;
    });
    this.check("глубину", depth, (v) => v[0] < SQUAT_HIGH_HIP && v[1] > SQUAT_SHALLOW_KNEE, {
      title: "Неглубокий присед",
      seen: "{reps} таз остаётся заметно выше колена.",
      fix: "Садись ниже, пока бедро не станет хотя бы параллельно полу, пятки не отрывай.",
      cue: "Таз до уровня колена.",
      weight: 90,
      good: "Хорошая глубина: таз опускается до уровня колена или ниже.",
      ok: (v) => v[0] >= SQUAT_DEEP_HIP,
    });
    const lean = video.reps.map((r) => video.atBottom("lean", video.bottom(r)));
    this.check("наклон корпуса", lean.map((v) => (v === null ? null : Math.abs(v))),
      (v) => v > SQUAT_MAX_LEAN, {
        title: "Сильный наклон вперёд",
        seen: "{reps} внизу корпус наклонён примерно на {value} градусов, почти горизонтально.",
        fix: "Держи грудь выше, колени пускай вперёд. Помогают блины под пятки или вес полегче.",
        cue: "Грудь смотрит вперёд, а не в пол.",
        weight: 75,
        good: "Корпус не заваливается вперёд.",
        ok: (v) => v <= SQUAT_MAX_LEAN - 10,
      });
    this.hipsFirst();
  }

  squatLockout() {
    this.lockout("knee", LOCKOUT_KNEE, "Не встаёшь до конца", "ног",
      "Наверху полностью выпрямляй колени и таз и только потом начинай следующий повтор.",
      "Наверху встань до конца.");
  }

  hinge(exId, side) {
    const video = this.video;
    this.lockout("hip", LOCKOUT_HIP, "Не разгибаешься до конца", "бёдер",
      "Наверху подай таз вперёд и встань ровно, сжав ягодицы.", "Наверху таз вперёд до конца.");
    if (!side) return;
    if (!DEEP_KNEE_HINGE.has(exId)) {
      const limit = ROMANIAN.has(exId) ? HINGE_KNEE_ROMANIAN : HINGE_KNEE;
      const knees = video.reps.map((r) => video.atBottom("knee", video.bottom(r)));
      this.check("сгиб коленей", knees, (v) => v < limit, {
        title: "Слишком сильно сгибаешь колени",
        seen: "{reps} угол в колене внизу около {value} градусов - это уже больше присед.",
        fix: "Отводи таз назад, колени согни только немного, голени почти вертикальны.",
        cue: "Таз назад, а не вниз.",
        weight: 85,
        good: "Движение идёт от таза, колени не уходят в присед.",
        ok: (v) => v >= limit + 15,
      });
    }
    if (!BACK_SUPPORTED_HINGE.has(exId)) this.leanBack(LEAN_BACK);
  }

  hip_thrust() {
    this.lockout("hip", LOCKOUT_HIP, "Таз не доходит до верха", "бёдер",
      "Поднимай таз, пока бёдра и корпус не станут одной линией, и задержись на секунду.",
      "Дожимай таз до прямой линии.");
  }

  lunge(exId, side) {
    const video = this.video;
    if (!side) return;
    if (!STEP_UP.has(exId)) {
      // угол берём из анализа: в выпадах по очереди работает то одна, то другая нога
      this.check("глубину выпада", video.reps.map((r) => r.minAngle), (v) => v > LUNGE_SHALLOW_KNEE, {
        title: "Неглубокий выпад",
        seen: "{reps} колено сгибается только до {value} градусов.",
        fix: "Шагни шире и опускайся, пока заднее колено почти не коснётся пола.",
        cue: "Заднее колено ближе к полу.",
        weight: 80,
        good: "Хорошая глубина выпада.",
        ok: (v) => v <= 100,
      });
    }
    const lean = video.reps.map((r) => video.atBottom("lean", r.extreme));
    this.check("наклон корпуса", lean.map((v) => (v === null ? null : Math.abs(v))),
      (v) => v > LUNGE_MAX_LEAN, {
        title: "Корпус заваливается вперёд",
        seen: "{reps} внизу корпус наклонён примерно на {value} градусов.",
        fix: "Держи грудь выше и опускай таз вниз, а не вперёд.",
        cue: "Грудь вперёд, таз вниз.",
        weight: 70,
        good: "Корпус в выпаде держишь ровно.",
        ok: (v) => v <= 30,
      });
  }

  pressLockout(values) {
    this.lockout("elbow", LOCKOUT_ELBOW, "Руки не выпрямляются", "рук",
      "Выжимай до прямых локтей, без удара в суставы. Если не получается - сбавь вес.",
      "Дожимай до прямых рук.", values);
  }

  pressDepth(fix) {
    const values = this.video.reps.map((r) => this.video.tightest("elbow", r));
    this.check("нижнюю точку", values, (v) => v > PRESS_SHALLOW_ELBOW, {
      title: "Короткое опускание",
      seen: "{reps} локти внизу согнуты только до {value} градусов.",
      fix,
      cue: "Опускай ниже, под контролем.",
      weight: 65,
      good: "Опускаешь с хорошей амплитудой.",
      ok: (v) => v <= 95,
    });
  }

  bench(exId, side) {
    this.pressLockout(this.video.reps.map((r) => this.video.widest("elbow", r)));
    if (side) this.pressDepth("Опускай вес до груди или до упора тренажёра.");
  }

  overhead_press(exId, side) {
    this.pressLockout(this.video.reps.map((r) => this.video.top("elbow", r)));
    if (side) {
      this.pressDepth("Опускай вес примерно до уровня подбородка или плеч.");
      this.leanBack(PRESS_LEAN_BACK);
    }
  }

  stretch() {
    this.lockout("elbow", LOCKOUT_ELBOW_PULL, "Неполное растяжение", "рук",
      "Опускай вес, пока руки почти не выпрямятся, и только потом начинай следующий повтор.",
      "Внизу выпрямляй руки.", this.video.reps.map((r) => this.video.widest("elbow", r)));
  }

  pullTop(limit, title, fix, cue) {
    const values = this.video.reps.map((r) => this.video.tightest("elbow", r));
    this.check("амплитуду сгибания", values, (v) => v > limit, {
      title, seen: "{reps} локти сгибаются только до {value} градусов.", fix, cue, weight: 65,
    });
  }

  row(exId, side) {
    this.stretch();
    if (!side) return;
    this.pullTop(PULL_SHALLOW_ELBOW, "Тянешь не до конца",
      "Веди локти назад, пока вес не подойдёт к корпусу. Если не получается - сбавь вес.",
      "Локти назад до конца.");
    if (!BODY_ROW.has(exId)) this.swing();
  }

  vertical_pull() {
    this.stretch();
  }

  curl(exId, side) {
    this.stretch();
    if (!side) return;
    this.pullTop(CURL_SHALLOW_ELBOW, "Не досгибаешь руки",
      "Поднимай вес до конца, без помощи корпуса.", "Вверх до конца.");
    this.swing();
    const drift = this.video.reps.map((rep) => spread(this.video.moving("shoulder", rep)));
    this.check("положение локтей", drift, (v) => v > ELBOW_DRIFT, {
      title: "Локти гуляют",
      seen: "{reps} локоть уезжает примерно на {value} градусов относительно корпуса.",
      fix: "Прижми локти к бокам и двигай только предплечьями.",
      cue: "Локти прибиты к бокам.",
      weight: 60,
      good: "Локти стоят на месте.",
      ok: (v) => v <= 25,
    });
  }

  pushups(side) {
    this.pressLockout(this.video.reps.map((r) => this.video.widest("elbow", r)));
    if (!side) return;
    this.pressDepth("Опускайся, пока грудь не окажется близко к полу.");
    const hips = this.video.reps.map((r) => this.video.moving("hip", r));
    this.check("линию корпуса", hips.map((v) => (v === null ? null : m.percentile(v, 20))),
      (v) => v < BODY_LINE_HIP, {
        title: "Корпус не держит линию",
        seen: "{reps} в тазу угол около {value} градусов: таз провисает или задран.",
        fix: "Напряги пресс и ягодицы, держи прямую линию от плеч до коленей или пяток.",
        cue: "Тело одной планкой.",
        weight: 80,
        good: "Тело держишь прямой линией.",
        ok: (v) => v >= 160,
      });
  }

  // общие правила

  wholeReps() {
    const last = this.video.frames.length - 2;
    return this.video.reps.map((r, i) => [i + 1, r]).filter(([, r]) => r.start > 0 && r.end < last);
  }

  tempo() {
    const timed = this.wholeReps().filter(([, r]) => r.eccentricSec !== null)
      .map(([n, r]) => [n, r.eccentricSec]);
    if (timed.length < 2) return;
    this.review.checked.push("темп опускания");
    const fast = timed.filter(([, t]) => t < FAST_ECCENTRIC_SEC);
    if (fast.length >= Math.max(2, Math.ceil(timed.length / 2))) {
      const reps = fast.map(([n]) => n);
      const seconds = fixed(m.median(fast.map(([, t]) => t)), 1);
      this.review.issues.push({
        title: "Слишком быстро опускаешь",
        seen: `${capitalize(repsText(reps, this.total))} опускание занимает около ${seconds} с.`,
        fix: "Опускай вес 1-2 секунды, не роняй его.",
        cue: "Вниз на два счёта.",
        weight: 50,
        reps,
      });
    } else if (min(timed.map(([, t]) => t)) >= 1.0) {
      this.praise.push("Опускаешь подконтрольно, без бросков.");
    }
  }

  amplitude() {
    const video = this.video;
    const whole = this.wholeReps();
    // если человек в кадре поворачивался, амплитуды повторов сравнивать нельзя
    const views = new Set(whole.map(([, r]) => m.estimateView(video.frames.slice(r.start, r.end + 1))));
    if (whole.length < 3 || views.size !== 1 || views.has("front") || views.has("unknown")) return;
    if (whole.some(([, r]) => video.moving(video.analysis.joint, r) === null)) return;
    this.review.checked.push("одинаковую амплитуду");
    const sizes = whole.map(([, r]) => r.maxAngle - r.minAngle);
    const usual = m.percentile(sizes, 75);
    const short = whole.filter((_, i) => sizes[i] < UNEVEN_RATIO * usual && usual - sizes[i] > UNEVEN_DEG)
      .map(([n]) => n);
    if (!short.length) {
      if (max(sizes) - min(sizes) <= 15) this.praise.push("Все повторы с одинаковой амплитудой.");
      return;
    }
    const fading = sizes.length >= 4 && mean(sizes.slice(-2)) < 0.75 * mean(sizes.slice(0, 2));
    this.review.issues.push({
      title: fading ? "К концу подхода повторы короче" : "Повторы разной глубины",
      seen: `${capitalize(repsText(short, this.total))} амплитуда заметно меньше, чем в остальных.`,
      fix: "Заканчивай подход, когда не получается сделать повтор целиком, или сбавь вес.",
      cue: "Каждый повтор в полную амплитуду.",
      weight: 55,
      reps: short,
    });
  }
}

/** view - нужный ракурс из профиля, kind - имя профиля, exId - id упражнения каталога. */
export function review(analysis, frames, view, kind, exId = "") {
  const unseen = [...(UNSEEN[kind] ?? UNSEEN.generic)];
  if (analysis.view !== view) unseen.unshift("то, что видно только с другого ракурса (см. «Как снять»)");
  if (!analysis.reps.length) return { good: [], issues: [], cue: "", unseen, checked: [] };
  const coach = new Coach(new Video(analysis, frames));
  const side = analysis.view === "side";
  // спереди и при непонятном ракурсе углы суставов слишком ненадёжны
  if (side || analysis.view === "diagonal") {
    if (kind === "generic") {
      if (PUSHUPS.has(exId)) coach.pushups(side);
    } else if (kind === "squat") {
      coach.squat(exId, side);
      coach.squatLockout();
    } else if (Object.hasOwn(UNSEEN, kind)) {
      coach[kind](exId, side);
    }
  }
  if (!NO_TEMPO.has(exId)) {
    coach.tempo();
    if (kind !== "lunge") coach.amplitude(); // ноги по очереди и ходьба: амплитуды не сравнить
  }

  const result = coach.review;
  result.issues = result.issues.sort((a, b) => b.weight - a.weight).slice(0, 3);
  result.good = coach.praise.slice(0, 3);
  result.unseen = unseen;
  if (result.issues.length) result.cue = result.issues[0].cue;
  else if (result.checked.length) result.cue = "Следи за полной амплитудой и опускай вес спокойно.";
  return result;
}
