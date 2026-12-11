'use strict';

window.GTA = window.GTA || {};

GTA.CENTER = { lon: 6.150, lat: 46.2030 };
GTA.BBOX = { s: 46.180, w: 6.122, n: 46.215, e: 6.180 };
GTA.OVERPASS = 'https://overpass.osm.ch/api/interpreter';

GTA.LAWS = [
  { id: 'guinea', titre: 'Cobaye solitaire', texte: 'Posséder un seul cobaye est une maltraitance animale : c\u2019est un animal social.', ref: 'Art. 193 OPAn (TSchV) \u2014 R\u00c9EL', amende: 200, etoiles: 1 },
  { id: 'honk', titre: 'Klaxon injustifi\u00e9', texte: 'Interdiction de faire usage de l\u2019avertisseur sans n\u00e9cessit\u00e9 en localit\u00e9.', ref: 'Art. 105 LCR \u2014 R\u00c9EL', amende: 100, etoiles: 1 },
  { id: 'litter', titre: 'D\u00e9chet jet\u00e9 par la fen\u00eatre du v\u00e9hicule', texte: 'Jeter des objets ou liquides depuis un v\u00e9hicule est interdit.', ref: 'Art. 26a LCR + LInf \u2014 R\u00c9EL', amende: 150, etoiles: 1 },
  { id: 'battery', titre: 'Pile \u00e0 la poubelle', texte: 'Il est interdit de jeter des piles avec les ordures m\u00e9nag\u00e8res : les piles se recyclent.', ref: 'Art. 17 OED \u2014 R\u00c9EL', amende: 150, etoiles: 1 },
  { id: 'jaywalk', titre: 'Traversée hors passage pi\u00e9ton', texte: 'Hors agglom\u00e9ration et \u00e0 moins de 50 m d\u2019un passage prot\u00e9g\u00e9, traverser ailleurs est interdit.', ref: 'Art. 90 al. 4 LCR \u2014 R\u00c9EL', amende: 80, etoiles: 1 },
  { id: 'speed30', titre: 'Excès de vitesse en zone 30', texte: 'En zone de rencontre et zone 30, la vitesse est limit\u00e9e \u00e0 30 km/h (20 en zone de rencontre).', ref: 'Art. 4 LCR / OSTr \u2014 R\u00c9EL', amende: 120, etoiles: 1 },
  { id: 'speed', titre: 'Grand excès de vitesse', texte: 'Vitesse manifestement inadapt\u00e9e. Le cur\u00e9 de ta paroisse est averti par courrier.', ref: 'Art. 4 LCR + R\u00e9gime judiciaire \u2014 R\u00c9EL', amende: 300, etoiles: 2 },
  { id: 'ped_hit', titre: 'L\u00e9sions corporelles par imprudence', texte: 'Tu as bouscul\u00e9 un pi\u00e9ton. Le parquet se prononcera via une amende d\u2019ordre.', ref: 'Art. 117 CP \u2014 R\u00c9EL', amende: 400, etoiles: 2 },
  { id: 'car_hit', titre: 'Dommages \u00e0 un v\u00e9hicule stationn\u00e9', texte: 'D\u00e9gradation de propri\u00e9t\u00e9 d\u2019autrui. Ta police tourne la t\u00eate d\u00e9\u00e7ue.', ref: 'Art. 56 LCR / Art. 126 CP \u2014 R\u00c9EL', amende: 200, etoiles: 1 },
  { id: 'wash', titre: 'Lavage de voiture le dimanche', texte: 'Travaux bruyants le dimanche : la chorale du quartier a d\u00e9pos\u00e9 plainte.', ref: 'R\u00e8glement communal (GE) \u2014 SEMI-R\u00c9EL', amende: 90, etoiles: 1 },
  { id: 'lawn', titre: 'Tonte de pelouse le dimanche', texte: 'Bruit de tonte un jour de repos. Voisins outr\u00e9s.', ref: 'L\u00c9GENDE URBAINE TR\u00c8S POPULAIRE', amende: 60, etoiles: 1 },
  { id: 'flush', titre: 'Chasse d\u2019eau apr\u00e8s 22h', texte: 'Il serait interdit de tirer la chasse apr\u00e8s 22h dans les immeubles anciens.', ref: 'L\u00c9GENDE URBAINE \u2014 LOUFOQUE', amende: 40, etoiles: 1 },
  { id: 'pool', titre: 'Bonnet de bain oubli\u00e9', texte: 'Bonnet de bain obligatoire dans les piscines communales genevoises.', ref: 'R\u00e8glement des piscines \u2014 R\u00c9EL (v\u00e9rifi\u00e9 aux Vernets)', amende: 50, etoiles: 1 },
  { id: 'flower', titre: 'Cueillette dans un parc', texte: 'Il est interdit de cueillir fleurs et plantes dans les parcs communaux.', ref: 'R\u00e8glement communal \u2014 R\u00c9EL', amende: 70, etoiles: 1 },
  { id: 'hazelnut', titre: 'Noisetier cueilli un 1er mai', texte: 'Selon la l\u00e9gende, il est interdit d\u2019arracher des noisetiers le 1er mai.', ref: 'L\u00c9GENDE URBAINE \u2014 TR\u00c8S LOUFOQUE', amende: 30, etoiles: 1 },
  { id: 'stairs', titre: 'Descente d\u2019escalier \u00e0 reculons', texte: 'Une ordonnance ancienne interdirait de descendre les escaliers publics \u00e0 reculons.', ref: 'L\u00c9GENDE URBAINE \u2014 CONTEST\u00c9E', amende: 25, etoiles: 1 }
];

