// Помощники для DOM. Текст всегда вставляется узлами, без innerHTML.

import * as catalog from "./catalog.js";
import * as tg from "./tg.js";

function fill(element, attrs, children) {
  for (const [name, value] of Object.entries(attrs ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith("on")) element.addEventListener(name.slice(2), value);
    else element.setAttribute(name, value === true ? "" : value);
  }
  element.append(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false));
  return element;
}

export const h = (tag, attrs, ...children) => fill(document.createElement(tag), attrs, children);
export const s = (tag, attrs, ...children) =>
  fill(document.createElementNS("http://www.w3.org/2000/svg", tag), attrs, children);

const ICONS = {
  back: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  up: "M6 15l6-6 6 6",
  down: "M6 9l6 6 6-6",
  gear: "M12 8.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7zM12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1",
  today: "M5 6h14v14H5zM5 10h14M9 3v5M15 3v5",
  list: "M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1",
  camera: "M4 8h4l1.500-2.500h5L16 8h4v11H4zM12 10.5a3 3 0 100 6 3 3 0 000-6z",
  chart: "M4 4v16h16M8 15l3-4 3 2 5-6",
  treat: "M6 12h12l-1.500 8h-9zM6 12a3.500 3.500 0 01.5-6.500 5.600 5.600 0 0111 0A3.500 3.500 0 0118 12",
  together: "M9 11a3.500 3.500 0 100-7 3.500 3.500 0 000 7zM2.500 20c0-4 2.500-6 6.500-6s6.500 2 6.500 6M15.500 4.300a3.500 3.500 0 010 6.400M18 14.500c2.300.8 3.500 2.600 3.500 5.500",
  jar: "M7 3h10v3H7zM7 6c-1.500 1-2 2.500-2 4v8a3 3 0 003 3h8a3 3 0 003-3v-8c0-1.500-.5-3-2-4M9 13h6",
  shield: "M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6zM9 12l2.200 2.200L15.500 10",
  paste: "M8 5H6v15h12V5h-2M9 3h6v4H9zM9 12h6M9 16h4",
  star: "M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z",
  swap: "M4 8h13l-3-3M20 16H7l3 3",
  info: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v6M12 7.5v.5",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  check: "M5 13l4.500 4.500L19 7",
  close: "M6 6l12 12M18 6L6 18",
  flip: "M4 12a8 8 0 0114-5l2 2M20 4v5h-5M20 12a8 8 0 01-14 5l-2-2M4 20v-5h5",
};

export const icon = (name) =>
  s("svg", { class: "icon", viewBox: "0 0 24 24", "aria-hidden": "true" }, s("path", { d: ICONS[name] }));

export const iconButton = (name, label, onclick, extra = "") =>
  h("button", { type: "button", class: `icon-button ${extra}`, "aria-label": label, onclick }, icon(name));

export const button = (label, onclick, kind = "", attrs = {}) =>
  h("button", { type: "button", class: `button ${kind}`, onclick, ...attrs }, label);

// --- числа и даты ---

export const number = (value) => String(Math.round(value * 100) / 100).replace(".", ",");

export function setLabel([weight, reps, timed]) {
  const amount = timed ? `${reps} сек` : String(reps);
  return weight ? `${number(weight)}×${amount}` : amount;
}

export const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export const tons = (kg) => (kg >= 10000 ? `${number(Math.round(kg / 100) / 10)} т` : `${number(Math.round(kg))} кг`);

export const date = (unix, options = { day: "numeric", month: "long" }) =>
  new Date(unix * 1000).toLocaleDateString("ru-RU", options);

export function plural(n, one, few, many) {
  const tens = n % 100;
  const last = n % 10;
  if (tens > 10 && tens < 20) return `${n} ${many}`;
  if (last === 1) return `${n} ${one}`;
  return `${n} ${last > 1 && last < 5 ? few : many}`;
}

// --- гифки и картинки ---

/** Гифка со скелетом, повтором при ошибке и подписью автора. */
export function gif(ex) {
  const box = h("figure", { class: "gif loading" });
  const load = () => {
    box.className = "gif loading";
    const image = h("img", {
      alt: `Как делать: ${ex.name}`, crossorigin: "anonymous", decoding: "async",
      onload: () => { box.className = "gif"; },
      onerror: fail,
    });
    image.src = catalog.gifUrl(ex);
    box.replaceChildren(image, h("figcaption", null, catalog.CREDIT));
  };
  const fail = () => {
    box.className = "gif failed";
    box.replaceChildren(
      h("p", null, "Гифка не загрузилась. Проверь сеть."),
      button("Повторить", load, "small"),
    );
  };
  if (catalog.gifUrl(ex)) load();
  else fail();
  return box;
}

export function thumb(ex) {
  const box = h("span", { class: `thumb ${ex.group && `g-${ex.group}`}` });
  if (!ex.gif) return box;
  const image = h("img", {
    alt: "", loading: "lazy", crossorigin: "anonymous", decoding: "async",
    onerror: () => image.remove(),
  });
  image.src = catalog.thumbUrl(ex);
  box.append(image);
  return box;
}

