// Таймер отдыха. Считает от времени окончания, поэтому переживает сворачивание и перезагрузку.

const LATE_MS = 3000;

let audio = null;

/** Браузер разрешает звук только после жеста пользователя. */
export function unlockSound() {
  const Context = window.AudioContext ?? window.webkitAudioContext;
  if (!Context) return;
  try {
    audio ??= new Context();
    if (audio.state === "suspended") audio.resume();
  } catch {
    audio = null;
  }
}

export function beep(times = 3) {
  if (!audio || audio.state !== "running") return;
  for (let i = 0; i < times; i += 1) {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    const at = audio.currentTime + i * 0.22;
    oscillator.frequency.value = i === times - 1 ? 1320 : 880;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.4, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(at);
    oscillator.stop(at + 0.2);
  }
}

export function createTimer({ storage, key, onAlarm, onChange }) {
  let state = null;
  try {
    state = JSON.parse(storage.getItem(key));
  } catch {
    state = null;
  }
  let interval = null;

  const save = () => {
    try {
      if (state) storage.setItem(key, JSON.stringify(state));
      else storage.removeItem(key);
    } catch { /* таймер поживёт в памяти */ }
  };

  function view() {
    if (!state) return null;
    const left = state.end - Date.now();
    return { left: Math.max(0, Math.ceil(left / 1000)), done: left <= 0, ago: Math.floor(-left / 1000), total: state.total };
  }

  function tick() {
    const now = view();
    if (now?.done && !state.alarmed) {
      state.alarmed = true;
      save();
      // Если вернулись сильно позже, сигналить уже незачем.
      if (now.ago * 1000 <= LATE_MS) onAlarm();
    }
    if (!state || state.alarmed) {
      clearInterval(interval);
      interval = null;
    }
    onChange(view());
  }

  function run() {
    interval ??= setInterval(tick, 250);
    tick();
  }

  const set = (next) => {
    state = next;
    save();
    clearInterval(interval);
    interval = null;
    if (state) run();
    else onChange(null);
  };

  return {
    view,
    snapshot: () => state,
    resume: (saved) => set(saved),
    refresh: () => (state ? run() : onChange(null)),
    start: (seconds) => set({ end: Date.now() + seconds * 1000, total: seconds }),
    add(seconds) {
      if (!state) return;
      const end = Math.max(state.end, Date.now()) + seconds * 1000;
      set({ end, total: state.total + seconds });
    },
    stop: () => set(null),
  };
}