GTA.SPEED_LIMITS = { motorway: 120, trunk: 100, primary: 50, secondary: 50, tertiary: 50, residential: 50, unclassified: 50, living_street: 20, service: 20, pedestrian: 20, living: 20 };

GTA.ROAD_WIDTH = { motorway: 24, trunk: 20, primary: 17, secondary: 14, tertiary: 12, residential: 9.5, unclassified: 9.5, living_street: 8, service: 6, pedestrian: 5, footway: 3, living: 8 };

GTA.ROAD_COLOR = { motorway: '#e892a2', trunk: '#f9b29c', primary: '#fcd6a4', secondary: '#f7fabf', tertiary: '#ffffff', residential: '#ffffff', unclassified: '#ffffff', living_street: '#ccffcc', service: '#ffffff', pedestrian: '#dddddd' };

GTA.BAKED = {
  nodes: {
    100: [6.1448, 46.2042], 101: [6.1495, 46.2058], 102: [6.1512, 46.2065], 103: [6.1526, 46.2075],
    110: [6.1444, 46.2021], 111: [6.1493, 46.2042], 112: [6.1510, 46.2048], 113: [6.1522, 46.2057],
    120: [6.1498, 46.2135], 121: [6.1505, 46.2110],
    130: [6.1435, 46.2058], 131: [6.1490, 46.2068],
    140: [6.1425, 46.2085], 141: [6.1418, 46.2115], 142: [6.1408, 46.2145],
    150: [6.1560, 46.2025], 151: [6.1600, 46.1990], 152: [6.1625, 46.1968],
    160: [6.1500, 46.2032], 161: [6.1517, 46.2027], 162: [6.1540, 46.2016], 163: [6.1535, 46.2038],
    170: [6.1388, 46.1993], 171: [6.1360, 46.2002], 172: [6.1315, 46.1998],
    180: [6.1407, 46.2004], 181: [6.1410, 46.1968], 182: [6.1412, 46.1933],
    183: [6.1450, 46.1998], 184: [6.1450, 46.1935],
    185: [6.1429, 46.2023],
    190: [6.1425, 46.1900], 191: [6.1410, 46.1865], 192: [6.1398, 46.1840],
    200: [6.1520, 46.1927], 201: [6.1580, 46.1921],
    210: [6.1478, 46.2010], 211: [6.1520, 46.2015]
  },
  edges: [
    { n: [100, 101, 102, 103], name: 'Quai des Bergues', cls: 'secondary' },
    { n: [110, 111, 112, 113], name: 'Quai de la Poste', cls: 'secondary' },
    { n: [103, 121, 120], name: 'Quai du Mont-Blanc', cls: 'secondary' },
    { n: [113, 150, 151, 152], name: 'Quai du G\u00e9n\u00e9ral-Guisan', cls: 'primary' },
    { n: [130, 131, 103], name: 'Boulevard du Th\u00e9\u00e2tre', cls: 'secondary' },
    { n: [130, 140, 141, 142], name: 'Rue de Lausanne', cls: 'secondary' },
    { n: [142, 120], name: 'Rue de Lausanne', cls: 'tertiary' },
    { n: [100, 130], name: 'Boulevard James-Fazy', cls: 'tertiary' },
    { n: [101, 130], name: 'Rue des Chaudronniers', cls: 'tertiary' },
    { n: [103, 113], name: 'Pont du Mont-Blanc', cls: 'primary' },
    { n: [102, 112], name: 'Pont des Bergues', cls: 'secondary' },
    { n: [101, 111], name: 'Pont de la Machine', cls: 'secondary' },
    { n: [100, 110], name: 'Pont de la Coulouvreni\u00e8re', cls: 'secondary' },
    { n: [111, 160], name: 'Rue de la Fontaine', cls: 'tertiary' },
    { n: [160, 161], name: 'Grand-Rue', cls: 'living_street' },
    { n: [161, 162], name: 'Cours de Rive', cls: 'tertiary' },
    { n: [113, 163], name: 'Rue de la Corraterie', cls: 'tertiary' },
    { n: [163, 162], name: 'Rue de la Cit\u00e9', cls: 'tertiary' },
    { n: [112, 163], name: 'Rue de la R\u00f4tisserie', cls: 'tertiary' },
    { n: [111, 210], name: 'Rue Saint-L\u00e9ger', cls: 'tertiary' },
    { n: [210, 211], name: 'Promenade des Bastions', cls: 'tertiary' },
    { n: [113, 211], name: 'Boulevard des Philosophes', cls: 'tertiary' },
    { n: [211, 162], name: 'Rue G\u00e9n\u00e9ral-Dufour', cls: 'tertiary' },
    { n: [110, 180], name: 'Boulevard Saint-Georges', cls: 'secondary' },
    { n: [110, 185], name: 'Rue des Bains', cls: 'tertiary' },
    { n: [185, 183], name: 'Rue des Bains', cls: 'tertiary' },
    { n: [180, 181, 182], name: 'Boulevard Carl-Vogt', cls: 'secondary' },
    { n: [183, 180], name: 'Boulevard Georges-Favon', cls: 'secondary' },
    { n: [183, 184], name: 'Boulevard de la Tour', cls: 'secondary' },
    { n: [182, 184], name: 'Rue des Rois', cls: 'tertiary' },
    { n: [184, 190, 191, 192], name: 'Route de Carouge', cls: 'primary' },
    { n: [184, 200, 201], name: 'Avenue de Champel', cls: 'secondary' },
    { n: [110, 170], name: 'Quai de la Jonction', cls: 'secondary' },
    { n: [170, 171, 172], name: 'Rue de Lyon', cls: 'secondary' }
  ],
  water: [
    { type: 'poly', pts: [[6.1555, 46.2068], [6.1524, 46.2066], [6.1497, 46.2050], [6.1446, 46.2029], [6.1390, 46.1993], [6.1300, 46.1985], [6.1300, 46.1975], [6.1395, 46.1983], [6.1450, 46.2018], [6.1500, 46.2040], [6.1528, 46.2056], [6.1557, 46.2058]], water: true, name: 'Le Rh\u00f4ne' },
    { type: 'poly', pts: [[6.1540, 46.2170], [6.1800, 46.2170], [6.1800, 46.1880], [6.1640, 46.1890], [6.1555, 46.1970], [6.1510, 46.2050], [6.1524, 46.2068], [6.1555, 46.2068], [6.1557, 46.2058], [6.1560, 46.2085]], water: true, name: 'Lac L\u00e9man' },
    { type: 'poly', pts: [[6.1480, 46.1880], [6.1420, 46.1930], [6.1385, 46.1990], [6.1375, 46.1982], [6.1410, 46.1922], [6.1472, 46.1872]], water: true, name: 'L\u2019Arve' }
  ],
  parks: [
    { pts: [[6.1412, 46.1936], [6.1448, 46.1936], [6.1448, 46.1996], [6.1412, 46.1996]], name: 'Plaine de Plainpalais' },
    { pts: [[6.1478, 46.1995], [6.1522, 46.2000], [6.1520, 46.2020], [6.1476, 46.2015]], name: 'Promenade des Bastions' },
    { pts: [[6.1520, 46.2050], [6.1548, 46.2050], [6.1548, 46.2062], [6.1520, 46.2062]], name: 'Jardin Anglais' },
    { pts: [[6.1440, 46.2100], [6.1480, 46.2095], [6.1490, 46.2125], [6.1445, 46.2130]], name: 'Parc Moynier' }
  ],
  tpgLines: [
    { id: '12', nom: 'Tram 12 \u2192 Bachet / Moillesulaz', nodes: [192, 191, 190, 184, 183, 180, 110, 111, 101, 102, 103, 131, 130, 140, 141, 142] },
    { id: '17', nom: 'Tram 17 \u2192 Eaux-Vives', nodes: [152, 151, 150, 113] }
  ],
  tpgRoutes: [
    { id: 'V', type: 'bus', loop: [130, 101, 111, 160, 210, 160, 161, 162, 163, 112, 111, 110, 100, 130] },
    { id: '1', type: 'bus', loop: [120, 121, 103, 113, 150, 151, 152] }
  ],
  tpgStops: [
    { node: 192, nom: 'Bachet-de-Pesay' }, { node: 184, nom: 'Plainpalais' },
    { node: 130, nom: 'Cornavin' }, { node: 111, nom: 'Pont de la Machine' },
    { node: 152, nom: 'Eaux-Vives' }, { node: 120, nom: 'Paquis' },
    { node: 192, nom: 'Bachet' }, { node: 182, nom: 'Rue des Rois' }
  ],
  pois: [
    { nom: 'Migros Plainpalais', type: 'migros', lon: 6.1447, lat: 46.1972 },
    { nom: 'Migros Centre Bouchet', type: 'migros', lon: 6.1530, lat: 46.2047 },
    { nom: 'Migros Cornavin', type: 'migros', lon: 6.1428, lat: 46.2052 },
    { nom: 'Denner P\u00e2quis', type: 'denner', lon: 6.1499, lat: 46.2112 },
    { nom: 'Kiosque de la Plaine', type: 'kiosque', lon: 6.1440, lat: 46.1955 },
    { nom: 'Police genevoise \u2014 post\u00e9e', type: 'police', lon: 6.1455, lat: 46.2012 },
    { nom: 'D\u00e9ch\u00e8terie de la Jonction', type: 'decheterie', lon: 6.1395, lat: 46.2008 },
    { nom: 'H\u00f4pitaux universitaires de Gen\u00e8ve', type: 'hopital', lon: 6.1470, lat: 46.1925 },
    { nom: 'Caf\u00e9 de la Machine', type: 'cafe', lon: 6.1490, lat: 46.2038 },
    { nom: 'Gare Cornavin', type: 'gare', lon: 6.1430, lat: 46.2055 },
    { nom: 'Jet d\u2019eau de Gen\u00e8ve', type: 'landmark', lon: 6.1548, lat: 46.2068 },
    { nom: 'Animalerie du Mont-Blanc', type: 'animalerie', lon: 6.1533, lat: 46.2044 },
    { nom: 'Piscine des Vernets', type: 'piscine', lon: 6.1580, lat: 46.1962 }
  ]
};

GTA.TILE_LAYERS = [
  { id: 'off', nom: 'Fond : aucun (rapide)' },
  { id: 'osm', nom: 'Fond : plan OSM', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 18, attribution: '\u00a9 OpenStreetMap contributors (ODbL)' },
  { id: 'swisstopo', nom: 'Fond : carte nationale swisstopo', url: 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-farbe/default/current/3857/{z}/{x}/{y}.jpeg', maxZoom: 18, attribution: 'swisstopo' },
  { id: 'ortho', nom: 'Fond : orthophoto swisstopo', url: 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg', maxZoom: 18, attribution: 'swisstopo' },
  { id: 'sitg', nom: 'Fond : orthophoto SITG', wms: { url: 'https://ge.ch/ags2/services/Orthophotos_2011/MapServer/WMSServer', layers: '0' }, maxZoom: 18, attribution: 'SITG / \u00c9tat de Gen\u00e8ve' }
];
