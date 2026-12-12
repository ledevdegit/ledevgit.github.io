"use strict";
/* Scan'Sallanches — carte 3D (MapLibre GL) : trains + bus animés, vue cabine. */

const mapState = {
  map: null,
  ready: false,
  visible: false,
  rail: null,
  railPts: [],
  railCum: [],
  trainsMap: null,
  busMap: null,
  bus: null,
  bikes: null,
  speed: 1,
  simBase: Date.now(),
  simT0: Date.now(),
  followKey: null,
  selectedKey: null,
  markers: new Map(),
  showTrains: true,
  showBus: true,
};

const CENTER = [6.6365, 45.9357];

/* ------------------------- géométrie ------------------------- */

function havM(a, b) {
  const R = 6371000;
  const p1 = (a[0] * Math.PI) / 180, p2 = (b[0] * Math.PI) / 180;
  const dp = p2 - p1, dl = ((b[1] - a[1]) * Math.PI) / 180;
  const x = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function polyCum(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + havM(pts[i - 1], pts[i]));
  return cum;
}

function pointAtDist(pts, cum, d) {
  if (d <= 0) return pts[0];
  if (d >= cum[cum.length - 1]) return pts[pts.length - 1];
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid; else hi = mid;
  }
  const t = (d - cum[lo]) / Math.max(1e-9, cum[hi] - cum[lo]);
  return [pts[lo][0] + t * (pts[hi][0] - pts[lo][0]), pts[lo][1] + t * (pts[hi][1] - pts[lo][1])];
}

function bearingDeg(a, b) {
  const la1 = (a[0] * Math.PI) / 180, la2 = (b[0] * Math.PI) / 180;
  const dl = ((b[1] - a[1]) * Math.PI) / 180;
  const y = Math.sin(dl) * Math.cos(la2);
  const x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(dl);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/* ------------------------- temps ------------------------- */

function simNow() {
  return mapState.simBase + (Date.now() - mapState.simT0) * mapState.speed;
}

function rebaseClock() {
  mapState.simBase = simNow();
  mapState.simT0 = Date.now();
}

function epochOfDate(d) {
  const iso = d.length === 8 ? d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6, 8) : d;
  const noon = Date.parse(iso + "T12:00:00Z");
  return Date.parse(iso + "T00:00:00Z") - tzOffsetMs(noon);
}

