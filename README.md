# NEON PURSUIT

Course-poursuite en spinner entre les tours d'une mégapole cyberpunk sous la pluie, inspirée de *Blade Runner* et *Cyberpunk 2077*. Le rendu est en **sprite stacking** pixel art, avec une vue plongeante en perspective. Le jeu est pensé pour le mobile, avec des missions de 15 secondes à 2 minutes.

## Le jeu

Tu pilotes un spinner, une voiture volante, à l'altitude des toits. Les tours qui percent le ciel sont tes obstacles et la police te prend en chasse.

- **Traque** : un fuyard file entre les tours en larguant des mines. Colle-le et abats-le avant qu'il ne te sème.
- **Fuite** : passe une série de balises pendant que les drones et les intercepteurs de police te harcèlent.
- **Boss** : descends un croiseur corporatiste avec ses tourelles, ses salves circulaires et ses escadrilles.

Il y a **3 quartiers** (Kabuki, Zone Ambre, Spire) de 3 missions chacun, avec des médailles bronze, argent et or au chrono. Les étoiles débloquent les quartiers suivants et **7 spinners** dans le hangar.

## Contrôles (un pouce)

| Geste | Action |
| --- | --- |
| Glisser ← → | Piloter (le vaisseau avance tout seul) |
| Toucher bref | Boost, avec invincibilité pendant le boost (esquive les tirs) |
| Glisser ↓ | Volte-face |
| Glisser ↑ | Salve de 6 missiles à tête chercheuse (quand la jauge est pleine) |

Le tir est automatique sur ce qui se trouve devant toi. **Frôler les tours** recharge le boost et les missiles, mais les percuter coûte du bouclier. Au clavier : flèches ou ZQSD/WASD, espace pour le boost.

## Lancer le jeu

Aucune dépendance et aucune compilation : ce sont des modules ES natifs.

```bash
python3 -m http.server 8000
# puis ouvrir http://localhost:8000
```

Pour y jouer sur téléphone, active **GitHub Pages** (Settings → Pages → branche `main`, dossier `/`). Ouvre ensuite l'URL sur le téléphone et fais « Ajouter à l'écran d'accueil » pour le plein écran.

## Technique

- **Sprite stacking** (`src/stack.js`, `src/models.js`) : chaque véhicule et chaque objet est une pile de tranches 2D générée depuis une fonction voxel. C'est le cas des spinners, des drones, des intercepteurs, du croiseur et de ses tourelles, des mines, des voitures, des accessoires de toit et du koï holographique.
- **Vue plongeante** (`src/render.js`) : une projection en perspective fait grandir les tours vers la caméra et enfoncer la rue loin en dessous. Elle est combinée à une légère inclinaison qui donne leur relief aux piles. Les façades sont des textures pré-calculées, dessinées en bandes affines pour suivre la perspective. Les vaisseaux s'inclinent en virage en décalant leurs tranches.
- **Ville procédurale** (`src/city.js`) : générée à partir d'une graine, donc identique pour tout le monde. On y trouve des tours obstacles, des immeubles bas en décor, de la circulation aérienne, des hologrammes et des enseignes.
- **Combat** (`src/combat.js`, `src/ship.js`) : l'IA contourne les tours, les drones attaquent en essaim, les intercepteurs éperonnent, le fuyard esquive et largue des mines, et le boss a trois phases.
- **Son** (`src/audio.js`) : tout est synthétisé avec Web Audio : nappe façon années 80, réacteur qui suit la vitesse, tirs, explosions et arpèges qui s'intensifient au contact de l'ennemi.

## Outil de test

`tools/sim.js` joue les 9 missions en accéléré avec un pilote automatique. Il sert à vérifier qu'elles sont faisables et à régler les temps des médailles :

```js
window.__NO_BOOT__ = true;
import('/tools/sim.js').then((m) => m.simAll()).then(console.table)
```
