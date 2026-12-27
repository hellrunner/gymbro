// Углы в суставах, повторы, темп и ракурс по точкам позы. Перенос hlrn_gym/form/metrics.py один в один.
// Кадр - Float64Array(33 * 4): x, y в пикселях, z, visibility. NaN там, где человека нет.

export const MIN_VISIBILITY = 0.5;
export const MAX_GAP_SEC = 1.0;
export const MIN_REP_SEC = 0.8;
export const MIN_RETURN = 0.6;

export const SHOULDER = [11, 12], ELBOW = [13, 14], WRIST = [15, 16];
export const HIP = [23, 24], KNEE = [25, 26], ANKLE = [27, 28];
export const JOINTS = {
  knee: [HIP, KNEE, ANKLE],
  hip: [SHOULDER, HIP, KNEE],
  elbow: [SHOULDER, ELBOW, WRIST],
  shoulder: [HIP, SHOULDER, ELBOW],
};
export const SIDES = ["left", "right"];
export const EMPTY = new Float64Array(132).fill(NaN);

export const at = (frame, index, k) => frame[index * 4 + k];

/** [[x, y, z, v] x 33] или null -> кадр. */
export function toFrame(points) {
  if (!points) return EMPTY;
  const frame = new Float64Array(132);
  for (let i = 0; i < 33; i++) for (let k = 0; k < 4; k++) frame[i * 4 + k] = points[i][k] ?? NaN;
  return frame;
}

const sorted = (values) => Float64Array.from(values).sort();

export function percentile(values, q) {
  const s = sorted(values);
  const h = ((s.length - 1) * q) / 100;
  const low = Math.floor(h);
  return low + 1 < s.length ? s[low] + (s[low + 1] - s[low]) * (h - low) : s[low];
}

export const median = (values) => percentile(values, 50);

function point(frame, index) {
  if (!(at(frame, index, 3) >= MIN_VISIBILITY)) return [NaN, NaN];
  return [at(frame, index, 0), at(frame, index, 1)];
}

export function jointAngle(a, b, c) {
  const ux = a[0] - b[0], uy = a[1] - b[1], vx = c[0] - b[0], vy = c[1] - b[1];
  if (Math.hypot(ux, uy) < 1e-6 || Math.hypot(vx, vy) < 1e-6) return NaN;
  return (Math.atan2(Math.abs(ux * vy - uy * vx), ux * vx + uy * vy) * 180) / Math.PI;
}

export function angleSeries(frames, joint, side) {
  const [a, b, c] = JOINTS[joint].map((pair) => pair[side]);
  return frames.map((f) => jointAngle(point(f, a), point(f, b), point(f, c)));
}

/** Линия таз-плечо от вертикали, градусы. signed: + вправо по кадру. */
export function torsoLean(frames, side, signed = false) {
  return frames.map((f) => {
    const s = point(f, SHOULDER[side]), h = point(f, HIP[side]);
    const dx = s[0] - h[0], dy = s[1] - h[1];
    return (Math.atan2(signed ? dx : Math.abs(dx), -dy) * 180) / Math.PI;
  });
}

export function visibleSide(frames) {
  const scores = [0, 1].map((side) => {
    let vis = 0, z = 0;
    for (const pair of [SHOULDER, ELBOW, WRIST, HIP, KNEE, ANKLE]) {
      for (const f of frames) {
        vis += at(f, pair[side], 3) || 0;
        z += at(f, pair[side], 2) || 0;
      }
    }
    const n = frames.length * 6;
    return vis / n - (1e-6 * z) / n;
  });
  return scores[1] > scores[0] ? 1 : 0;
}

export function estimateView(frames) {
  const ratios = [];
  for (const f of frames) {
    const [ls, rs, lh, rh] = [...SHOULDER, ...HIP].map((i) => [at(f, i, 0), at(f, i, 1)]);
    const torso = Math.hypot(
      (ls[0] + rs[0]) / 2 - (lh[0] + rh[0]) / 2,
      (ls[1] + rs[1]) / 2 - (lh[1] + rh[1]) / 2,
    );
    const width = (Math.hypot(ls[0] - rs[0], ls[1] - rs[1]) + Math.hypot(lh[0] - rh[0], lh[1] - rh[1])) / 2;
    if (torso > 1 && Number.isFinite(width / torso)) ratios.push(width / torso);
  }
  if (!ratios.length) return "unknown";
  const value = median(ratios);
  if (value < 0.3) return "side";
  return value > 0.55 ? "front" : "diagonal";
}