function parisDateStr(offset) {
  const parts = new Intl.DateTimeFormat("fr-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date(parisDayStart(offset)));
  return parts.replaceAll("-", "");
}

/* ------------------------- trajets / instances ------------------------- */

function rtSeq(tid) {
  return (state.rt && state.rt.all && state.rt.all[tid]) || null;
}

function trainEvents(trip, dateStr) {
  const base = epochOfDate(dateStr);
  const seq = rtSeq(trip.id);
  const aligned = seq && seq.length === trip.stops.length;
  const ev = trip.stops.map((s, i) => {
    let t = base + s[0] * 1000, rt = false, skip = false, delay = null;
    if (aligned) {
      const r = seq[i];
      if (r[2] || r[1]) { t = (r[2] || r[1]) * 1000; rt = true; }
      skip = r[5] === 1;
      delay = Math.round((r[4] || r[3] || 0) / 60);
    }
    return { t, dist: s[1], uic: s[2], rt, skip, delay };
  });
  return ev;
}

function busEvents(trip, dateStr) {
  const base = epochOfDate(dateStr);
  return trip.stops.map((s) => ({ t: base + s[0] * 1000, dist: s[1], uic: null, rt: false, skip: false, delay: null }));
}

const busShapeCum = {};

function shapePts(shapeId) {
  if (!mapState.busMap || !mapState.busMap.shapes[shapeId]) return null;
  if (!busShapeCum[shapeId]) {
    const pts = mapState.busMap.shapes[shapeId];
    busShapeCum[shapeId] = { pts, cum: polyCum(pts) };
  }
  return busShapeCum[shapeId];
}

/* ------------------------- véhicules ------------------------- */

function activeVehicles(now) {
  const out = [];
  const tm = mapState.trainsMap, bm = mapState.busMap;
  if (tm && mapState.showTrains) {
    if (!mapState.railPts.length) return [];
    for (const trip of tm.trips) {
      for (const dateStr of trip.dates) {
        const ev = trainEvents(trip, dateStr);
        if (!ev.length) continue;
        const first = ev[0].t, last = ev[ev.length - 1].t;
        if (now < first - 45 * 60000 || now > last + 8 * 60000) continue;
        out.push({ key: "T|" + trip.id + "|" + dateStr, kind: "train", trip, dateStr, ev });
        break;
      }
    }
  }
  if (bm && mapState.showBus) {
    for (const trip of bm.trips) {
      for (const dateStr of trip.dates) {
        const ev = busEvents(trip, dateStr);
        if (!ev.length) continue;
        const first = ev[0].t, last = ev[ev.length - 1].t;
        if (now < first - 45 * 60000 || now > last + 8 * 60000) continue;
        out.push({ key: "B|" + trip.id + "|" + dateStr, kind: "bus", trip, dateStr, ev });
        break;
      }
    }
  }
  out.sort((a, b) => Math.abs(a.ev[0].t - now) - Math.abs(b.ev[0].t - now));
  return out.slice(0, 45);
}

function vehPose(v, now) {
  const ev = v.ev;
  if (now < ev[0].t) return null;
  const last = ev[ev.length - 1];
  let dist, idx = -1;
  if (now >= last.t) {
    if (now > last.t + 8 * 60000) return null;
    dist = last.dist;
    idx = ev.length - 1;
  } else {
    for (let i = 0; i < ev.length - 1; i++) {
      if (now >= ev[i].t && now < ev[i + 1].t) {
        const t = (now - ev[i].t) / Math.max(1, ev[i + 1].t - ev[i].t);
        dist = ev[i].dist + t * (ev[i + 1].dist - ev[i].dist);
        idx = i;
        break;
      }
    }
    if (idx < 0) return null;
  }
  const line = v.trip.linepts;
  if (!line) return null;
  const dir = ev[ev.length - 1].dist >= ev[0].dist ? 1 : -1;
  const ahead = pointAtDist(line.pts, line.cum, dist + 40 * dir);
  const here = pointAtDist(line.pts, line.cum, dist);
  const brg = bearingDeg(here, ahead);
  return { pos: here, brg, idx, dist };
}

function vehClass(trip, kind) {
  if (kind === "bus") return "veh bus";
  const line = mapState.trainsMap.lines[trip.li] || "";
  if (/^L[1-7]$/.test(line)) return "veh train lex";
  if (/^([PT]\d+I?|TGV.*|INOUI.*)$/.test(line)) return "veh train tgv";
  return "veh train";
}

function makeVehEl(v) {
  const el = document.createElement("div");
  el.className = vehClass(v.trip, v.kind) + (v.key === mapState.selectedKey ? " sel" : "");
  const line = (v.kind === "train" ? mapState.trainsMap.lines[v.trip.li] : mapState.busMap.lines[v.trip.li]) || "";
  el.innerHTML = `<div class="nose"></div><div class="ico">${line}</div>`;
  el.title = v.kind === "bus" ? "Position théorique (horaires)" : "Horaire ajusté temps réel quand disponible";
  el.onclick = (e) => { e.stopPropagation(); selectVehicle(v.key); };
  return el;
}

function renderVehicles() {
  if (!mapState.ready || !mapState.visible) return;
  const now = simNow();
  const act = activeVehicles(now);
  const seen = new Set();
  for (const v of act) {
    seen.add(v.key);
    const lineRef = v.kind === "train" ? { pts: mapState.railPts, cum: mapState.railCum } : shapePts(v.trip.shape);
    v.trip.linepts = lineRef;
    if (!lineRef) continue;
    const pose = vehPose(v, now);
    let m = mapState.markers.get(v.key);
    if (!pose) {
      if (m) { m.marker.remove(); mapState.markers.delete(v.key); }
      continue;
    }
    if (!m) {
      const el = makeVehEl(v);
      const marker = new maplibregl.Marker({ element: el, rotationAlignment: "map", pitchAlignment: "map" })
        .setLngLat([pose.pos[1], pose.pos[0]])
        .setRotation(pose.brg)
        .addTo(mapState.map);
      m = { marker, el, v };
      mapState.markers.set(v.key, m);
    }
    m.marker.setLngLat([pose.pos[1], pose.pos[0]]);
    m.marker.setRotation(pose.brg);
    m.v = v;
    m.pose = pose;
  }
  for (const [key, m] of mapState.markers) {
    if (!seen.has(key)) { m.marker.remove(); mapState.markers.delete(key); }
  }
  updateCamera(now);
  if (mapState.selectedKey) renderVehInfo();
}

function currentPose(key) {
  const m = mapState.markers.get(key);
  return m ? m.pose : null;
}

/* ------------------------- caméra ------------------------- */

function updateCamera(now) {
  if (!mapState.followKey || mapState.mode === "free") return;
  const m = mapState.markers.get(mapState.followKey);
  if (!m || !m.pose) return;
  const cabine = mapState.followKey === mapState.selectedKey && mapState.mode === "cabine";
  const pitch = cabine ? 78 : 62;
  const zoom = cabine ? 16.4 : 14.2;
  mapState.map.jumpTo({ center: [m.pose.pos[1], m.pose.pos[0]], bearing: m.pose.brg, pitch, zoom });
}

function selectVehicle(key) {
  mapState.selectedKey = key;
  mapState.mode = "free";
  for (const [k, m] of mapState.markers) m.el.classList.toggle("sel", k === key);
  renderVehInfo();
}

function clearSelection() {
  mapState.selectedKey = null;
  mapState.followKey = null;
  mapState.mode = "free";
  for (const [, m] of mapState.markers) m.el.classList.remove("sel");
  document.getElementById("veh-info").classList.add("hidden");
}

function followVehicle(key, cabine) {
  mapState.selectedKey = key;
  mapState.followKey = key;
  mapState.mode = cabine ? "cabine" : "follow";
  for (const [k, m] of mapState.markers) m.el.classList.toggle("sel", k === key);
  renderVehInfo();
}

function renderVehInfo() {
  const m = mapState.markers.get(mapState.selectedKey);
  const box = document.getElementById("veh-info");
  if (!m || !m.pose) { box.classList.add("hidden"); return; }
  const v = m.v;
  const src = v.kind === "train" ? mapState.trainsMap : mapState.busMap;
  const line = src.lines[v.trip.li] || "";
  const dest = src.names[v.trip.head] || "";
  const orig = src.names[v.trip.orig] || "";
  const isLex = /^L[1-7]$/.test(line);
  const now = simNow();
  const next = v.ev.slice(m.pose.idx, m.pose.idx + 4)
    .filter((e) => e.t >= now - 60000)
    .map((e) => {
      const near = e.uic && state.trains && state.trains.stations[e.uic];
      return `<li>${fmtTime(e.t)}${near ? " · " + near.label : ""}</li>`;
    }).join("");
  const rtTag = v.kind === "bus"
    ? `<span class="rt-tag theo">position théorique</span>`
    : (v.ev.some((e) => e.rt) ? `<span class="rt-tag rt">temps réel</span>` : `<span class="rt-tag theo">horaire prévu</span>`);
  const delay = v.ev.find((e) => e.delay > 0);
  box.innerHTML =
    `<div class="vi-head"><span class="badge ${isLex ? "lex" : /^([PT]\d+I?|TGV|INOUI)/.test(line) ? "tgv" : v.kind === "bus" ? "busb" : ""}">${line}</span>` +
    `<span class="vi-dest">${dest || ""}</span>${rtTag}<button class="close" id="vi-close">×</button></div>` +
    (orig ? `<div class="vi-sub">en provenance de ${orig}</div>` : "") +
    (delay ? `<div class="vi-sub late">+${delay.delay} min</div>` : "") +
    (next ? `<ul class="vi-stops">${next}</ul>` : "") +
    `<div class="vi-actions">` +
    `<button class="mini" data-act="follow">${mapState.followKey === v.key && mapState.mode === "follow" ? "● suit" : "suivre"}</button>` +
    `<button class="mini" data-act="cabine">${mapState.followKey === v.key && mapState.mode === "cabine" ? "● cabine" : "vue cabine"}</button>` +
    `</div>`;
  box.classList.remove("hidden");
  box.querySelector("#vi-close").onclick = clearSelection;
  box.querySelectorAll("[data-act]").forEach((b) => {
    b.onclick = () => followVehicle(v.key, b.dataset.act === "cabine");
  });
}

/* ------------------------- carte ------------------------- */

function buildStyle() {
  return {
    version: 8,
    glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
    sources: {
      sat: { type: "raster", tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"], tileSize: 256, attribution: "Imagerie © Esri, Maxar, Earthstar Geographics" },
      labels: { type: "raster", tiles: ["https://a.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}@2x.png", "https://b.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}@2x.png"], tileSize: 256, attribution: "© OpenStreetMap · © CARTO" },
      dem: { type: "raster-dem", tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"], encoding: "terrarium", tileSize: 256, attribution: "Terrain: AWS/Mapzen" },
      rail: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      bshapes: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      stops: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    },
    layers: [
      { id: "bg", type: "background", paint: { "background-color": "#0e1420" } },
      { id: "sat", type: "raster", source: "sat", paint: { "raster-saturation": -0.25, "raster-brightness-max": 0.85 } },
      { id: "rail-casing", type: "line", source: "rail", layout: { "line-cap": "round" }, paint: { "line-color": "#0b1526", "line-width": 7, "line-opacity": 0.9 } },
      { id: "rail-line", type: "line", source: "rail", paint: { "line-color": "#7dd3fc", "line-width": 3, "line-opacity": 0.95 } },
      { id: "bshape-line", type: "line", source: "bshapes", paint: { "line-color": "#f59e0b", "line-width": 2, "line-opacity": 0.28, "line-dasharray": [2, 2] } },
      { id: "stop-dots", type: "circle", source: "stops", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 3, 15, 6], "circle-color": "#fbbf24", "circle-stroke-color": "#0b1526", "circle-stroke-width": 1.5, "circle-opacity": 0.9 } },
      { id: "labels", type: "raster", source: "labels", paint: { "raster-opacity": 0.9 } },
    ],
  };
}

function addRailLine() {
  const fc = { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: mapState.railPts.map((p) => [p[1], p[0]]) } };
  mapState.map.getSource("rail").setData(fc);
}

