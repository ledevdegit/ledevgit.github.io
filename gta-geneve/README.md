# Grand Theft Autre : Genève

Un GTA-like complet, 100 % web, situé dans une Genève fidèle : réseau routier **OpenStreetMap réel chargé en direct**, fonds de plan **swisstopo** et **SITG**, véhicules et missions **TPG**, boutiques **Migros / Denner**, police genevoise et... **système de lois suisses, y compris les plus loufoques** (clairement étiquetées RÉEL / LÉGENDE).

## Jouer

Ouvrir `index.html` dans un navigateur (double-clic suffit ; aucune installation, aucun build).
Au lancement, le jeu charge la vraie carte de Genève depuis Overpass (instance suisse `overpass.osm.ch`). Si le réseau est indisponible, une **carte de secours intégrée** (centre-ville simplifié) prend le relais.

## Contrôles

| Touche | Action |
|---|---|
| ZQSD / WASD / flèches | marcher / conduire |
| E ou F | entrer / sortir d'un véhicule, interagir (Migros, police, déchèterie, café...) |
| N | nouvelle mission |
| H | klaxonner (art. 105 LCR !) |
| L | jeter un déchet par la fenêtre (art. 26a LCR — mauvaise idée) |
| K | laver la voiture au bord du Rhône (interdit le dimanche...) |
| J | commettre une infraction administrative douteuse (tonte du dimanche, chasse d'eau après 22h...) |
| C | changer de fond de plan (OSM, carte nationale swisstopo, orthophoto swisstopo, orthophoto SITG, aucun) |
| V | basculer entre vue 2D (carte) et vue 3D (derrière le personnage ou la voiture, molette = zoom caméra) |
| P | pause |
| Molette | zoom |
| Espace | frein à main |

## Contenu

- **Carte réelle** : routes OSM à jour (bbox 46.18–46.215 N / 6.12–6.18 E), Rhône, Arve, Léman, parcs, noms de rues.
- **Fonds de plan officiels** : plan OSM, Carte nationale swisstopo (WMTS 3857), SWISSIMAGE swisstopo, orthophoto SITG (WMS ge.ch).
- **Vue 3D** (touche V) : Three.js, caméra à la troisième personne, routes en volume et bâtiments de Genève extrudés depuis OpenStreetMap, eau et parcs, véhicules et piétons modélisés. Repli automatique sur la 2D si Three.js ne charge pas.
- **TPG** : bus et trams circulent, marquent des arrêts ; mission chauffeur intérimaire.
- **Migros** : livraison Migros Online (missions), courses au Comptoir, Denner, kiosques, cafés, HUG, déchèterie, animalerie, piscine des Vernets, gare Cornavin.
- **Lois suisses** : chaque infraction affiche la loi, sa référence et une **amende d'ordre** (institution typiquement genevoise). Étoiles de recherche 1 à 6, police qui te traque par le réseau routier, interpellation si tu t'arrêtes.
- **Missions** : Livraison Migros Online, Chauffeur TPG, Collecte de piles (art. 17 OED), Vice de procédure (survivre avec 3 étoiles).
- **Économie en CHF**, horloge avec jour de la semaine (le dimanche change les règles !).

## Technique

Vanilla JS + Canvas 2D, sans dépendance ni build. Projection Web Mercator centrée sur Genève ; les entités roulent sur un graphe routier construit depuis OSM (Overpass API, instance suisse). Sons Web Audio (klaxon, sirène).

Crédits données : © OpenStreetMap contributors (ODbL) · swisstopo · SITG / État de Genève. TPG, Migros, Denner, HUG sont cités à titre parodique.

Avertissement : aucune amende d'ordre réelle ne sera émise en jouant. Probablement.
