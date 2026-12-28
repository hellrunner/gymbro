// Кто администратор. Ссылка подписана для одного Telegram ID, проверяем подпись открытым ключом.

import { KEY } from "./admin-key.js";
import * as tg from "./tg.js";

const CODE = /^admin_([A-Za-z0-9_-]{86})$/;

export const isAdminCode = (code) => CODE.test(code ?? "");

async function verify(code, uid) {
  const sign = CODE.exec(code ?? "")?.[1];
  if (!sign || !uid) return false;
  try {
    const algo = { name: "ECDSA", namedCurve: "P-256" };
    const key = await crypto.subtle.importKey("jwk", KEY, algo, false, ["verify"]);
    const bytes = Uint8Array.from(atob(sign.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
    return await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, bytes, new TextEncoder().encode(`gymbro-admin:${uid}`));
  } catch {
    return false;
  }
}

/** Сохранённый доступ проверяем при каждом запуске. На localhost открыт всегда: это демо без настоящих данных. */
export const check = async (store) =>
  location.hostname === "localhost" || verify(store.adminCode(), tg.userId());

/** Принимает ссылку. true - доступ открыт. */
export async function accept(store, code) {
  if (!(await verify(code, tg.userId()))) return false;
  store.setAdminCode(code);
  return true;
}