// --- переключатели ---

export function segmented(label, options, value, onChange) {
  return h("div", { class: "segmented", role: "group", "aria-label": label },
    options.map(([key, title]) =>
      h("button", {
        type: "button", "aria-pressed": String(key === value),
        onclick: () => { tg.haptic("select"); onChange(key); },
      }, title)));
}

/** Кнопка, которая при удержании повторяет действие всё быстрее. */
export function holdButton(name, label, step) {
  let timer = null;
  let count = 0;
  const stop = () => { clearTimeout(timer); timer = null; };
  const repeat = () => {
    count += 1;
    // Через десять повторов шаг крупнее.
    step(count > 10 ? 2 : 1);
    timer = setTimeout(repeat, count > 4 ? 90 : 180);
  };
  const element = iconButton(name, label, (event) => {
    // detail 0 - нажатие с клавиатуры, мышь и палец уже обработаны в pointerdown.
    if (event.detail === 0) step(1);
  }, "step");
  element.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    stop();
    count = 0;
    step(1);
    tg.haptic("tap");
    timer = setTimeout(repeat, 400);
  });
  for (const type of ["pointerup", "pointerleave", "pointercancel"]) element.addEventListener(type, stop);
  element.addEventListener("contextmenu", (event) => event.preventDefault());
  return element;
}

// --- шторки и сообщения ---

const sheets = [];

export const sheetOpen = () => sheets.length > 0;

export function closeSheet() {
  sheets.at(-1)?.();
}

export function closeAllSheets() {
  while (sheets.length) closeSheet();
}

/** Нижняя шторка. Возвращает функцию закрытия. */
export function sheet(title, content, { onClose } = {}) {
  const root = document.getElementById("sheets");
  const opener = document.activeElement;
  const close = () => {
    const index = sheets.indexOf(close);
    if (index < 0) return;
    sheets.splice(index, 1);
    overlay.remove();
    opener?.focus?.();
    onClose?.();
    document.dispatchEvent(new Event("sheetchange"));
  };
  const panel = h("section", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": title, tabindex: "-1" },
    h("header", null, h("h2", null, title), iconButton("close", "Закрыть", close)),
    h("div", { class: "sheet-body" }, content(close)));
  const overlay = h("div", { class: "overlay", onclick: (e) => { if (e.target === overlay) close(); } }, panel);
  overlay.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  root.append(overlay);
  sheets.push(close);
  panel.focus();
  document.dispatchEvent(new Event("sheetchange"));
  return close;
}

export function confirmSheet(title, text, yes) {
  return new Promise((resolve) => {
    let answer = false;
    sheet(title, (close) => [
      h("p", null, text),
      h("div", { class: "row" },
        button("Отмена", close),
        button(yes, () => { answer = true; close(); }, "primary")),
    ], { onClose: () => resolve(answer) });
  });
}

/** Число с кнопками минус и плюс; по нажатию на число открывается клавиатура. */
export function stepper({ label, unit, value, step, min = 0, max, empty = "0", decimals, onChange }) {
  let current = value ?? 0;
  const shown = h("b");
  const caption = h("span", null, unit);
  const paint = () => { shown.textContent = current ? number(current) : empty; };
  const set = (next) => {
    current = Math.min(max, Math.max(min, Math.round(next * 100) / 100));
    paint();
    onChange(current);
  };
  const type = () => {
    const input = h("input", {
      type: "text", inputmode: decimals ? "decimal" : "numeric", class: "number-input",
      "aria-label": label, value: current ? number(current) : "", autocomplete: "off",
    });
    sheet(label, (close) => [
      h("form", {
        onsubmit: (event) => {
          event.preventDefault();
          const typed = Number(input.value.trim().replace(",", ".") || 0);
          if (Number.isFinite(typed) && typed >= 0) set(decimals ? typed : Math.round(typed));
          close();
        },
      }, input, h("button", { type: "submit", class: "button primary big" }, "Готово")),
    ]);
    input.focus();
    input.select();
  };
  paint();
  return h("div", { class: "stepper" },
    holdButton("minus", `${label}: меньше`, (times) => set(current - step * times)),
    h("button", { type: "button", class: "value", "aria-label": `${label}: ввести число`, onclick: type }, shown, caption),
    holdButton("plus", `${label}: больше`, (times) => set(current + step * times)));
}

let toastTimer = null;

export function toast(message, { action, onAction, ms = 4500 } = {}) {
  const host = document.getElementById("toast");
  clearTimeout(toastTimer);
  const hide = () => host.replaceChildren();
  host.replaceChildren(h("div", { class: "toast" },
    h("span", null, message),
    action && button(action, () => { hide(); onAction(); }, "small")));
  toastTimer = setTimeout(hide, ms);
}
