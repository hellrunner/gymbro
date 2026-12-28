// Всё общение с Telegram. Вне Telegram каждая функция тихо ничего не делает.

const SCRIPT = "https://telegram.org/js/telegram-web-app.js?65";
const TIMEOUT_MS = 4000;

let loading = null;

const app = () => window.Telegram?.WebApp ?? null;

/** Открыты ли мы внутри Telegram (видно ещё до загрузки его скрипта). */
export function looksLikeTelegram() {
  return Boolean(
    window.TelegramWebviewProxy || location.hash.includes("tgWebApp") || app()?.initData,
  );
}

/** Грузит скрипт Telegram. Медленная сеть не должна задерживать приложение. */
export function loadTelegram(onLate) {
  if (app()) return Promise.resolve(app());
  let late = false;
  loading ??= new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.onload = () => resolve(app());
    // Нет сети: в следующий раз пробуем заново.
    script.onerror = () => { script.remove(); loading = null; resolve(null); };
    document.head.append(script);
  });
  loading.then((web) => { if (late && web) onLate(); });
  return Promise.race([loading, new Promise((resolve) => setTimeout(() => {
    late = true;
    resolve(app());
  }, TIMEOUT_MS))]);
}

export const isReady = () => Boolean(app());

/** Id пользователя: у каждого аккаунта на устройстве свой локальный кэш. */
export function userId() {
  const known = app()?.initDataUnsafe?.user?.id;
  if (known) return String(known);
  try {
    const data = new URLSearchParams(location.hash.slice(1)).get("tgWebAppData");
    return String(JSON.parse(new URLSearchParams(data).get("user")).id);
  } catch {
    return "";
  }
}

export const userName = () => app()?.initDataUnsafe?.user?.first_name ?? "";

/** Параметр ссылки t.me/бот?startapp=... */
export function startParam() {
  return app()?.initDataUnsafe?.start_param
    ?? new URLSearchParams(location.search).get("tgWebAppStartParam") ?? "";
}

/** Выбор чата с готовым сообщением. false - мы не в Telegram. */
export function share(url, text) {
  if (!has("6.1") || !userId()) return false;
  app().openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`);
  return true;
}

const has = (version) => Boolean(app()?.isVersionAtLeast?.(version));

export const hasBackButton = () => has("6.1") && looksLikeTelegram();

export function colorScheme() {
  if (looksLikeTelegram() && app()?.colorScheme) return app().colorScheme;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Один раз после загрузки скрипта. */
export function setup({ onTheme, onBack }) {
  const web = app();
  if (!web) return;
  web.ready?.();
  web.expand?.();
  if (has("7.7")) web.disableVerticalSwipes?.();
  if (has("6.1")) web.BackButton?.onClick(onBack);
  web.onEvent?.("themeChanged", onTheme);
}

export function paint(background) {
  const web = app();
  if (!web || !has("6.1")) return;
  web.setBackgroundColor?.(background);
  if (has("6.9")) web.setHeaderColor?.(background);
  if (has("7.10")) web.setBottomBarColor?.(background);
}

export function showBack(visible) {
  if (!has("6.1")) return;
  const button = app().BackButton;
  if (visible) button?.show();
  else button?.hide();
}

export function confirmClosing(on) {
  if (!has("6.2")) return;
  if (on) app().enableClosingConfirmation?.();
  else app().disableClosingConfirmation?.();
}

/** kind: tap | select | success | warning */
export function haptic(kind) {
  const feedback = has("6.1") ? app().HapticFeedback : null;
  if (!feedback) return;
  if (kind === "tap") feedback.impactOccurred("light");
  else if (kind === "select") feedback.selectionChanged();
  else feedback.notificationOccurred(kind);
}

/** CloudStorage в виде промисов или null. */
export function cloudStorage() {
  const storage = has("6.9") ? app().CloudStorage : null;
  if (!storage) return null;
  const call = (method, ...args) =>
    new Promise((resolve, reject) => {
      // Колбэк может не прийти вовсе, поэтому нужен свой таймаут.
      const timer = setTimeout(() => reject(new Error("CloudStorage timeout")), 8000);
      storage[method](...args, (error, result) => {
        clearTimeout(timer);
        if (error) reject(new Error(String(error)));
        else resolve(result);
      });
    });
  return {
    getKeys: () => call("getKeys"),
    getItems: (keys) => call("getItems", keys),
    setItem: (key, value) => call("setItem", key, value),
    removeItem: (key) => call("removeItem", key),
  };
}
