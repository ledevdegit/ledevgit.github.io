# Scan'Sallanches 🏔️

Site type « Scan Paname » pour **Sallanches** (74200) : les trains et cars qui **arrivent et partent** de la gare de Sallanches – Combloux – Mégève (ainsi que Chedde et Saint-Gervais-Le Fayet), les **arrêts de bus** Cars Région Haute-Savoie, et la **disponibilité des MontenVélos** en temps réel.

## Contenu

| Onglet | Données | Source | Fraîcheur |
|---|---|---|---|
| 🚆 Trains | Départs & arrivées de la journée, retards temps réel, lignes TER + **Léman Express (L3)** + TGV | [SNCF « Horaires SNCF »](https://www.data.gouv.fr/datasets/horaires-sncf) (GTFS, ODbL) + [GTFS-RT TripUpdates](https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates) | horaires : quotidien · retards : 5 min |
| 🚌 Bus | 12 arrêts à Sallanches, lignes Cars Région Y81–Y86 | [Cars Région Haute-Savoie](https://www.data.gouv.fr/datasets/reseau-interurbain-cars-region-haute-savoie-74) (GTFS) | quotidien |
| 🚲 MontenVélo | Vélos & places disponibles dans les 24 stations du Pays du Mont-Blanc | [Flux GBFS MontenVélo](https://gbfs.partners.fifteen.eu/gbfs/2.2/mont_blanc/en/gbfs.json) (CCPMB / Fifteen) | 5 min |

> Le réseau local **Montenbus** (transport à la demande) et les skibus ne publient pas de données ouvertes — voir [montenbus.fr](https://www.montenbus.fr).

## Architecture

Site 100 % statique (aucun serveur, aucune clé d'API) :

- `scripts/build_data.py` — télécharge les GTFS + GTFS-RT + GBFS et génère les JSON dans `data/` (parseur protobuf GTFS-RT intégré, zéro dépendance Python).
- `.github/workflows/deploy.yml` — toutes les 5 min : met à jour temps réel (trains + vélos) et déploie sur **GitHub Pages** ; chaque nuit à 4 h 20 : reconstruction complète des horaires.
- `index.html` + `assets/` — interface (HTML/CSS/JS vanilla, sans build).

## Utilisation

Le site est servi via GitHub Pages : **https://ledevdegit.github.io/ledevgit.github.io/scan-sallanches/**

Le workflow **Scan'Sallanches — maj des données** met à jour les retards trains et la disponibilité des MontenVélos toutes les 5 minutes, et reconstruit les horaires complets chaque nuit à 4 h 20 (données committées dans `scan-sallanches/data/`).

Pour forcer une reconstruction complète : onglet **Actions → Scan'Sallanches — maj des données → Run workflow** (cocher « Reconstruction complète »).

En local :

```bash
python scripts/build_data.py        # génère data/*.json (~2 min)
python -m http.server 8000          # http://localhost:8000
```

Site non officiel, sans lien avec la SNCF, la Région Auvergne-Rhône-Alpes ou la CCPMB.