/** Заполнить короткие пропуски и сгладить (медиана 5, затем среднее 3). Длинные пропуски - NaN. */
export function smooth(times, values) {
  const n = values.length;
  const known = [], kv = [];
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(values[i])) {
      known.push(times[i]);
      kv.push(values[i]);
    }
  }
  if (known.length < 3) return new Array(n).fill(NaN);
  const next = new Array(n);
  for (let i = 0, j = 0; i < n; i++) {
    while (j < known.length && known[j] < times[i]) j++;
    next[i] = j;
  }
  const last = known.length - 1;
  const filled = values.map((v, i) => {
    if (Number.isFinite(v)) return v;
    const j = next[i];
    if (j === 0) return kv[0];
    if (j > last) return kv[last];
    return kv[j - 1] + ((kv[j] - kv[j - 1]) * (times[i] - known[j - 1])) / (known[j] - known[j - 1]);
  });
  const clamp = (i) => Math.min(Math.max(i, 0), n - 1);
  const med = filled.map((_, i) => median([-2, -1, 0, 1, 2].map((d) => filled[clamp(i + d)])));
  return med.map((_, i) => {
    const valid = Number.isFinite(values[i]);
    if (!valid) {
      const before = known[Math.min(Math.max(next[i] - 1, 0), last)];
      const after = known[Math.min(next[i], last)];
      if (after - before > MAX_GAP_SEC || times[i] < known[0] || times[i] > known[last]) return NaN;
    }
    return (med[clamp(i - 1)] + med[i] + med[clamp(i + 1)]) / 3;
  });
}

/** Чередующиеся экстремумы: разворот засчитывается при отходе на delta (zigzag). */
export function turningPoints(values, delta) {
  const points = [];
  let low = null, high = null, direction = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) continue;
    if (low === null) {
      low = high = i;
      continue;
    }
    if (direction >= 0 && v > values[high]) high = i;
    if (direction <= 0 && v < values[low]) low = i;
    if (direction >= 0 && values[high] - v >= delta) {
      points.push(high);
      direction = -1;
      low = i;
    } else if (direction <= 0 && v - values[low] >= delta) {
      points.push(low);
      direction = 1;
      high = i;
    }
  }
  if (direction > 0) points.push(high);
  else if (direction < 0) points.push(low);
  return points;
}

export function range(values) {
  const valid = values.filter(Number.isFinite);
  if (valid.length < 5) return 0;
  return percentile(valid, 97) - percentile(valid, 3);
}

/** Начало и конец движения внутри [a, c]: без пауз в стартовом положении. */
function onset(angle, sign, a, b, c) {
  const down = sign * (angle[a] - angle[b]);
  const back = sign * (angle[c] - angle[b]);
  let begin = a, end = c;
  for (let i = a; i < b; i++) if (sign * (angle[a] - angle[i]) <= 0.1 * down) begin = i;
  for (let i = b + 1; i <= c; i++) {
    if (sign * (angle[c] - angle[i]) <= 0.1 * back) {
      end = i;
      break;
    }
  }
  return [begin, end];
}

function findReps(times, angle, start, minRange, lockout) {
  const delta = Math.max(minRange, 0.4 * range(angle));
  const points = turningPoints(angle, delta);
  const sign = start === "high" ? 1 : -1;
  let found = [];
  for (let i = 0; i + 2 < points.length; i++) {
    const [a, b, c] = points.slice(i, i + 3);
    const down = sign * (angle[a] - angle[b]);
    const back = sign * (angle[c] - angle[b]);
    if (down < delta || back < Math.max(delta, MIN_RETURN * down)) continue;
    const [begin, end] = onset(angle, sign, a, b, c);
    if (times[end] - times[begin] >= MIN_REP_SEC) found.push([begin, b, end]);
  }
  if (lockout && points.length >= 2) {
    const [a, b] = points.slice(-2);
    if (sign * (angle[a] - angle[b]) >= delta && !found.some((rep) => rep[1] === b)) {
      const [begin] = onset(angle, sign, a, b, b);
      if (times[b] - times[begin] >= MIN_REP_SEC / 2) found.push([begin, b, b]);
    }
  }
  if (found.length > 2) {
    // подход к снаряду и прочие мелкие движения
    const sizes = found.map(([a, b]) => Math.abs(angle[a] - angle[b]));
    const limit = 0.55 * median(sizes);
    found = found.filter((_, i) => sizes[i] >= limit);
  }
  return found;
}

