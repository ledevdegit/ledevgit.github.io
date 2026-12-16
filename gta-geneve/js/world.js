'use strict';

window.GTA = window.GTA || {};

GTA.R = 6378137;

GTA.mercX = function (lon) { return GTA.R * lon * Math.PI / 180; };
GTA.mercY = function (lat) {
  const s = Math.sin(Math.max(-89.9, Math.min(89.9, lat)) * Math.PI / 180);
  return GTA.R * 0.5 * Math.log((1 + s) / (1 - s));
};

GTA.CENTER_X = GTA.mercX(GTA.CENTER.lon);
GTA.CENTER_Y = GTA.mercY(GTA.CENTER.lat);

GTA.toWorld = function (lon, lat) {
  return { x: GTA.mercX(lon) - GTA.CENTER_X, y: GTA.CENTER_Y - GTA.mercY(lat) };
};

GTA.Graph = function () {
  this.nodes = {};
  this.edges = [];
  this.adj = {};
  this.namedEdges = [];
};

GTA.Graph.prototype.addNode = function (id, lon, lat) {
  if (!this.nodes[id]) {
    const p = GTA.toWorld(lon, lat);
    this.nodes[id] = { id: id, lon: lon, lat: lat, x: p.x, y: p.y, adj: [] };
  }
  return this.nodes[id];
};

GTA.Graph.prototype.addEdge = function (nodeIds, pointsWorld, opts) {
  const e = {
    id: this.edges.length,
    a: nodeIds[0],
    b: nodeIds[nodeIds.length - 1],
    nodeIds: nodeIds.slice(),
    pts: pointsWorld,
    name: opts.name || 'rue sans nom',
    cls: opts.cls || 'residential',
    oneway: !!opts.oneway,
    speed: opts.speed || GTA.SPEED_LIMITS[opts.cls] || 50,
    w: GTA.ROAD_WIDTH[opts.cls] || 9.5,
    color: GTA.ROAD_COLOR[opts.cls] || '#ffffff'
  };
  e.len = 0;
  for (let i = 1; i < e.pts.length; i++) {
    e.len += Math.hypot(e.pts[i].x - e.pts[i - 1].x, e.pts[i].y - e.pts[i - 1].y);
  }
  if (e.len < 1) return null;
  this.edges.push(e);
  if (e.name && e.name !== 'rue sans nom' && e.len > 80) this.namedEdges.push(e);
  const na = this.nodes[e.a], nb = this.nodes[e.b];
  na.adj.push({ edge: e, other: e.b, dir: 1 });
  nb.adj.push({ edge: e, other: e.a, dir: -1 });
  return e;
};

GTA.Graph.prototype.nearestNode = function (x, y) {
  let best = null, bd = Infinity;
  for (const id in this.nodes) {
    const n = this.nodes[id];
    const d = (n.x - x) * (n.x - x) + (n.y - y) * (n.y - y);
    if (d < bd) { bd = d; best = n; }
  }
  return best;
};

GTA.Graph.prototype.nearestNodeWithin = function (x, y, maxD) {
  let best = null, bd = maxD * maxD;
  for (const id in this.nodes) {
    const n = this.nodes[id];
    const d = (n.x - x) * (n.x - x) + (n.y - y) * (n.y - y);
    if (d < bd) { bd = d; best = n; }
  }
  return best;
};

GTA.Graph.prototype.pathTo = function (startId, goalId) {
  if (startId === goalId) return [];
  const prev = {}, dist = {}, visited = {};
  const q = [startId];
  dist[startId] = 0;
  while (q.length) {
    let bi = 0;
    for (let i = 1; i < q.length; i++) if (dist[q[i]] < dist[q[bi]]) bi = i;
    const cur = q.splice(bi, 1)[0];
    if (visited[cur]) continue;
    visited[cur] = true;
    if (cur === goalId) break;
    const node = this.nodes[cur];
    for (let i = 0; i < node.adj.length; i++) {
      const a = node.adj[i];
      const nd = dist[cur] + a.edge.len;
      if (dist[a.other] === undefined || nd < dist[a.other]) {
        dist[a.other] = nd;
        prev[a.other] = { from: cur, edge: a.edge, dir: a.dir };
        if (!visited[a.other]) q.push(a.other);
      }
    }
  }
  if (dist[goalId] === undefined) return null;
  const path = [];
  let cur = goalId;
  while (cur !== startId) {
    const p = prev[cur];
    path.unshift({ edge: p.edge, dir: p.dir });
    cur = p.from;
  }
  return path;
};

