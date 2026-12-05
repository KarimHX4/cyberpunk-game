# NEON PURSUIT

**▶ Jouer dans le navigateur (téléphone ou PC) : https://karimhx4.github.io/cyberpunk-game/**

**📱 APK Android : [NeonPursuit.apk](https://github.com/KarimHX4/cyberpunk-game/releases/latest/download/NeonPursuit.apk)** (dernière version, toutes les versions dans les [Releases](https://github.com/KarimHX4/cyberpunk-game/releases))

Shoot them up de couloir en spinner, dans les avenues d'une mégapole cyberpunk sous la pluie, inspiré de *Blade Runner* et *Cyberpunk 2077*. Le rendu est en **sprite stacking** pixel art, en vue de poursuite derrière le vaisseau, horizon en haut de l'écran. Le jeu est pensé pour le mobile, avec des niveaux d'une à deux minutes et un mode Poursuite sans fin.

## Le jeu

Ton spinner remonte tout seul une avenue encaissée entre les tours. Tu le déplaces à gauche, à droite, en haut et en bas pour aligner les ennemis, éviter leurs tirs et passer les obstacles.

- **Raid** : vagues de drones en formation, chasseurs qui arrivent dans ton dos, tourelles accrochées aux façades, champs de mines.
- **Assaut** : la même avenue, puis une canonnière blindée à abattre.
- **Boss** : un vaisseau amiral en trois phases (éventails de tirs, anneaux, lasers balayants, spirales, escadrilles).

Les ennemis : drones en formation, chasseurs qui arrivent dans ton dos, tourelles accrochées aux façades, champs de mines, **spinners de police** qui te collent puis te chargent (gyrophares affolés avant l'impact), **barrages de police** avec un seul trou pour passer, **drones kamikazes** qui foncent sur toi (un tonneau les détruit), **drones à bouclier** invulnérables tant que leur champ de force est levé, **tireurs d'élite** dont le laser de visée te suit puis se fige avant le tir, **transporteurs blindés** qui sèment des mines, et **essaims de micro-drones**.

Des passerelles, des panneaux suspendus et des conduites barrent l'avenue : il faut passer dessus, dessous ou à côté. Des bonus verts réparent la coque.

### Mode Poursuite

Une course sans fin : toute la police de la ville est à tes trousses. Le **niveau de recherche** monte toutes les 45 secondes (1 à 5 étoiles, puis « MAX +1, +2… ») : vagues plus serrées et doublées, ennemis plus résistants, tirs plus rapides, vaisseau plus rapide. Une canonnière surgit environ toutes les 70 secondes, et un vaisseau amiral une fois sur trois. On choisit le quartier de la course (Kabuki, Zone Ambre ou Spire), le score cumule la distance et les destructions, et les **10 meilleures courses** sont gardées dans un classement (sur l'appareil).

### NéoBits et atelier

Les **NéoBits** (⬢) se ramassent en course, en lignes à suivre ou lâchés par les ennemis abattus, dans les deux modes. On les garde même si on est abattu. À l'**atelier**, ils achètent des améliorations permanentes à 5 niveaux : Blindage (coque), Canons (cadence, puis 3e canon), Missiles (salves plus fournies, jauge plus rapide), Réacteur (boost), Aimant (attire les NéoBits de plus loin) et Bouclier (absorbe un coup, se recharge).

Le **score** monte avec les destructions. Enchaîner les destructions fait grimper un multiplicateur (jusqu'à ×6) qui se brise si tu es touché. Frôler les tirs ennemis rapporte des points et recharge le boost. Chaque niveau a ses médailles bronze, argent et or au score. Il y a **3 quartiers** de 3 niveaux chacun, chacun avec son architecture et sa vie au sol :

- **Kabuki** : marché de nuit sous la pluie, façades couvertes d'enseignes, foule à parapluies lumineux, étals, guirlandes de lanternes, vapeur, sol mouillé qui reflète les néons.
- **Zone Ambre** : ville fantôme dans la poussière orange, tours éventrées aux poutrelles à nu, tôle rouillée, soleil voilé, sable, épaves, feux de bidons, statues géantes renversées et silhouettes de statues colossales dans la brume, enseignes qui grésillent.
La ville vit autour de toi, à la façon des films *Blade Runner* : écrans vidéo géants animés sur les façades, ascenseurs vitrés qui montent le long des tours, spinners de police qui balaient la rue de leurs projecteurs, passerelles piétonnes où marchent des passants, voitures de police gyrophares allumés dans la circulation, flots de phares à plusieurs étages, colonnes de vapeur, enseignes qui grésillent, torchères qui crachent du feu à l'horizon.

- **Spire** : quartier d'affaires, pyramides illuminées à l'horizon, flèches de verre immenses, passerelles vitrées au-dessus de l'avenue, esplanade quadrillée de lumière, trains maglev, colonnes de lumière.

Les étoiles débloquent les quartiers suivants et **7 vaisseaux de formes différentes** dans le hangar : spinner, intercepteur Kanji, catamaran Netrunner, taxi ambre, aile delta Chrome, Oni à cornes et Légende à aile annulaire.

## Contrôles (un pouce)

| Geste | Action |
| --- | --- |
| Glisser n'importe où | Le vaisseau suit le doigt (gauche, droite, haut, bas) |
| Toucher bref | Tonneau : invulnérable un instant, renvoie les tirs, coûte du boost |
| Bouton MSL ou deux doigts | Salve de 8 missiles à tête chercheuse (quand la jauge est pleine) |

Le tir est automatique, avec une visée assistée sur la cible encadrée.

Sur PC : flèches, ZQSD ou WASD pour bouger (ou cliquer-glisser), espace pour le tonneau, clic pour les missiles.

## Lancer le jeu

Aucune dépendance et aucune compilation : ce sont des modules ES natifs.

```bash
python3 -m http.server 8000
# puis ouvrir http://localhost:8000
```

Le jeu est publié par GitHub Pages (branche `main`, dossier `/`). Sur téléphone, « Ajouter à l'écran d'accueil » le lance en plein écran.

## APK Android

Le workflow `.github/workflows/apk.yml` emballe le jeu dans une appli Android (Capacitor) à chaque mise à jour de `main`, puis publie `NeonPursuit.apk` dans les Releases. Pour l'installer : télécharger l'APK sur le téléphone, l'ouvrir, et autoriser l'installation depuis cette source si Android le demande.

L'APK est signé avec une clé conservée dans le cache de GitHub Actions. Pour une signature définitive (mises à jour toujours installables par-dessus l'ancienne version), ajouter deux secrets au dépôt : `ANDROID_KEYSTORE_B64` (le keystore encodé en base64, alias `neonpursuit`) et `ANDROID_KEYSTORE_PASSWORD`.

## Technique

- **Vue de poursuite** (`src/render.js`) : caméra derrière et au-dessus du vaisseau, projection en perspective avec horizon. La résolution interne (~380 px sur le petit côté) baisse toute seule si l'appareil n'arrive pas à suivre ; l'image est agrandie en lissant. Les ennemis ont un halo coloré et un marqueur de menace pour rester lisibles. Les tours sont des boîtes dont les façades texturées sont dessinées en bandes verticales pour suivre la perspective, avec un brouillard qui augmente avec la distance. Le décor lointain (silhouettes, lumières de la ville) défile avec le cap.
- **Sprite stacking en 3D** (`src/stack.js`, `src/models.js`) : chaque vaisseau est une pile de tranches 2D générée depuis une fonction voxel. Chaque tranche est projetée comme un plan incliné dans la scène, ce qui permet le cap, le tangage et le roulis (tonneau) vus de dos.
- **Avenue procédurale** (`src/corridor.js`) : générée par tronçons à partir d'une graine, avec des virages et des rues transversales. Les tours ont cinq formes (blocs, tours à gradins avec antenne, aiguilles, longues barres, immeubles bas avec panneau sur le toit) et quatre styles de façade (grille de fenêtres, verre, béton brutaliste, façade couverte d'enseignes). Enseignes verticales en saillie, hologrammes géants (danseuse à l'éventail, carpe koï, méduse, emblème), dirigeables publicitaires à projecteurs, circulation aérienne et câbles néon complètent le décor. Tout est calculé en coordonnées « couloir » : la courbure n'existe qu'au rendu.
- **Niveaux** (`src/stage.js`, `src/mission.js`) : le script de chaque niveau (vagues, obstacles, réparations, boss) est tiré d'une graine fixe, donc toujours le même. `Mission` fait tourner un niveau sans affichage : le jeu et le bot de test l'utilisent tel quel.
- **Combat** (`src/combat.js`) : tirs visés, éventails, anneaux, spirales, lasers balayants, missiles à tête chercheuse, frôlements et tirs renvoyés par le tonneau.
- **Son** (`src/audio.js`) : tout est synthétisé avec Web Audio : nappe façon années 80, réacteur, tirs, explosions et arpèges qui s'intensifient pendant le combat.

## Icône

L'icône est dessinée par le moteur du jeu : `tools/icon.html` (servi en local) expose `makeIcons()`, qui renvoie l'icône complète et les deux calques de l'icône adaptative Android (`assets/icon-foreground.png`, `assets/icon-background.png`).

## Outil de test

`tools/sim.js` joue les 9 niveaux en accéléré avec un pilote automatique. Il sert à vérifier qu'ils sont faisables et à régler les scores des médailles (rangés dans `src/districts.js`) :

```js
window.__NO_BOOT__ = true;
// simAll(parties par niveau, réactivité 0-1, esquive des tirs 0-1)
import('/tools/sim.js').then((m) => m.simAll(3, 0.45, 1)).then(console.table)
```
