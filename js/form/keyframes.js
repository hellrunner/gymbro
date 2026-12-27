// Какие кадры показать после подхода. Перенос hlrn_gym/form/keyframes.py.
import { median } from "./metrics.js";

const MAX_FRAMES = 10, FILL_FRAMES = 8, MIN_DISTANCE_SEC = 0.2;

export function worstRep(analysis) {
  const features = analysis.reps.map(
    (r) => [r.maxAngle - r.minAngle, r.minAngle, r.maxAngle, r.maxTorsoLean ?? 0],
  );
  const middle = [0, 1, 2, 3].map((k) => median(features.map((f) => f[k])));
  const scores = features.map((f) => f.reduce((sum, v, k) => sum + Math.abs(v - middle[k]), 0));
  return scores.indexOf(Math.max(...scores));
}

export function select(times, present, analysis) {
  const chosen = [];
  const add = (frame, limit = MAX_FRAMES) => {
    const far = (c) => Math.abs(times[frame.index] - times[c.index]) >= MIN_DISTANCE_SEC;
    if (chosen.length < limit && chosen.every(far)) chosen.push(frame);
  };

  const reps = analysis?.reps ?? [];
  if (reps.length) {
    const picks = [...new Set([0, worstRep(analysis), reps.length - 1])];
    if (picks.length < 3 && reps.length >= 3) picks.push(reps.findIndex((_, i) => !picks.includes(i)));
    for (const i of picks.sort((a, b) => a - b)) {
      const rep = reps[i];
      const [a, b] = analysis.firstPhase === "eccentric" ? [rep.extreme, rep.end] : [rep.start, rep.extreme];
      let middle = times.findIndex((t) => t >= (times[a] + times[b]) / 2);
      if (middle < 0) middle = times.length - 1;
      add({ index: rep.extreme, rep: i + 1, phase: "extreme" });
      add({ index: rep.start, rep: i + 1, phase: "start" });
      add({ index: middle, rep: i + 1, phase: "middle" });
    }
  }

  let usable = times.map((_, i) => i).filter((i) => present[i]);
  if (!usable.length) usable = times.map((_, i) => i);
  for (let k = 0; k < FILL_FRAMES; k++) {
    const position = Math.round((k * (usable.length - 1)) / (FILL_FRAMES - 1));
    add({ index: usable[position], rep: null, phase: "" }, FILL_FRAMES);
  }
  return chosen.sort((a, b) => a.index - b.index);
}