function addBusShapes() {
  const feats = [];
  const bm = mapState.busMap;
  if (bm) {
    const today = parisDateStr(0);
    const seen = new Set();
    for (const t of bm.trips) {
      if (!t.dates.includes(today) || !bm.shapes[t.shape] || seen.has(t.shape)) continue;
      seen.add(t.shape);
      feats.push({ type: "Feature", properties: { line: bm.lines[t.li] || "" }, geometry: { type: "LineString", coordinates: bm.shapes[t.shape].map((p) => [p[1], p[0]]) } });
    }
  }
  mapState.map.getSource("bshapes").setData({ type: "FeatureCollection", features: feats });
}

function addStops() {
  const feats = [];
  if (mapState.bus) {
    for (const s of mapState.bus.stops) {
      feats.push({ type: "Feature", properties: { kind: "bus", id: s.id, name: s.name }, geometry: { type: "Point", coordinates: [s.lon, s.lat] } });
    }
  }
  if (mapState.bikes) {
    for (const s of mapState.bikes.stations) {
      feats.push({ type: "Feature", properties: { kind: "bike", id: s.id, name: s.name, b: s.b, d: s.d }, geometry: { type: "Point", coordinates: [s.lon, s.lat] } });
    }
  }
  mapState.map.getSource("stops").setData({ type: "FeatureCollection", features: feats });
}

