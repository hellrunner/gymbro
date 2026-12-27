// Стек экранов в памяти. Адрес не трогаем: в #hash Telegram передаёт свои параметры.

const KEY = "gym:route";

export function createRouter({ render, screens }) {
  let stack = [];

  const save = () => {
    try {
      // params с _ живут только в памяти (файлы, результаты разбора).
      const plain = stack.filter((r) => !r.params?._memory);
      sessionStorage.setItem(KEY, JSON.stringify(plain));
    } catch { /* без восстановления после перезагрузки */ }
  };

  function show({ keepScroll = false } = {}) {
    save();
    render(stack.at(-1), { keepScroll, depth: stack.length });
  }

  return {
    current: () => stack.at(-1),
    depth: () => stack.length,
    restore(fallback) {
      try {
        stack = JSON.parse(sessionStorage.getItem(KEY)).filter((r) => screens[r.name]);
      } catch {
        stack = [];
      }
      if (!stack.length) stack = [{ name: fallback, params: {} }];
      show();
    },
    go(name, params = {}) {
      stack.push({ name, params });
      show();
    },
    replace(name, params = {}) {
      stack[stack.length - 1] = { name, params };
      show();
    },
    reset(...routes) {
      stack = routes.map((r) => (typeof r === "string" ? { name: r, params: {} } : r));
      show();
    },
    back() {
      if (stack.length > 1) stack.pop();
      else stack = [{ name: "home", params: {} }];
      show();
    },
    refresh: () => show({ keepScroll: true }),
  };
}