GTA.Graph.prototype.pointOnEdge = function (edge, t, dir) {
  const target = edge.len * t;
  let acc = 0;
  let i = 0;
  const pts = edge.pts;
  while (i < pts.length - 2 && acc + segLen(pts[i], pts[i + 1]) < target) {
    acc += segLen(pts[i], pts[i + 1]);
    i++;
  }
  const seg = segLen(pts[i], pts[i + 1]) || 1;
  const f = Math.min(1, Math.max(0, (target - acc) / seg));
  const x = pts[i].x + (pts[i + 1].x - pts[i].x) * f;
  const y = pts[i].y + (pts[i + 1].y - pts[i].y) * f;
  let ang = Math.atan2(pts[i + 1].y - pts[i].y, pts[i + 1].x - pts[i].x);
  if (dir < 0) ang += Math.PI;
  const laneOff = (edge.w * 0.25) * (dir > 0 ? 1 : -1);
  const nx = Math.sin(ang), ny = -Math.cos(ang);
  return { x: x + nx * laneOff, y: y + ny * laneOff, ang: ang };
};

function segLen(p, q) { return Math.hypot(q.x - p.x, q.y - p.y); }

GTA.buildBakedGraph = function () {
  const g = new GTA.Graph();
  for (const id in GTA.BAKED.nodes) {
    const c = GTA.BAKED.nodes[id];
    g.addNode(id, c[0], c[1]);
  }
  for (const ed of GTA.BAKED.edges) {
    const pts = ed.n.map(id => ({ x: g.nodes[id].x, y: g.nodes[id].y }));
    g.addEdge(ed.n, pts, { name: ed.name, cls: ed.cls });
  }
  return g;
};

