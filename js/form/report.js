// Текст разбора: те же слова, что в локальном отчёте бота (hlrn_gym/form/report.py), без оценок.
import { median } from "./metrics.js";
import { fixed, review } from "./coach.js";

const JOINTS = { knee: "колене", hip: "тазобедренном", elbow: "локте", shoulder: "плече" };
export const MIN_PRESENCE = 0.3;

export function summaryLine(analysis) {
  const reps = analysis.reps;
  const low = median(reps.map((r) => r.minAngle)), high = median(reps.map((r) => r.maxAngle));
  let line = `Угол в ${JOINTS[analysis.joint]}: ${fixed(low)}-${fixed(high)} град.`;
  for (const [label, key] of [["вниз", "eccentricSec"], ["вверх", "concentricSec"]]) {
    const values = reps.map((r) => r[key]).filter((v) => v !== null);
    if (values.length) line += `, ${label} ${fixed(median(values), 1)} с`;
  }
  return line;
}

export function emptyResult(summary, cameraTip = null) {
  return {
    reps: null, view: "unknown", summary, good: [], issues: [], next: null,
    hidden: [], cameraTip, frames: [],
  };
}

export function noPerson(profile) {
  return emptyResult(
    "Не вижу тебя на видео. Поставь телефон так, чтобы всё тело было в кадре и было светло, "
    + "без людей на переднем плане.",
    profile.cameraTip,
  );
}

export function buildResult(analysis, frames, profile, exercise) {
  const kind = exercise.form_profile ?? "generic";
  const found = review(analysis, frames, profile.view, kind, exercise.id);
  const count = analysis.reps.length;
  let summary = count ? summaryLine(analysis) : "Повторы посчитать не получилось.";
  if (count && !found.issues.length) {
    summary += found.checked.length
      ? `\nЯвных ошибок не нашлось. Удалось проверить: ${found.checked.join(", ")}.`
      : "\nС этого ракурса проверить технику не получилось.";
  }
  return {
    reps: count || null,
    view: analysis.view,
    summary,
    good: found.good,
    issues: found.issues.map(({ title, seen, fix, reps }) => ({ title, seen, fix, reps })),
    next: found.cue || null,
    hidden: found.unseen,
    cameraTip: analysis.view !== profile.view || !count ? profile.cameraTip : null,
    frames: [],
  };
}
