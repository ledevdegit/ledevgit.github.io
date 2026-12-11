'use strict';

window.GTA = window.GTA || {};

(function () {
  const S = GTA.S;
  const ctx = GTA.ctx;
  const canvas = GTA.canvas;
  const mini = document.getElementById('minimap');
  const mctx = mini ? mini.getContext('2d') : null;

  let staticMap = null;

  GTA.showOverlay = function (title, sub, cls) {
    const el = document.getElementById('overlay');
    if (!el) return;
    el.style.display = 'flex';
    el.innerHTML = '<div class="big ' + (cls || '') + '">' + title + '</div><div class="sub">' + sub + '</div><div class="sub dim">Appuie sur P pour continuer</div>';
    el.dataset.pause = '1';
  };

  GTA.hideOverlay = function () {
    const el = document.getElementById('overlay');
    if (!el) return;
    el.style.display = 'none';
    el.innerHTML = '';
    delete el.dataset.pause;
  };

  function buildStaticMap() {
    const scale = 0.028;
    const size = 620;
    staticMap = document.createElement('canvas');
    staticMap.width = size; staticMap.height = size;
    const c = staticMap.getContext('2d');
    c.fillStyle = '#e8e6df';
    c.fillRect(0, 0, size, size);
    const toM = (w) => ({ sx: size / 2 + w.x * scale, sy: size / 2 - w.y * scale });
    c.fillStyle = '#aac6e8';
    for (const w of GTA.BAKED.water) {
      c.beginPath();
      w.pts.forEach((p, i) => {
        const s = toM(GTA.toWorld(p[0], p[1]));
        if (i === 0) c.moveTo(s.sx, s.sy); else c.lineTo(s.sx, s.sy);
      });
      c.closePath(); c.fill();
    }
    c.fillStyle = '#bfe3b0';
    for (const p of GTA.BAKED.parks) {
      c.beginPath();
      p.pts.forEach((q, i) => {
        const s = toM(GTA.toWorld(q[0], q[1]));
        if (i === 0) c.moveTo(s.sx, s.sy); else c.lineTo(s.sx, s.sy);
      });
      c.closePath(); c.fill();
    }
    c.strokeStyle = '#b9b5a7';
    for (const e of S.graph.edges) {
      c.lineWidth = Math.max(0.6, e.w * scale * 1.6);
      c.beginPath();
      e.pts.forEach((p, i) => {
        const s = toM(p);
        if (i === 0) c.moveTo(s.sx, s.sy); else c.lineTo(s.sx, s.sy);
      });
      c.stroke();
    }
  }

  function polyInView(pts, view) {
    for (const p of pts) {
      const w = p.length ? GTA.toWorld(p[0], p[1]) : p;
      if (w.x > view.x0 && w.x < view.x1 && w.y > view.y0 && w.y < view.y1) return true;
    }
    return false;
  }

  function strokePts(pts, sx, sy) {
    ctx.beginPath();
    ctx.moveTo(sx(pts[0].x), sy(pts[0].y));
    for (let i = 1; i < pts.length; i++) ctx.lineTo(sx(pts[i].x), sy(pts[i].y));
    ctx.stroke();
  }

  function camMercX() { return S.cam.x + GTA.CENTER_X; }
  function camMercY() { return GTA.CENTER_Y - S.cam.y; }

  function drawTiles(W, H, sx, sy, sc) {
    const def = GTA.TILE_LAYERS[S.layerIdx];
    if (!def || def.id === 'off') return;
    const z = GTA.clamp(Math.round(Math.log2(sc * 611.5) + 1), 2, def.maxZoom);
    const tl = new GTA.TileLayer(def);
    const n = Math.pow(2, z);
    const metersPerTile = (2 * Math.PI * GTA.R) / n;
    const pxPerMeter = (256 * sc) / metersPerTile;
    const mercX0 = camMercX() - (W / 2) / pxPerMeter;
    const mercY1 = camMercY() + (H / 2) / pxPerMeter;
    const tx0 = Math.floor((mercX0 + Math.PI * GTA.R) / metersPerTile);
    const tx1 = Math.floor((mercX0 + W / pxPerMeter + Math.PI * GTA.R) / metersPerTile);
    const ty0 = Math.floor((Math.PI * GTA.R - mercY1) / metersPerTile);
    const ty1 = Math.floor((Math.PI * GTA.R - mercY1 + H / pxPerMeter) / metersPerTile);
    for (let tx = tx0; tx <= tx1; tx++) {
      for (let ty = ty0; ty <= ty1; ty++) {
        if (ty < 0 || ty >= n || tx < 0 || tx >= n) continue;
        const img = tl.get(z, tx, ty);
        const wx = tx * metersPerTile - Math.PI * GTA.R;
        const wy = Math.PI * GTA.R - ty * metersPerTile;
        const px = sx(wx - GTA.CENTER_X);
        const py = sy(GTA.CENTER_Y - wy);
        const s = metersPerTile * pxPerMeter;
        if (img.complete && img.naturalWidth) ctx.drawImage(img, px, py, s + 1, s + 1);
      }
    }
  }

  function drawPOI(poi, px, py, sc) {
    const styles = {
      migros: ['#f26722', 'M'],
      denner: ['#e30613', 'D'],
      kiosque: ['#8e6b3e', 'K'],
      police: ['#1e50c8', 'P'],
      decheterie: ['#2e8b57', 'R'],
      hopital: ['#d64545', 'H'],
      cafe: ['#6f4e37', 'C'],
      gare: ['#444', '\u2670'],
      fuel: ['#caa500', 'F'],
      tpg_stop: ['#f5a800', 'T'],
      animalerie: ['#b5651d', 'A'],
      piscine: ['#2aa7d6', '~'],
      landmark: ['#444', '\u2691']
    };
    const st = styles[poi.type] || ['#666', '\u25cf'];
    const r = Math.max(4, 2.6 * sc);
    ctx.fillStyle = st[0];
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold ' + Math.max(7, r) + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(st[1], px, py + 0.5);
    ctx.textAlign = 'start';
    ctx.textBaseline = 'alphabetic';
    if (S.zoom > 1.8) {
      ctx.fillStyle = 'rgba(40,40,40,0.85)';
      ctx.font = Math.max(8, sc * 2.6) + 'px sans-serif';
      ctx.fillText(poi.nom, px + r + 3, py + 3);
    }
  }

  function drawVehicle(v, px, py, sc, isPolice) {
    const L = v.l * sc, W2 = v.w * sc;
    if (L < 2) return;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-v.ang);
    ctx.fillStyle = v.wrecked ? '#555' : v.color;
    ctx.fillRect(-L / 2, -W2 / 2, L, W2);
    ctx.fillStyle = 'rgba(20,30,45,0.85)';
    ctx.fillRect(-L * 0.1, -W2 / 2 + 1, L * 0.3, Math.max(1, W2 - 2));
    if (isPolice) {
      const blink = Math.floor(GTA.now() * 4) % 2 === 0;
      ctx.fillStyle = blink ? '#ff2a2a' : '#2a6aff';
      ctx.fillRect(-L * 0.05, -W2 / 2 - 1, Math.max(2, L * 0.12), W2 + 2);
      ctx.fillStyle = blink ? '#2a6aff' : '#ff2a2a';
      ctx.fillRect(L * 0.08, -W2 / 2 - 1, Math.max(2, L * 0.12), W2 + 2);
    }
    if ((v.type === 'tpg' || v.type === 'tram') && W2 > 8) {
      ctx.fillStyle = '#fff';
      ctx.font = 'bold ' + Math.max(7, W2 * 0.8) + 'px sans-serif';
      ctx.save();
      ctx.rotate(Math.PI / 2);
      ctx.fillText('TPG ' + (v.tpgLine || ''), -L * 0.15, 3);
      ctx.restore();
    }
    ctx.restore();
  }

  function drawMissionMarkers(sx, sy, sc) {
    const M = S.mission;
    if (!M) return;
    const pulse = 1 + 0.2 * Math.sin(GTA.now() * 5);
    const marker = (x, y, color, label) => {
      const px = sx(x), py = sy(y);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(px, py, 10 * sc * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = 'bold ' + Math.max(10, sc * 3) + 'px sans-serif';
      ctx.fillText(label, px + 12, py - 12);
    };
    if (M.id === 'courses') {
      if (M.step === 'pickup' || M.step === 'load') {
        const m = S.pois.find(p => p.nom === M.migros);
        if (m) { const w = GTA.poiWorld(m); marker(w.x, w.y, '#f26722', 'MIGROS'); }
      } else {
        for (const d of M.drops) {
          if (d.done) continue;
          const n = S.graph.nodes[d.node];
          if (n) marker(n.x, n.y, '#2ecc71', 'LIVRAISON');
        }
      }
    } else if (M.id === 'piles') {
      for (const p of S.piles) if (!p.taken) marker(p.x, p.y, '#d4a017', 'PILE');
      if (M.step === 'deliver') {
        const d = GTA.nearestPOI('decheterie', 4000);
        if (d) { const w = GTA.poiWorld(d); marker(w.x, w.y, '#2e8b57', 'D\u00c9CH\u00c8TERIE'); }
      }
    }
  }

  function drawMini() {
    if (!staticMap || !mctx) return;
    const size = mini.width;
    mctx.clearRect(0, 0, size, size);
    mctx.drawImage(staticMap, 0, 0, size, size);
    const sc = (size / 620) * 0.028;
    const dot = (x, y, color, r) => {
      mctx.fillStyle = color;
      mctx.beginPath();
      mctx.arc(size / 2 + x * sc, size / 2 - y * sc, r || 2.5, 0, Math.PI * 2);
      mctx.fill();
    };
    if (S.mission) {
      if (S.mission.id === 'courses' && S.mission.step === 'deliver') {
        for (const d of S.mission.drops) if (!d.done) { const n = S.graph.nodes[d.node]; if (n) dot(n.x, n.y, '#2ecc71', 3); }
      }
      if (S.mission.id === 'piles') {
        for (const p of S.piles) if (!p.taken) dot(p.x, p.y, '#d4a017', 3);
      }
    }
    for (const v of S.police) dot(v.x, v.y, '#2a6aff', 2);
    if (S.myCar && S.player.mode === 'foot') dot(S.myCar.x, S.myCar.y, '#7fdbff', 2.5);
    dot(S.player.x, S.player.y, '#ffd400', 3.5);
  }

  function drawLawPopup() {
    const el = document.getElementById('law');
    if (!el) return;
    if (S.lawPopup && GTA.now() - S.lawPopup.t < 6) {
      el.style.display = 'block';
      el.innerHTML = '<b>\u2696 ' + S.lawPopup.titre + '</b><br>' + S.lawPopup.texte + '<br><i>' + S.lawPopup.ref + '</i><br><span class="fine">Amende d\u2019ordre : CHF ' + S.lawPopup.amende + '</span>';
    } else {
      el.style.display = 'none';
      S.lawPopup = null;
    }
  }

  function draw() {
    const W = canvas.width, H = canvas.height;
    const cam = S.cam;
    const sc = S.zoom;
    ctx.fillStyle = '#dfe8dc';
    ctx.fillRect(0, 0, W, H);
    const sx = (x) => W / 2 + (x - cam.x) * sc;
    const sy = (y) => H / 2 - (y - cam.y) * sc;
    drawTiles(W, H, sx, sy, sc);
    const view = { x0: cam.x - W / 2 / sc - 50, x1: cam.x + W / 2 / sc + 50, y0: cam.y - H / 2 / sc - 50, y1: cam.y + H / 2 / sc + 50 };

    ctx.fillStyle = 'rgba(140,180,220,0.92)';
    for (const w of GTA.BAKED.water) {
      if (!polyInView(w.pts, view)) continue;
      ctx.beginPath();
      w.pts.forEach((p, i) => {
        const s = GTA.toWorld(p[0], p[1]);
        if (i === 0) ctx.moveTo(sx(s.x), sy(s.y)); else ctx.lineTo(sx(s.x), sy(s.y));
      });
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = 'rgba(170,215,150,0.85)';
    for (const p of GTA.BAKED.parks) {
      if (!polyInView(p.pts, view)) continue;
      ctx.beginPath();
      p.pts.forEach((q, i) => {
        const s = GTA.toWorld(q[0], q[1]);
        if (i === 0) ctx.moveTo(sx(s.x), sy(s.y)); else ctx.lineTo(sx(s.x), sy(s.y));
      });
      ctx.closePath(); ctx.fill();
    }

    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const e of S.graph.edges) {
      if (e.maxX < view.x0 || e.minX > view.x1 || e.maxY < view.y0 || e.minY > view.y1) continue;
      ctx.strokeStyle = '#c9c4b4';
      ctx.lineWidth = (e.w + 2.4) * sc;
      strokePts(e.pts, sx, sy);
    }
    for (const e of S.graph.edges) {
      if (e.maxX < view.x0 || e.minX > view.x1 || e.maxY < view.y0 || e.minY > view.y1) continue;
      ctx.strokeStyle = e.color;
      ctx.lineWidth = e.w * sc;
      strokePts(e.pts, sx, sy);
    }

    ctx.strokeStyle = 'rgba(70,70,80,0.75)';
    ctx.lineWidth = Math.max(0.6, 0.55 * sc);
    for (const tl of GTA.BAKED.tpgLines) {
      if (!tl._world) continue;
      for (let i = 1; i < tl._world.length; i++) {
        const a = tl._world[i - 1], b = tl._world[i];
        const dx = b.x - a.x, dy = b.y - a.y;
        const l = Math.hypot(dx, dy) || 1;
        const ox = -dy / l * 1.4, oy = dx / l * 1.4;
        ctx.beginPath();
        ctx.moveTo(sx(a.x + ox), sy(a.y + oy)); ctx.lineTo(sx(b.x + ox), sy(b.y + oy));
        ctx.moveTo(sx(a.x - ox), sy(a.y - oy)); ctx.lineTo(sx(b.x - ox), sy(b.y - oy));
        ctx.stroke();
      }
    }

    if (S.zoom > 2.2) {
      ctx.fillStyle = '#7a7668';
      ctx.font = Math.max(9, Math.min(13, sc * 3.4)) + 'px sans-serif';
      let i = 0;
      for (const e of S.graph.namedEdges) {
        i++;
        if (i % 2 !== 0) continue;
        if (e.maxX < view.x0 || e.minX > view.x1 || e.maxY < view.y0 || e.minY > view.y1) continue;
        const mid = e.pts[Math.floor(e.pts.length / 2)];
        const prev = e.pts[Math.max(0, Math.floor(e.pts.length / 2) - 1)];
        const a = Math.atan2(mid.y - prev.y, mid.x - prev.x);
        ctx.save();
        ctx.translate(sx(mid.x), sy(mid.y));
        ctx.rotate(-a);
        if (a > Math.PI / 2 || a < -Math.PI / 2) ctx.rotate(Math.PI);
        ctx.fillText(e.name, 0, -e.w * sc * 0.55 - 2);
        ctx.restore();
      }
    }

    for (const poi of S.pois) {
      const w = GTA.poiWorld(poi);
      if (w.x < view.x0 || w.x > view.x1 || w.y < view.y0 || w.y > view.y1) continue;
      drawPOI(poi, sx(w.x), sy(w.y), sc);
    }

    for (const p of S.piles) {
      if (p.taken) continue;
      const px = sx(p.x), py = sy(p.y);
      if (px < -30 || px > W + 30 || py < -30 || py > H + 30) continue;
      ctx.fillStyle = '#d4a017';
      ctx.fillRect(px - 2, py - 3, 4, 6);
    }

    for (const p of S.peds) {
      const px = sx(p.x), py = sy(p.y);
      if (px < -20 || px > W + 20 || py < -20 || py > H + 20) continue;
      ctx.fillStyle = p.down ? '#8b3a3a' : p.color;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(1.5, 1.4 * sc), 0, Math.PI * 2);
      ctx.fill();
    }

    for (const v of S.traffic) drawVehicle(v, sx(v.x), sy(v.y), sc, false);
    for (const v of S.parked) drawVehicle(v, sx(v.x), sy(v.y), sc, false);
    for (const v of S.trams) drawVehicle(v, sx(v.x), sy(v.y), sc, false);
    for (const v of S.police) drawVehicle(v, sx(v.x), sy(v.y), sc, true);
    if (S.player.mode === 'car') drawVehicle(S.player.vehicle, sx(S.player.vehicle.x), sy(S.player.vehicle.y), sc, false);
    else {
      ctx.fillStyle = '#ffd400';
      ctx.strokeStyle = '#333';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(sx(S.player.x), sy(S.player.y), Math.max(3, 1.5 * sc), 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      if (S.myCar) {
        const m = S.myCar;
        const mx = sx(m.x), my = sy(m.y);
        if (mx > -40 && mx < W + 40 && my > -40 && my < H + 40) {
          ctx.fillStyle = '#ffd400';
          ctx.font = 'bold 11px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('\u25bc TA VOITURE', mx, my - 14);
        }
      }
    }

    if (S.mission) drawMissionMarkers(sx, sy, sc);
    drawMini();
    drawLawPopup();
  }

  function update(dt) {
    GTA.updatePlayer(dt);
    GTA.updateTraffic(dt);
    if (S.stars > 0) { GTA.spawnPolice(); GTA.updatePolice(dt); }
    for (const p of S.peds) GTA.updatePed(p, dt);
    if (S.peds.length < 60 && Math.random() < 0.1) S.peds.push(GTA.makePed(true));
    for (let i = S.peds.length - 1; i >= 0; i--) {
      if (S.peds[i].downT > 30 || GTA.dist(S.peds[i], S.player) > 700) S.peds.splice(i, 1);
    }
    GTA.updateMission(dt);
    GTA.updateWorldClock(dt);
    S.cam.x += (S.player.x - S.cam.x) * Math.min(1, 5 * dt);
    S.cam.y += (S.player.y - S.cam.y) * Math.min(1, 5 * dt);
    let copClose = false;
    for (const po of S.police) {
      if (GTA.dist(po, S.player) < 5 && S.player.speed < 2) copClose = true;
    }
    if (copClose) {
      S.bustT = (S.bustT || 0) + dt;
      if (S.bustT > 1.6) { S.bustT = 0; GTA.bust('interpellation par la police genevoise'); }
    } else S.bustT = 0;
    if (GTA.now() - (S._hudT || 0) > 0.5) { S._hudT = GTA.now(); GTA.updateHUD(); GTA.renderToasts(); }
  }

  let lastT = 0;
  function frame(t) {
    const dt = Math.min(0.05, (t - lastT) / 1000 || 0.016);
    lastT = t;
    if (!S.paused && S.player) update(dt);
    if (S.player) {
      if (GTA.Three3D && GTA.Three3D.enabled && GTA.Three3D.ready) GTA.Three3D.render(dt);
      else draw();
    }
    requestAnimationFrame(frame);
  }

  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }

  function bindInput() {
    window.addEventListener('keydown', (e) => {
      GTA.Sound.init();
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].indexOf(k) >= 0) e.preventDefault();
      S.keys[k] = true;
      if (k === 'p') {
        if (S.paused) {
          const ov = document.getElementById('overlay');
          if (ov && ov.dataset.pause) { S.paused = false; GTA.hideOverlay(); }
        } else if (S.wasted <= 0) {
          S.paused = true;
          GTA.showOverlay('PAUSE', 'Le canton patiente. Attention : les parcm\u00e8tres non.', '');
        }
        return;
      }
      if (S.paused) return;
      if (k === 'e' || k === 'f') GTA.tryInteract();
      else if (k === 'h') GTA.honk();
      else if (k === 'l') GTA.dropLitter();
      else if (k === 'k') GTA.washCar();
      else if (k === 'j') GTA.randomLaw();
      else if (k === 'c') GTA.cycleLayer();
      else if (k === 'v' && GTA.Three3D) GTA.Three3D.toggle();
      else if (k === 'm') {
        S.muted = !S.muted;
        GTA.toast(S.muted ? '\ud83d\udd07 Son coup\u00e9 (M)' : '\ud83d\udd0a Son activ\u00e9 (M)');
      }
      else if (k === 'n') { if (!S.mission) GTA.startMission(); else GTA.toast('Termine d\u2019abord ta mission !'); }
    });
    window.addEventListener('keyup', (e) => {
      S.keys[e.key.toLowerCase()] = false;
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      S.zoom = GTA.clamp(S.zoom * (e.deltaY < 0 ? 1.15 : 0.87), 0.7, 7);
    }, { passive: false });
    window.addEventListener('resize', resize);
  }

  function init() {
    S.graph = GTA.buildBakedGraph();
    GTA.bboxEdges(S.graph);
    S.pois = GTA.BAKED.pois.map(p => Object.assign({}, p));
    for (const tl of GTA.BAKED.tpgLines) {
      tl._world = tl.nodes.map(id => {
        const bn = GTA.BAKED.nodes[id];
        return GTA.toWorld(bn[0], bn[1]);
      });
    }
    const start = GTA.toWorld(6.1447, 46.1980);
    S.player = { x: start.x, y: start.y, ang: 0, mode: 'foot', speed: 0, vehicle: null };
    S.cam.x = S.player.x; S.cam.y = S.player.y;
    GTA.spawnTraffic();
    GTA.spawnPlayerCar();
    GTA.spawnTPG();
    GTA.spawnPeds();
    buildStaticMap();
    resize();
    bindInput();
    GTA.updateHUD();
    GTA.toast('\ud83d\ude97 Ta voiture t\u2019attend juste \u00e0 c\u00f4t\u00e9 \u2014 E pour monter', '#9fd8ff');
    requestAnimationFrame(frame);
    loadLive();
  }

  async function loadLive() {
    const el = document.getElementById('loading');
    el.style.display = 'block';
    el.textContent = 'Chargement de la vraie carte de Gen\u00e8ve (OpenStreetMap\u2026)';
    try {
      const data = await Promise.race([
        GTA.loadOSM(),
        new Promise((_, rej) => setTimeout(() => rej(new Error('d\u00e9lai d\u00e9pass\u00e9')), 25000))
      ]);
      S.graph = data.graph;
      GTA.bboxEdges(S.graph);
      const keepTypes = ['migros', 'denner', 'police', 'fuel', 'hopital', 'cafe', 'tpg_stop', 'kiosque'];
      const bakedExtras = GTA.BAKED.pois.filter(p => ['decheterie', 'animalerie', 'piscine', 'gare', 'landmark'].indexOf(p.type) >= 0).map(p => Object.assign({}, p));
      const live = data.pois.filter(p => keepTypes.indexOf(p.type) >= 0);
      S.pois = live.length > 8 ? live.concat(bakedExtras) : GTA.BAKED.pois.map(p => Object.assign({}, p));
      S.buildings = (data.buildings && data.buildings.length) ? data.buildings : [];
      for (const tl of GTA.BAKED.tpgLines) {
        tl._world = tl.nodes.map(id => {
          const bn = GTA.BAKED.nodes[id];
          const wp = GTA.toWorld(bn[0], bn[1]);
          const n = S.graph.nearestNodeWithin(wp.x, wp.y, 160);
          return n ? { x: n.x, y: n.y } : wp;
        });
      }
      if (S.player.mode === 'car') { S.player.mode = 'foot'; S.player.vehicle = null; }
      const start = GTA.toWorld(6.1447, 46.1980);
      S.player.x = start.x; S.player.y = start.y;
      GTA.spawnTraffic();
      GTA.spawnPlayerCar();
      GTA.spawnTPG();
      GTA.spawnPeds();
      buildStaticMap();
      el.textContent = 'Carte OpenStreetMap charg\u00e9e : ' + S.graph.edges.length + ' tron\u00e7ons. Bonne balade !';
      GTA.toast('Vraie carte de Gen\u00e8ve charg\u00e9e (OSM, ' + S.graph.edges.length + ' tron\u00e7ons).', '#a8e6a1');
      setTimeout(() => { el.style.display = 'none'; }, 4000);
      if (!S.mission) GTA.startMission();
    } catch (err) {
      el.textContent = 'OSM inaccessible : carte de secours int\u00e9gr\u00e9e (' + (err.message || err) + ').';
      GTA.toast('Carte de secours int\u00e9gr\u00e9e (OSM injoignable).', '#ffcf7a');
      setTimeout(() => { el.style.display = 'none'; }, 5000);
      if (!S.mission) GTA.startMission();
    }
  }

  GTA._drawMini = drawMini;
  GTA._drawLawPopup = drawLawPopup;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