function autoStart(angle, hint) {
  const valid = angle.filter(Number.isFinite);
  if (hint !== "auto" || !valid.length) return hint !== "auto" ? hint : "high";
  return median(valid.slice(0, 4)) >= (percentile(valid, 3) + percentile(valid, 97)) / 2 ? "high" : "low";
}

const max = (values) => values.reduce((a, b) => (b > a ? b : a));
const min = (values) => values.reduce((a, b) => (b < a ? b : a));

/** times: секунды, frames: массив кадров. */
export function analyze(times, frames, profile) {
  const n = times.length;
  const torso = [...SHOULDER, ...HIP];
  const seen = frames.filter((f) => torso.filter((i) => at(f, i, 3) >= MIN_VISIBILITY).length >= 2).length;
  const side = visibleSide(frames);
  const view = estimateView(frames);

  const series = (joint) => {
    const own = smooth(times, angleSeries(frames, joint, side));
    if (view !== "front" && !profile.bothSides) return own;
    const other = smooth(times, angleSeries(frames, joint, 1 - side));
    return own.map((a, i) => {
      const b = other[i];
      if (!Number.isFinite(a)) return b;
      if (!Number.isFinite(b)) return a;
      return profile.bothSides ? Math.min(a, b) : (a + b) / 2; // выпады: ведёт более согнутая нога
    });
  };

  let joint = profile.joint, angle;
  if (joint === "auto") {
    let best = -1;
    for (const name of Object.keys(JOINTS)) {
      const candidate = series(name);
      const size = range(candidate);
      if (size > best) [best, joint, angle] = [size, name, candidate];
    }
  } else angle = series(joint);

  const start = autoStart(angle, profile.start);
  let firstPhase = profile.firstPhase;
  if (firstPhase === "auto") firstPhase = start === "high" ? "eccentric" : "concentric";
  const result = {
    view, side: SIDES[side], joint, presence: n ? seen / n : 0,
    angle, start, firstPhase, reps: [],
  };
  const lean = smooth(times, torsoLean(frames, side));
  for (const [begin, extreme, end] of findReps(
    times, angle, start, profile.minRange, firstPhase === "concentric",
  )) {
    const span = angle.slice(Math.max(0, begin - 6), end + 7).filter(Number.isFinite);
    const first = times[extreme] - times[begin];
    const second = end > extreme ? times[end] - times[extreme] : null;
    const [eccentricSec, concentricSec] = firstPhase === "eccentric" ? [first, second] : [second, first];
    const leans = lean.slice(begin, end + 1).filter(Number.isFinite);
    const f = frames[extreme];
    const hip = HIP[side], knee = KNEE[side];
    let below = null;
    const thigh = Math.hypot(at(f, hip, 0) - at(f, knee, 0), at(f, hip, 1) - at(f, knee, 1));
    if (joint === "knee" && view === "side" && thigh > 1
        && Math.min(at(f, hip, 3), at(f, knee, 3)) >= MIN_VISIBILITY) {
      const value = (at(f, hip, 1) - at(f, knee, 1)) / thigh;
      below = Number.isFinite(value) ? value : null;
    }
    result.reps.push({
      start: begin, extreme, end,
      minAngle: span.length ? min(span) : NaN,
      maxAngle: span.length ? max(span) : NaN,
      eccentricSec, concentricSec,
      maxTorsoLean: leans.length ? max(leans) : null,
      hipBelowKnee: below,
    });
  }
  return result;
}
