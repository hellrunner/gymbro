// Какие блины повесить на одну сторону штанги и как это нарисовать.

import { s as svg } from "./ui.js";
import { number } from "./ui.js";

export const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];

/** Блины на сторону. exact=false: такой вес не набрать, total - ближайший снизу. */
export function platesFor(total, bar) {
  if (total < bar) return { side: [], total: bar, exact: false, below: true };
  // Считаем в сотых долях, чтобы 1,25 не копил ошибку.
  let left = Math.round(((total - bar) / 2) * 100);
  const side = [];
  for (const plate of PLATES) {
    while (left >= plate * 100) {
      side.push(plate);
      left -= plate * 100;
    }
  }
  const loaded = bar + 2 * side.reduce((a, b) => a + b, 0);
  return { side, total: loaded, exact: left === 0, below: false };
}

export function plateText(total, bar) {
  const { side, total: loaded, exact, below } = platesFor(total, bar);
  if (below) return `Меньше пустого грифа (${number(bar)} кг)`;
  const list = side.length ? `На сторону: ${side.map(number).join(" + ")}` : "Пустой гриф";
  return exact ? list : `Ровно не набрать, ближайший ${number(loaded)} кг. ${list}`;
}

const HEIGHT = { 25: 52, 20: 52, 15: 46, 10: 40, 5: 34, 2.5: 30, 1.25: 28 };
const WIDTH = { 25: 32, 20: 30, 15: 26, 10: 24, 5: 20, 2.5: 17, 1.25: 17 };

/** Рукав грифа с блинами одной стороны. */
export function drawPlates(total, bar) {
  const { side } = platesFor(total, bar);
  const root = svg("svg", {
    class: "barbell", viewBox: "0 0 358 56", preserveAspectRatio: "xMinYMid meet",
    role: "img", "aria-label": plateText(total, bar),
  });
  root.append(
    svg("rect", { class: "shaft", x: 0, y: 25, width: 358, height: 6, rx: 2 }),
    svg("rect", { class: "collar", x: 36, y: 17, width: 8, height: 22, rx: 2 }),
  );
  let x = 46;
  // Очень тяжёлый вес сжимаем, чтобы все блины остались на рисунке.
  const wanted = side.reduce((a, p) => a + WIDTH[p] + 2, 0);
  const scale = Math.min(1, 308 / Math.max(wanted, 1));
  for (const plate of side) {
    const width = WIDTH[plate] * scale;
    const height = HEIGHT[plate];
    const name = String(plate).replace(".", "-");
    root.append(svg("rect", { class: `plate p${name}`, x, y: 28 - height / 2, width, height, rx: 3 }));
    if (scale === 1) {
      root.append(svg("text", {
        class: `plate-label p${name}`, x: x + width / 2, y: 28,
        transform: `rotate(-90 ${x + width / 2} 28)`,
      }, number(plate)));
    }
    x += width + 2 * scale;
  }
  return root;
}
