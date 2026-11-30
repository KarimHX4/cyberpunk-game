// Atelier : améliorations permanentes achetées avec les NéoBits ramassés en course.
// Elles s'appliquent dans tous les modes (campagne et poursuite).
export const COIN = '⬢';

export const UPGRADES = [
  { id: 'hull', name: 'Blindage', icon: '✚', base: 60, desc: (l) => `Coque ${100 + 15 * l} → ${100 + 15 * (l + 1)}` },
  { id: 'guns', name: 'Canons', icon: '⁞', base: 80, desc: (l) => (l + 1 === 3 ? 'Ajoute un 3e canon central' : `Cadence de tir +${8 * (l + 1)} %`) },
  { id: 'missiles', name: 'Missiles', icon: '◆', base: 70, desc: (l) => `${8 + 2 * (l + 1)} missiles par salve, jauge +${15 * (l + 1)} %` },
  { id: 'boost', name: 'Réacteur', icon: '●', base: 50, desc: (l) => `Boost rechargé +${20 * (l + 1)} %, tonneau moins cher` },
  { id: 'magnet', name: 'Aimant', icon: '⌁', base: 40, desc: (l) => `Attire les NéoBits de plus loin (portée ${9 + 6 * (l + 1)})` },
  { id: 'shield', name: 'Bouclier', icon: '⬡', base: 120, desc: (l) => `Absorbe un coup, recharge en ${42 - 5 * (l + 1)} s` },
];
export const MAX_LEVEL = 5;

export function upgradeCost(u, lvl) {
  return Math.round((u.base * Math.pow(lvl + 1, 1.5)) / 5) * 5;
}

/** Caractéristiques du vaisseau selon les améliorations achetées. */
export function upgradeStats(save) {
  const L = (id) => (save && save.upgrades && save.upgrades[id]) || 0;
  return {
    hullMax: 100 + 15 * L('hull'),
    fireDt: 0.1 * (1 - 0.08 * L('guns')),
    triple: L('guns') >= 3,
    missiles: 8 + 2 * L('missiles'),
    specialMul: 1 + 0.15 * L('missiles'),
    regenMul: 1 + 0.2 * L('boost'),
    rollCost: 30 - 3 * L('boost'),
    magnet: 9 + 6 * L('magnet'),
    shield: L('shield'),
    shieldCd: L('shield') ? 42 - 5 * L('shield') : 0,
  };
}