function wireMapEvents() {
  const map = mapState.map;
  map.on("dragstart", () => { if (mapState.followKey) { mapState.followKey = null; mapState.mode = "free"; renderVehInfo(); } });
  map.on("click", (e) => {
    const feats = map.queryRenderedFeatures(e.point, { layers: ["stop-dots"] });
    if (!feats.length) return;
    const f = feats[0].properties;
    let html = `<strong>${f.name}</strong>`;
    if (f.kind === "bus" && mapState.bus) {
      const st = mapState.bus.stops.find((s) => s.id === f.id);
      if (st) {
        const now = Date.now();
        const next = st.dep.filter((e2) => e2[0] >= now).slice(0, 4)
          .map((e2) => `<li>${fmtTime(e2[0])} ${mapState.bus.lines[e2[1]]} → ${mapState.bus.names[e2[2]] || ""}</li>`).join("");
        html += `<ul class="vi-stops">${next || "<li>—</li>"}</ul>`;
      }
    } else if (f.kind === "bike") {
      html += `<div class="vi-sub">${f.b} vélo(s) dispo · ${f.d} place(s)</div>`;
    }
    new maplibregl.Popup({ closeButton: true, maxWidth: "260px" }).setLngLat(e.lngLat).setHTML(html).addTo(map);
  });
}

