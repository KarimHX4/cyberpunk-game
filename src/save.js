// Sauvegarde locale (records, médailles, fantômes, skin, réglages).
const KEY = 'neon-courier.v1';

const DEFAULT = {
  best: {},
  medals: {},
  ghosts: {},
  skin: 'courier',
  seenSkins: ['courier'],
  tutorial: false,
  settings: { sound: true, music: true, haptics: true, bloom: true, rain: 1, sens: 1 },
};

export function loadSave() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULT);
    const s = JSON.parse(raw);
    return { ...structuredClone(DEFAULT), ...s, settings: { ...DEFAULT.settings, ...(s.settings || {}) } };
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
      const lite = { ...s, ghosts: {} };
      localStorage.setItem(KEY, JSON.stringify(lite));
    } catch (__) { /* rien */ }
  }
}

export function totalStars(s) {
  return Object.values(s.medals).reduce((a, b) => a + b, 0);
}
