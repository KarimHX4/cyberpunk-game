// Sauvegarde locale (records, médailles, vaisseau, NéoBits, améliorations,
// classement des courses en mode Poursuite, réglages).
const KEY = 'neon-pursuit.v2';

const DEFAULT = {
  best: {},
  medals: {},
  ship: 'spinner',
  seenShips: ['spinner'],
  tutorial: false,
  coins: 0,
  upgrades: {},
  runs: [],
  survivalDistrict: 0,
  settings: { sound: true, music: true, haptics: true, bloom: true, rain: 1, sens: 1 },
};

export function loadSave() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULT);
    const s = JSON.parse(raw);
    return { ...structuredClone(DEFAULT), ...s, upgrades: { ...(s.upgrades || {}) }, runs: Array.isArray(s.runs) ? s.runs : [], settings: { ...DEFAULT.settings, ...(s.settings || {}) } };
  } catch (_) {
    return structuredClone(DEFAULT);
  }
}

export function writeSave(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch (_) {
    // Stockage plein ou indisponible : on garde la partie en mémoire.
    try {
      const lite = { ...s };
      localStorage.setItem(KEY, JSON.stringify(lite));
    } catch (__) { /* rien */ }
  }
}

export function totalStars(s) {
  return Object.values(s.medals).reduce((a, b) => a + b, 0);
}

/** Ajoute une course au classement (10 meilleures, au score). Renvoie son rang (1 = record) ou 0. */
export function addRun(s, run) {
  s.runs.push(run);
  s.runs.sort((a, b) => b.score - a.score);
  s.runs = s.runs.slice(0, 10);
  const i = s.runs.indexOf(run);
  return i >= 0 ? i + 1 : 0;
}
