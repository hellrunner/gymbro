// MediaPipe PoseLandmarker: всё грузится из web/vendor по относительным путям, видео никуда не уходит.
import { EMPTY } from "./metrics.js";

const VENDOR = new URL("../../vendor/mediapipe/", import.meta.url);
export const MODEL_FILE = "pose_landmarker_full.task";

let loading = null;
let lastMs = 0;

export function formError(code, message) {
  return Object.assign(new Error(message), { code });
}

const MODEL_ERROR = "Не получилось загрузить модель разбора. Проверь интернет и попробуй ещё раз.";

async function create() {
  const { FilesetResolver, PoseLandmarker } = await import(new URL("vision_bundle.mjs", VENDOR).href);
  const fileset = await FilesetResolver.forVisionTasks(new URL("wasm", VENDOR).href);
  const response = await fetch(new URL(MODEL_FILE, VENDOR));
  if (!response.ok) throw new Error(`model: HTTP ${response.status}`);
  const model = new Uint8Array(await response.arrayBuffer());

  const build = (delegate) => PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: model.slice(), delegate },
    runningMode: "VIDEO",
    numPoses: 2, // в зале в кадре бывают посторонние
  });
  const warm = (landmarker) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    canvas.getContext("2d").fillRect(0, 0, 256, 256);
    landmarker.detectForVideo(canvas, (lastMs += 1));
    return landmarker;
  };

  const pose = { landmarker: null, delegate: "GPU", people: 2 };
  // второй человек в поиске стоит до половины времени кадра: слабый телефон ищет только одного
  pose.setPeople = async (count) => {
    if (pose.people === count) return;
    pose.people = count;
    await pose.landmarker.setOptions({ numPoses: count });
  };
  pose.useCpu = async () => {
    pose.landmarker?.close();
    pose.landmarker = null;
    pose.delegate = "CPU";
    pose.landmarker = warm(await build("CPU"));
    pose.people = 2;
  };
  try {
    pose.landmarker = warm(await build("GPU"));
  } catch {
    await pose.useCpu();
  }
  return pose;
}

/** Один общий экземпляр на всё приложение; после ошибки можно пробовать заново. */
export function loadPose() {
  loading ??= create().catch((error) => {
    loading = null;
    console.warn("pose:", error);
    throw formError("model", MODEL_ERROR);
  });
  return loading;
}

/** Держится того же человека: крупный, хорошо видимый и там же, где был раньше. */
export class Picker {
  center = null;

  pick(people) {
    if (!people.length) return null;
    const weight = (p) => {
      const seen = [];
      for (let i = 0; i < 33; i++) if (p[i * 4 + 3] > 0.5) seen.push([p[i * 4], p[i * 4 + 1]]);
      if (seen.length < 2) return 0;
      const size = Math.max(...[0, 1].map((k) => {
        const values = seen.map((s) => s[k]);
        return Math.max(...values) - Math.min(...values);
      }));
      if (!this.center) return size;
      const [x, y] = middle(p);
      const shift = Math.hypot(x - this.center[0], y - this.center[1]);
      return size / (1 + (shift / Math.max(size, 1)) * 3);
    };
    let best = people[0], bestWeight = weight(people[0]);
    for (const person of people.slice(1)) {
      const value = weight(person);
      if (value > bestWeight) [best, bestWeight] = [person, value];
    }
    this.center = middle(best);
    return best;
  }
}

function middle(p) {
  const torso = [11, 12, 23, 24];
  return [0, 1].map((k) => torso.reduce((sum, i) => sum + p[i * 4 + k], 0) / 4);
}

/** Кадр (пиксели width x height) главного человека или EMPTY. timeMs - любое растущее время. */
export async function detect(pose, image, timeMs, width, height, picker) {
  lastMs = Math.max(Math.round(timeMs), lastMs + 1);
  let result;
  try {
    result = pose.landmarker.detectForVideo(image, lastMs);
  } catch (error) {
    if (pose.delegate === "CPU") throw error;
    await pose.useCpu(); // GPU создался, но не работает
    result = pose.landmarker.detectForVideo(image, (lastMs += 1));
  }
  const people = result.landmarks.map((points) => {
    const frame = new Float64Array(132);
    points.forEach((p, i) => frame.set([p.x * width, p.y * height, p.z * width, p.visibility ?? 0], i * 4));
    return frame;
  });
  return picker.pick(people) ?? EMPTY;
}