GTA.loadOSM = async function () {
  const b = GTA.BBOX;
  const bb = `(${b.s},${b.w},${b.n},${b.e})`;
  const qRoads = `[out:json][timeout:60];(way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|service)$"]${bb};);out geom qt;`;
  const qPois = `[out:json][timeout:60];(node["highway"="bus_stop"]${bb};node["railway"="tram_stop"]${bb};node["shop"~"^(supermarket|convenience|kiosk|department_store|alcohol|beverages)$"]["name"]${bb};node["amenity"~"^(police|fuel|hospital|pharmacy|cafe)$"]["name"]${bb};);out center qt;`;
  const qBld = `[out:json][timeout:60];(way["building"]${bb};);out geom qt;`;

  const query = async (q) => {
    const res = await fetch(GTA.OVERPASS + '?data=' + encodeURIComponent(q));
    if (!res.ok) throw new Error('overpass ' + res.status);
    return res.json();
  };

  const [roadsR, poisR, bldR] = await Promise.allSettled([query(qRoads), query(qPois), query(qBld)]);
  const g = new GTA.Graph();

  if (roadsR.status === 'fulfilled' && roadsR.value.elements && roadsR.value.elements.length > 50) {
    for (const w of roadsR.value.elements) {
      if (!w.geometry || w.geometry.length < 2) continue;
      const tags = w.tags || {};
      const cls = tags.highway || 'residential';
      if (cls === 'service' && tags.service === 'driveway') continue;
      const aId = 'n' + w.nodes[0], bId = 'n' + w.nodes[w.nodes.length - 1];
      const A = w.geometry[0], B = w.geometry[w.geometry.length - 1];
      g.addNode(aId, A.lon, A.lat);
      g.addNode(bId, B.lon, B.lat);
      const ids = [aId];
      const pts = [];
      for (const p of w.geometry) {
        const wp = GTA.toWorld(p.lon, p.lat);
        pts.push(wp);
      }
      pts[0] = { x: g.nodes[aId].x, y: g.nodes[aId].y };
      pts[pts.length - 1] = { x: g.nodes[bId].x, y: g.nodes[bId].y };
      ids.push(bId);
      g.addEdge(ids, pts, {
        name: tags.name || '',
        cls: cls,
        oneway: tags.oneway === 'yes',
        speed: tags.maxspeed ? parseInt(tags.maxspeed) || 50 : undefined
      });
    }
  } else {
    throw new Error('osm roads indisponibles');
  }

  const pois = [];
  if (poisR.status === 'fulfilled' && poisR.value.elements) {
    for (const el of poisR.value.elements) {
      const t = el.tags || {};
      if (!t.name) continue;
      let lon = el.lon, lat = el.lat;
      if (el.center) { lon = el.center.lon; lat = el.center.lat; }
      if (lon === undefined) continue;
      let type = 'shop';
      if (t.highway === 'bus_stop') type = 'tpg_stop';
      else if (t.railway === 'tram_stop') type = 'tpg_stop';
      else if (t.amenity === 'police') type = 'police';
      else if (t.amenity === 'fuel') type = 'fuel';
      else if (t.amenity === 'hospital') type = 'hopital';
      else if (t.amenity === 'cafe') type = 'cafe';
      else if (/Migros/i.test(t.name)) type = 'migros';
      else if (/Denner/i.test(t.name)) type = 'denner';
      else if (t.shop === 'kiosk') type = 'kiosque';
      pois.push({ nom: t.name, type: type, lon: lon, lat: lat });
    }
  }
  const buildings = [];
  if (bldR.status === 'fulfilled' && bldR.value.elements) {
    for (const w of bldR.value.elements) {
      if (!w.geometry || w.geometry.length < 3) continue;
      const pts = w.geometry.map(p => GTA.toWorld(p.lon, p.lat));
      const t = w.tags || {};
      let h = parseFloat(t.height);
      if (!h && t['building:levels']) h = parseFloat(t['building:levels']) * 3;
      if (!h || h < 3) h = 5 + Math.random() * 12;
      buildings.push({ pts: pts, h: Math.min(h, 60) });
    }
  }
  return { graph: g, pois: pois, buildings: buildings };
};

GTA.TileLayer = function (layerDef) {
  this.def = layerDef;
  this.cache = new Map();
  this.maxZoom = layerDef.maxZoom || 18;
};

GTA.TileLayer.prototype.urlFor = function (z, x, y) {
  if (this.def.url) {
    return this.def.url.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  }
  if (this.def.wms) {
    const n = Math.PI * 2 * GTA.R;
    const x0 = -n / 2 + x * (n / Math.pow(2, z));
    const x1 = x0 + n / Math.pow(2, z);
    const y1 = n / 2 - y * (n / Math.pow(2, z));
    const y0 = y1 - n / Math.pow(2, z);
    const toLon = (mx) => (mx / GTA.R) * 180 / Math.PI;
    const toLat = (my) => (2 * Math.atan(Math.exp(my / GTA.R)) - Math.PI / 2) * 180 / Math.PI;
    const bb = [toLon(x0), toLat(y0), toLon(x1), toLat(y1)].join(',');
    return this.def.wms.url +
      '?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=' + this.def.wms.layers +
      '&STYLES=default&CRS=EPSG:3857&BBOX=' + bb +
      '&WIDTH=256&HEIGHT=256&FORMAT=image%2Fjpeg';
  }
  return null;
};

GTA.TileLayer.prototype.get = function (z, x, y) {
  const key = z + '/' + x + '/' + y;
  let img = this.cache.get(key);
  if (img !== undefined) return img;
  img = new Image();
  img.decoding = 'async';
  img.src = this.urlFor(z, x, y);
  this.cache.set(key, img);
  if (this.cache.size > 400) {
    const it = this.cache.keys();
    for (let i = 0; i < 100; i++) {
      const k = it.next().value;
      this.cache.delete(k);
    }
  }
  return img;
};
