// Профили упражнений: что считать повтором, откуда снимать, на что смотреть.
// Перенос hlrn_gym/form/profiles.py (faults и checkpoints нужны только Claude, их здесь нет).

export const PROFILES = {
  squat: {
    joint: "knee", start: "high", firstPhase: "eccentric", minRange: 35, view: "side",
    cameraTip: "Снимай строго сбоку, на уровне пояса, чтобы всё тело было в кадре.",
  },
  hinge: {
    joint: "hip", start: "auto", firstPhase: "auto", minRange: 35, view: "side",
    cameraTip: "Снимай строго сбоку, на уровне пояса, чтобы всё тело было в кадре.",
  },
  hip_thrust: {
    joint: "hip", start: "low", firstPhase: "concentric", minRange: 25, view: "side",
    cameraTip: "Снимай сбоку, камера на уровне скамьи, в кадре от головы до стоп.",
  },
  lunge: {
    joint: "knee", start: "high", firstPhase: "eccentric", minRange: 35, view: "side", bothSides: true,
    cameraTip: "Снимай строго сбоку, на уровне пояса, чтобы всё тело было в кадре.",
  },
  bench: {
    joint: "elbow", start: "high", firstPhase: "eccentric", minRange: 40, view: "side",
    cameraTip: "Снимай сбоку и чуть сверху от скамьи, чтобы были видны локти, гриф и стопы.",
  },
  overhead_press: {
    joint: "elbow", start: "low", firstPhase: "concentric", minRange: 40, view: "side",
    cameraTip: "Снимай строго сбоку, на уровне пояса, чтобы всё тело было в кадре.",
  },
  row: {
    joint: "elbow", start: "high", firstPhase: "concentric", minRange: 35, view: "side",
    cameraTip: "Снимай строго сбоку, на уровне пояса, чтобы всё тело было в кадре.",
  },
  vertical_pull: {
    joint: "elbow", start: "high", firstPhase: "concentric", minRange: 40, view: "diagonal",
    cameraTip: "Снимай спереди-сбоку (под 45 градусов), чтобы были видны обе руки и всё тело.",
  },
  curl: {
    joint: "elbow", start: "high", firstPhase: "concentric", minRange: 45, view: "side",
    cameraTip: "Снимай строго сбоку, на уровне пояса, чтобы всё тело было в кадре.",
  },
  generic: {
    joint: "auto", start: "auto", firstPhase: "auto", minRange: 30, view: "side",
    cameraTip: "Снимай строго сбоку, на уровне пояса, чтобы всё тело было в кадре.",
  },
};

export const getProfile = (name) => PROFILES[name] ?? PROFILES.generic;