/* ------------------------- contrôles UI ------------------------- */

function wireControls() {
  document.querySelectorAll("#map-controls [data-speed]").forEach((b) => {
    b.onclick = () => {
      mapState.speed = Number(b.dataset.speed);
      rebaseClock();
      document.querySelectorAll("#map-controls [data-speed]").forEach((x) => x.classList.toggle("active", x === b));
    };
  });
  document.getElementById("tg-trains").onclick = (e) => {
    mapState.showTrains = !mapState.showTrains;
    e.currentTarget.classList.toggle("active", mapState.showTrains);
    renderVehicles();
  };
  document.getElementById("tg-bus").onclick = (e) => {
    mapState.showBus = !mapState.showBus;
    e.currentTarget.classList.toggle("active", mapState.showBus);
    renderVehicles();
  };
}

/* ------------------------- init / boucle ------------------------- */

async function loadMapData() {
  const files = ["data/rail.json", "data/trains_map.json", "data/bus_map.json", "data/bus.json", "data/bikes.json"];
  const [rail, trainsMap, busMap, bus, bikes] = await Promise.all(files.map(fetchJSON));
  mapState.rail = rail;
  mapState.railPts = rail.pts;
  mapState.railCum = polyCum(rail.pts);
  mapState.trainsMap = trainsMap;
  mapState.busMap = busMap;
  mapState.bus = bus;
  mapState.bikes = bikes;
}

function onTab(name) {
  if (name === "carte") {
    mapState.visible = true;
    if (mapState.map) mapState.map.resize();
  } else {
    mapState.visible = false;
  }
}

async function initMap() {
  const map = new maplibregl.Map({
    container: "map",
    style: buildStyle(),
    center: CENTER,
    zoom: 12.6,
    pitch: 55,
    bearing: 24,
    maxPitch: 85,
    hash: false,
  });
  mapState.map = map;
  if (map.setFog) {
    map.setFog({ "space-color": "#0b1526", "horizon-color": "#16233c", "sky-color": "#23375c", "sky-horizon-blend": 0.6, "horizon-blend": 0.4 });
  }
  map.on("load", async () => {
    map.setTerrain({ source: "dem", exaggeration: 1.2 });
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
    try {
      await loadMapData();
    } catch (e) {
      console.error(e);
      const box = document.getElementById("map");
      box.insertAdjacentHTML("beforeend", `<div class="map-err">Données carte indisponibles : ${e.message}</div>`);
      return;
    }
    addRailLine();
    addBusShapes();
    addStops();
    wireMapEvents();
    mapState.ready = true;
    renderVehicles();
  });
  wireControls();
  setInterval(renderVehicles, 1000);
  setInterval(() => {
    addBusShapes();
    addStops();
  }, 120000);
}

window.scanMap = { onTab };
initMap();
