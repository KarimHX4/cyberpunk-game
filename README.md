# NEON COURIER

Coursier parkour sur les toits d'une mégapole cyberpunk sous la pluie, inspirée de *Blade Runner* et *Cyberpunk 2077*. Rendu en **sprite stacking** pixel art. Pensé pour le mobile, avec des parties de 10 à 40 secondes.

## Le jeu

Tu es coursier. Chaque contrat consiste à livrer un colis d'un toit à un autre le plus vite possible, à travers les toits, les passerelles, les barrières laser et les panneaux publicitaires. La balise de livraison est visible de loin et une boussole t'y guide quand elle sort de l'écran.

- **3 quartiers × 3 contrats** : Kabuki (néons roses, pluie battante), Zone Ambre (brume orange), Spire (tours corpo glacées).
- **Médailles bronze / argent / or** sur chaque contrat. Les étoiles gagnées débloquent les quartiers et **7 tenues** (Coursier, Samouraï, Netrunner, Réplicant, Chrome, Oni, Légende).
- **Fantôme** : ton meilleur passage court à côté de toi.
- **Flow** : enchaîner sauts, escalades, glissades et roulades augmente la vitesse max, intensifie la traînée lumineuse et fait monter la musique. Un choc le fait retomber.
- Chute dans la rue : réapparition un peu en arrière, avec 1,5 s de pénalité.

## Contrôles

| Geste | Action |
| --- | --- |
| Glisser ← → | Tourner (le coureur avance tout seul) |
| Toucher bref | Sauter (plus d'élan = saut plus long) |
| Glisser ↓ | Glissade (sous les lasers et les panneaux) |
| Glisser ↑ | Escalader un mur |

Les obstacles bas sont franchis automatiquement. En plein saut, le coureur s'agrippe aux rebords à portée. Au clavier : flèches ou ZQSD/WASD, espace pour sauter.

## Lancer le jeu

Aucune dépendance et aucune compilation : ce sont des modules ES natifs.

```bash
python3 -m http.server 8000
# puis ouvrir http://localhost:8000
```

Pour y jouer sur téléphone, active **GitHub Pages** (Settings → Pages → branche `main`, dossier `/`). Ouvre ensuite l'URL sur le téléphone et fais « Ajouter à l'écran d'accueil » : le jeu se lance alors en plein écran, en portrait.

## Technique

- **Sprite stacking** (`src/stack.js`, `src/models.js`) : chaque objet 3D (coureur, voitures volantes, clims, antennes, citernes, panneaux, enseignes, koï holographique) est une pile de tranches 2D générées depuis une fonction voxel. Chaque tranche est dessinée tournée selon la caméra et décalée d'un pixel vers le haut.
- **Immeubles** : la même projection, mais chaque façade est pré-calculée en une texture (une ligne par tranche). Cela donne le même rendu que des centaines de tranches, en un seul appel de dessin par face, ce qui divise environ par 3 à 4 le temps de rendu sur mobile.
- **Ville procédurale** (`src/city.js`) : générée à partir d'une graine, donc identique pour tout le monde. Les contrats sont choisis par un algorithme de Dijkstra sur le graphe des toits atteignables, et les temps des médailles sont calculés à partir de la longueur du chemin.
- **Rendu** (`src/render.js`) : basse résolution interne agrandie au pixel près. Il comprend un tri en profondeur, la découpe des immeubles qui masqueraient le coureur, une passe additive pour les néons, de la pluie avec éclaboussures, des éclairs, du bloom et un effet de glitch.
- **Son** (`src/audio.js`) : tout est synthétisé avec Web Audio, sans aucun fichier : une nappe façon années 80 par quartier, la pluie, des arpèges qui suivent le flow et les bruitages.
- **Sauvegarde** locale (`localStorage`) : records, médailles, fantômes, tenue et réglages.

## Outil de test

`tools/route-bot.js` joue automatiquement les 9 contrats en accéléré pour vérifier qu'ils sont tous faisables et que les temps des médailles sont cohérents :

```js
import('/tools/route-bot.js').then((m) => m.runBot()).then(console.table)
```
