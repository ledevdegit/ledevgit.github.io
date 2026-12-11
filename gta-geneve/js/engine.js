'use strict';

window.GTA = window.GTA || {};

(function () {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const mini = document.getElementById('minimap');
  const mctx = mini ? mini.getContext('2d') : null;

  const S = {
    graph: null,
    pois: [],
    buildings: [],
    paused: false,
    chf: 350,
    stars: 0,
    day: 3,
    hour: 10.0,
    cam: { x: 0, y: 0 },
    zoom: 2.6,
    layerIdx: 0,
    keys: {},
    lastCrime: 0,
    lastSpeedCrime: 0,
    lastHonk: 0,
    lastPedCrime: 0,
    lastCarCrime: 0,
    lastRandomLaw: 0,
    missionIdx: 0,
    mission: null,
    piles: [],
    invPiles: 0,
    player: null,
    parked: [],
    myCar: null,
    muted: false,
    traffic: [],
    trams: [],
    peds: [],
    police: [],
    wasted: 0,
    toasts: [],
    lawPopup: null,
    statCrimes: 0,
    statFines: 0,
    hp: 100
  };
  GTA.S = S;
  GTA.canvas = canvas;
  GTA.ctx = ctx;

  GTA.VEHICLE = {
    car: { w: 1.9, l: 4.3, vmax: 38, acc: 9 },
    tpg: { w: 2.5, l: 11.5, vmax: 19, acc: 3.2 },
    tram: { w: 2.3, l: 24, vmax: 15, acc: 2.2 },
    police: { w: 2.0, l: 4.6, vmax: 36, acc: 10 }
  };
  const CAR_COLORS = ['#c0392b', '#2c3e50', '#7f8c8d', '#2980b9', '#8e44ad', '#16a085', '#d35400', '#bdc3c7', '#27ae60'];

  GTA.now = function () { return performance.now() / 1000; };
  GTA.dist = dist;
  GTA.clamp = clamp;
  GTA.rand = rand;
  GTA.pick = pick;
  GTA.dayName = function () { return ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'][S.day % 7]; };
  GTA.isSunday = function () { return S.day === 6; };

  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  GTA.toast = toast;
  function toast(txt, color) {
    S.toasts.unshift({ txt: txt, t: GTA.now(), color: color || '#ddd' });
    if (S.toasts.length > 6) S.toasts.pop();
    renderToasts();
  }

  GTA.renderToasts = renderToasts;
  function renderToasts() {
    const el = document.getElementById('toasts');
    if (!el) return;
    el.innerHTML = '';
    const t = GTA.now();
    for (const to of S.toasts) {
      if (t - to.t > 7) continue;
      const d = document.createElement('div');
      d.className = 'toast';
      d.style.color = to.color;
      d.textContent = to.txt;
      el.appendChild(d);
    }
  }

  GTA.law = law;
  function law(id) {
    const L = GTA.LAWS.find(l => l.id === id);
    if (!L) return;
    S.statCrimes++;
    S.stars = clamp(S.stars + L.etoiles, 0, 6);
    S.lastCrime = GTA.now();
    S.lawPopup = { titre: L.titre, texte: L.texte, ref: L.ref, amende: L.amende, t: GTA.now() };
    GTA.beep(180, 0.25, 'square', 0.05);
    setTimeout(() => GTA.beep(120, 0.3, 'square', 0.05), 140);
    toast('Infraction : ' + L.titre + ' (+' + L.etoiles + '\u2605)', '#ff9d9d');
    GTA.updateHUD();
  }

  GTA.fine = fine;
  function fine(amount, reason) {
    const f = Math.min(S.chf, amount);
    S.chf -= f;
    S.statFines += f;
    toast('Amende d\u2019ordre : CHF ' + f + ' \u2014 ' + reason, '#ffcf7a');
    GTA.updateHUD();
  }

  GTA.Sound = {
    ac: null,
    master: null,
    sirenTimer: null,
    init() {
      if (this.ac) return;
      try {
        this.ac = new (window.AudioContext || window.webkitAudioContext)();
        this.master = this.ac.createGain();
        this.master.gain.value = 0.45;
        this.master.connect(this.ac.destination);
      } catch (e) { this.ac = null; }
    },
    beep(freq, dur, type, vol) {
      if (!this.ac || S.muted) return;
      const o = this.ac.createOscillator(), g = this.ac.createGain();
      const now = this.ac.currentTime;
      o.type = type || 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(Math.max(0.0002, vol || 0.05), now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      o.connect(g); g.connect(this.master || this.ac.destination);
      o.start(now);
      o.stop(now + dur + 0.03);
    },
    setSiren(on) {
      if (on && !this.sirenTimer) {
        let hi = false;
        this.sirenTimer = setInterval(() => { this.beep(hi ? 960 : 660, 0.3, 'sawtooth', 0.015); hi = !hi; }, 450);
      } else if (!on && this.sirenTimer) {
        clearInterval(this.sirenTimer);
        this.sirenTimer = null;
      }
    }
  };
  GTA.beep = function (f, d, t, v) { GTA.Sound.beep(f, d, t, v); };
  GTA.crashSound = function () { GTA.beep(70, 0.18, 'square', 0.06); GTA.beep(45, 0.25, 'sawtooth', 0.05); };

  function makeVehicle(type, x, y, ang) {
    return { type: type, x: x, y: y, ang: ang, speed: 0, w: GTA.VEHICLE[type].w, l: GTA.VEHICLE[type].l, color: type === 'tpg' ? '#f5a800' : type === 'police' ? '#1e50c8' : pick(CAR_COLORS), wrecked: false, tpgLine: type === 'tpg' ? pick(['V', '1', '3', '8', 'J']) : null };
  }

  GTA.bboxEdges = function (graph) {
    for (const e of graph.edges) {
      e.minX = e.pts[0].x; e.maxX = e.pts[0].x;
      e.minY = e.pts[0].y; e.maxY = e.pts[0].y;
      for (const p of e.pts) {
        e.minX = Math.min(e.minX, p.x); e.maxX = Math.max(e.maxX, p.x);
        e.minY = Math.min(e.minY, p.y); e.maxY = Math.max(e.maxY, p.y);
      }
    }
  };

  GTA.spawnTraffic = function () {
    S.traffic = [];
    const edges = S.graph.edges;
    for (let i = 0; i < 70; i++) {
      const e = pick(edges);
      const dir = Math.random() < 0.5 ? 1 : -1;
      const t = Math.random();
      const p = S.graph.pointOnEdge(e, t, dir);
      const v = makeVehicle('car', p.x, p.y, p.ang);
      v.edge = e; v.dir = dir; v.t = t; v.speed = rand(4, 10);
      S.traffic.push(v);
    }
  };

  GTA.spawnPlayerCar = function () {
    S.parked = [];
    const e = GTA.nearestEdgeTo(S.player.x, S.player.y);
    let px = S.player.x + 4, py = S.player.y + 4, ang = 0;
    if (e) {
      let bd = Infinity;
      for (let i = 1; i < e.pts.length; i++) {
        const a = e.pts[i - 1], b = e.pts[i];
        const dx = b.x - a.x, dy = b.y - a.y;
        const ll = dx * dx + dy * dy || 1;
        const f = Math.max(0, Math.min(1, ((S.player.x - a.x) * dx + (S.player.y - a.y) * dy) / ll));
        const cx = a.x + dx * f, cy = a.y + dy * f;
        const d = Math.hypot(S.player.x - cx, S.player.y - cy);
        if (d < bd) { bd = d; px = cx; py = cy; ang = Math.atan2(dy, dx); }
      }
      const laneOff = e.w * 0.25;
      px += Math.sin(ang) * laneOff;
      py += -Math.cos(ang) * laneOff;
    }
    const v = makeVehicle('car', px, py, ang);
    v.parked = true; v.speed = 0;
    S.parked.push(v);
    S.myCar = v;
  };

  function edgeFor(route, i) {
    const a = route[i], b = route[(i + 1) % route.length];
    if (a === undefined || b === undefined) return null;
    for (const e of S.graph.edges) {
      const ids = e.nodeIds || [e.a, e.b];
      for (let k = 0; k < ids.length - 1; k++) {
        if (String(ids[k]) === String(a) && String(ids[k + 1]) === String(b)) return { e: e, dir: 1 };
        if (String(ids[k]) === String(b) && String(ids[k + 1]) === String(a)) return { e: e, dir: -1 };
      }
    }
    return null;
  }
  GTA.edgeFor = edgeFor;

  GTA.remapRoute = function (nodeIds) {
    const out = [];
    for (const id of nodeIds) {
      const bn = GTA.BAKED.nodes[id];
      if (!bn) continue;
      const wp = GTA.toWorld(bn[0], bn[1]);
      const n = S.graph.nearestNodeWithin(wp.x, wp.y, 160);
      if (n) out.push(n.id);
    }
    return out.length >= 3 ? out : null;
  };

  GTA.spawnTPG = function () {
    S.trams = [];
    for (const r of GTA.BAKED.tpgRoutes) {
      GTA.spawnOnRoute(r.loop, 'tpg', 2);
    }
    for (const tl of GTA.BAKED.tpgLines) {
      GTA.spawnOnRoute(tl.nodes, 'tram', 1);
    }
  };

  GTA.spawnOnRoute = function (nodeIds, type, count) {
    const route = GTA.remapRoute(nodeIds);
    if (!route) return;
    let startIdx = -1, seg = null;
    for (let i = 0; i < route.length; i++) {
      const s = edgeFor(route, i);
      if (s) { startIdx = i; seg = s; break; }
    }
    if (startIdx < 0) {
      const bn = GTA.BAKED.nodes[nodeIds[0]];
      if (!bn) return;
      const wp = GTA.toWorld(bn[0], bn[1]);
      const e = GTA.nearestEdgeTo(wp.x, wp.y);
      if (!e) return;
      seg = { e: e, dir: 1 };
      startIdx = 0;
    }
    for (let k = 0; k < count; k++) {
      const p = S.graph.pointOnEdge(seg.e, rand(0.1, 0.9), seg.dir);
      const v = makeVehicle(type, p.x, p.y, p.ang);
      v.route = route; v.routeIdx = startIdx; v.dir = seg.dir; v.edge = seg.e; v.t = 0; v.speed = 0; v.stopT = 0;
      S.trams.push(v);
    }
  };

  function makePed(nearPlayer) {
    let x, y;
    if (nearPlayer && S.player) {
      x = S.player.x + rand(-250, 250);
      y = S.player.y + rand(-250, 250);
    } else {
      const e = pick(S.graph.edges);
      const p = S.graph.pointOnEdge(e, Math.random(), 1);
      x = p.x + rand(-12, 12); y = p.y + rand(-12, 12);
    }
    return { x: x, y: y, ang: rand(0, Math.PI * 2), speed: rand(0.8, 1.6), down: false, downT: 0, color: pick(['#e74c3c', '#2ecc71', '#9b59b6', '#f1c40f', '#1abc9c', '#e67e22', '#34495e']) };
  }

  GTA.spawnPeds = function () {
    S.peds = [];
    for (let i = 0; i < 60; i++) S.peds.push(makePed(false));
  };
  GTA.makePed = makePed;

  GTA.updatePed = function (p, dt) {
    if (p.down) { p.downT += dt; return; }
    if (S.stars >= 3 && dist(p, S.player) < 60) {
      p.ang = Math.atan2(p.y - S.player.y, p.x - S.player.x);
      p.speed = 3.2;
    } else {
      if (Math.random() < 0.02) p.ang += rand(-1.2, 1.2);
      p.speed = Math.min(p.speed + 0.5 * dt, 1.5);
    }
    p.x += Math.cos(p.ang) * p.speed * dt;
    p.y += Math.sin(p.ang) * p.speed * dt;
  };

  GTA.distToSeg = distToSeg;
  function distToSeg(px, py, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const l2 = dx * dx + dy * dy || 1;
    let t = ((px - a.x) * dx + (py - a.y) * dy) / l2;
    t = clamp(t, 0, 1);
    return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
  }

  GTA.nearestEdgeTo = function (x, y) {
    let best = null, bd = Infinity;
    for (const e of S.graph.edges) {
      if (x < e.minX - 15 || x > e.maxX + 15 || y < e.minY - 15 || y > e.maxY + 15) continue;
      for (let i = 1; i < e.pts.length; i++) {
        const d = distToSeg(x, y, e.pts[i - 1], e.pts[i]);
        if (d < bd) { bd = d; best = e; }
      }
    }
    return best;
  };

  GTA.updateTraffic = function (dt) {
    const edges = S.graph.edges;
    for (const v of S.traffic) {
      if (v.wrecked) continue;
      const limit = (v.edge.speed || 50) / 3.6 * 0.9;
      const target = (S.stars >= 2 && dist(v, S.player) < 60) ? 0 : limit;
      v.speed += (target - v.speed) * 0.8 * dt;
      v.t += (v.speed * dt) / v.edge.len;
      if (v.t >= 1) {
        const node = v.dir > 0 ? v.edge.b : v.edge.a;
        const adj = S.graph.nodes[node].adj;
        const options = adj.filter(a => a.edge !== v.edge);
        const next = options.length ? pick(options) : pick(adj);
        v.edge = next.edge;
        v.dir = next.dir;
        v.t = 0;
      }
      const p = S.graph.pointOnEdge(v.edge, Math.min(v.t, 1), v.dir);
      v.x = p.x; v.y = p.y; v.ang = p.ang;
      if (dist(v, S.player) > 900) {
        const e = pick(edges);
        const dir = Math.random() < 0.5 ? 1 : -1;
        const q = S.graph.pointOnEdge(e, Math.random(), dir);
        const dp = dist(q, S.player);
        if (dp > 250 && dp < 700) {
          v.x = q.x; v.y = q.y; v.edge = e; v.dir = dir; v.t = 0;
        }
      }
    }
    for (const v of S.trams) {
      if (v.playerDriven) continue;
      if (v.stopT > 0) { v.stopT -= dt; v.speed = 0; }
      else {
        const limit = (v.edge.speed || 50) / 3.6 * 0.6;
        v.speed += (limit - v.speed) * 0.6 * dt;
        for (const st of GTA.BAKED.tpgStops) {
          const bn = GTA.BAKED.nodes[st.node];
          if (!bn) continue;
          const wp = GTA.toWorld(bn[0], bn[1]);
          if (dist(v, wp) < 14 && (v.lastStop || 0) + 20 < GTA.now()) { v.stopT = 2.5; v.lastStop = GTA.now(); break; }
        }
      }
      v.t += (v.speed * dt) / Math.max(10, v.edge.len);
      if (v.t >= 1) {
        const ids = v.route;
        let ni = v.routeIdx + v.dir;
        if (ni >= ids.length || ni < 0) {
          v.dir = -v.dir;
          ni = clamp(v.routeIdx + v.dir, 0, ids.length - 2);
        }
        v.routeIdx = ni;
        const seg = edgeFor(ids, v.routeIdx);
        if (!seg) { v.t = 0; continue; }
        v.edge = seg.e; v.dir = seg.dir; v.t = 0;
      }
      const p = S.graph.pointOnEdge(v.edge, Math.min(v.t, 1), v.dir);
      v.x = p.x; v.y = p.y; v.ang = p.ang;
    }
  };

  GTA.spawnPolice = function () {
    const want = Math.min(S.stars, 5);
    while (S.police.length < want) {
      const pn = S.graph.nearestNode(S.player.x + rand(-400, 400), S.player.y + rand(-400, 400));
      if (!pn) break;
      const v = makeVehicle('police', pn.x, pn.y, 0);
      v.path = null; v.pathIdx = 0; v.repath = 0;
      S.police.push(v);
    }
    while (S.police.length > want) {
      const p = S.police.pop();
      if (!p.playerDriven) S.traffic.push(makeVehicle('car', p.x, p.y, p.ang));
    }
  };

  GTA.updatePolice = function (dt) {
    for (const p of S.police) {
      if (p.playerDriven) continue;
      p.repath -= dt;
      const targetNode = S.graph.nearestNode(S.player.x, S.player.y);
      const myNode = S.graph.nearestNode(p.x, p.y);
      if (p.repath <= 0 && targetNode && myNode) {
        p.repath = 4;
        p.path = S.graph.pathTo(myNode.id, targetNode.id) || [];
        p.pathIdx = 0;
      }
      const dToPlayer = dist(p, S.player);
      let tx, ty, vmax;
      if (dToPlayer < 55) {
        tx = S.player.x; ty = S.player.y;
        vmax = GTA.VEHICLE.police.vmax;
      } else if (p.path && p.pathIdx < p.path.length) {
        const step = p.path[p.pathIdx];
        const pt = S.graph.pointOnEdge(step.edge, 0.5, step.dir);
        tx = pt.x; ty = pt.y;
        vmax = (step.edge.speed || 50) / 3.6 * 1.05;
        if (dist(p, pt) < 12) p.pathIdx++;
      } else {
        tx = S.player.x; ty = S.player.y;
        vmax = 20;
      }
      const desired = Math.atan2(ty - p.y, tx - p.x);
      let da = desired - p.ang;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      p.ang += clamp(da, -2.2 * dt, 2.2 * dt);
      const brake = Math.abs(da) > 1.2 ? 0.35 : 1;
      p.speed += clamp(vmax * brake - p.speed, -8 * dt, 10 * dt);
      p.x += Math.cos(p.ang) * p.speed * dt;
      p.y += Math.sin(p.ang) * p.speed * dt;
      if (dToPlayer < 3.2 && p.speed > 6) {
        GTA.crashSound();
        GTA.damagePlayer(8);
      }
    }
  };

  GTA.damagePlayer = function (amount) {
    S.hp -= amount;
    if (S.hp <= 0) {
      S.hp = 100;
      GTA.bust('pris en charge par les ambulanciers (HUG) \u2014 transport factur\u00e9');
    }
  };

  GTA.bust = function (reason) {
    const f = Math.min(S.chf, 200 * Math.max(1, S.stars) + 100);
    S.chf -= f;
    S.statFines += f;
    S.stars = 0;
    S.wasted = 2.6;
    GTA.Sound.setSiren(false);
    GTA.showOverlay('AMENDE D\u2019ORDRE !', 'CHF ' + f + ' \u2014 ' + reason);
    GTA.beep(140, 0.6, 'square', 0.1);
    GTA.updateHUD();
  };

  GTA.tramTrackFor = function (v) {
    if (v._track) return v._track;
    let best = null, bd = Infinity;
    for (const tl of GTA.BAKED.tpgLines) {
      const pts = tl._world;
      if (!pts) continue;
      for (const p of pts) {
        const d = dist(p, v);
        if (d < bd) { bd = d; best = tl; }
      }
    }
    v._track = best ? best._world : null;
    return v._track;
  };

  GTA.trackTotal = function (tr) {
    let t = 0;
    for (let i = 1; i < tr.length; i++) t += dist(tr[i - 1], tr[i]);
    return t;
  };

  GTA.trackPos = function (tr, d) {
    let acc = 0;
    for (let i = 1; i < tr.length; i++) {
      const l = dist(tr[i - 1], tr[i]);
      if (acc + l >= d) {
        const f = (d - acc) / (l || 1);
        return { x: tr[i - 1].x + (tr[i].x - tr[i - 1].x) * f, y: tr[i - 1].y + (tr[i].y - tr[i - 1].y) * f, ang: Math.atan2(tr[i].y - tr[i - 1].y, tr[i].x - tr[i - 1].x) };
      }
      acc += l;
    }
    const last = tr[tr.length - 1];
    return { x: last.x, y: last.y, ang: 0 };
  };

  GTA.poiWorld = function (poi) {
    if (!poi._w) poi._w = GTA.toWorld(poi.lon, poi.lat);
    return poi._w;
  };

  GTA.nearestVehicle = function (pl, maxD) {
    let best = null, bd = maxD;
    for (const v of S.traffic) { const d = dist(v, pl); if (d < bd) { bd = d; best = { v: v, list: S.traffic }; } }
    for (const v of S.parked) { const d = dist(v, pl); if (d < bd) { bd = d; best = { v: v, list: S.parked }; } }
    for (const v of S.trams) { const d = dist(v, pl); if (d < bd) { bd = d; best = { v: v, list: S.trams }; } }
    for (const v of S.police) { const d = dist(v, pl); if (d < bd) { bd = d; best = { v: v, list: S.police }; } }
    return best;
  };

  GTA.vehicleName = function (v) {
    if (v.type === 'tpg') return 'v\u00e9hicule TPG (ligne ' + (v.tpgLine || '?') + ')';
    if (v.type === 'tram') return 'tram TPG';
    if (v.type === 'police') return 'voiture de police genevoise (!)';
    return 'voiture';
  };

  GTA.enterVehicle = function (found) {
    const v = found.v;
    const idx = found.list.indexOf(v);
    if (idx >= 0) found.list.splice(idx, 1);
    S.player.mode = 'car';
    S.player.vehicle = v;
    v.playerDriven = true;
    if (v.type === 'tram') { v.tramDist = 0; v._track = null; }
    toast('Tu conduis : ' + GTA.vehicleName(v), '#9fd8ff');
    GTA.beep(320, 0.12, 'sine', 0.06);
    GTA.updateHUD();
  };

  GTA.exitVehicle = function () {
    const v = S.player.vehicle;
    v.playerDriven = false;
    S.player.mode = 'foot';
    S.player.x = v.x + Math.cos(v.ang + Math.PI / 2) * 3;
    S.player.y = v.y + Math.sin(v.ang + Math.PI / 2) * 3;
    S.player.ang = v.ang;
    if (v === S.myCar) S.parked.push(v);
    else if (v.type === 'police') { S.police.push(v); toast('Tu as vol\u00e9 une voiture de police. Audacieux.', '#ff9d9d'); }
    else if (v.type === 'tpg' || v.type === 'tram') S.trams.push(v);
    else S.traffic.push(v);
    S.player.vehicle = null;
    GTA.updateHUD();
  };
})();
