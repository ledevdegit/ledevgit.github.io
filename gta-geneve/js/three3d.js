'use strict';

window.GTA = window.GTA || {};

(function () {
  const S = GTA.S;

  const T = {
    enabled: false,
    ready: false,
    dirty: true,
    _graph: null,
    camDist: 11
  };
  GTA.Three3D = T;

  let renderer = null, scene = null, camera = null;
  let entityGroup = null;
  let poolTraffic = [], poolTrams = [], poolPolice = [], poolParked = [], poolPeds = [];
  let myCarMesh = null, myCarMarker = null, playerMesh = null;

  const SKY = 0xa9c6e8, GROUND = 0xb7c2a3, ROAD = 0x43484f, WATER = 0x3f6fa5, PARK = 0x7ba568;
  const BUILDING_COLORS = [0xd8cfc0, 0xcfc4b0, 0xc2b8a6, 0xd9d3c7, 0xbfb2a0, 0xd4c9b8, 0xc9beb4];

  function makeCarMesh(color, isPolice) {
    const g = new window.THREE.Group();
    const bodyMat = new window.THREE.MeshLambertMaterial({ color: color || 0x888888 });
    const body = new window.THREE.Mesh(new window.THREE.BoxGeometry(1.9, 0.75, 4.3), bodyMat);
    body.position.y = 0.55;
    const cab = new window.THREE.Mesh(new window.THREE.BoxGeometry(1.65, 0.65, 2.1), new window.THREE.MeshLambertMaterial({ color: 0x24303c }));
    cab.position.set(0, 1.2, -0.15);
    g.add(body); g.add(cab);
    if (isPolice) {
      const bar = new window.THREE.Mesh(new window.THREE.BoxGeometry(1.1, 0.25, 0.4), new window.THREE.MeshLambertMaterial({ color: 0xff3333 }));
      bar.position.set(0, 1.65, -0.1);
      g.add(bar);
    }
    g.userData.bodyMat = bodyMat;
    return g;
  }

  function makeTramMesh() {
    const g = new window.THREE.Group();
    const body = new window.THREE.Mesh(new window.THREE.BoxGeometry(2.3, 2.8, 22), new window.THREE.MeshLambertMaterial({ color: 0xf5a800 }));
    body.position.y = 1.6;
    const strip = new window.THREE.Mesh(new window.THREE.BoxGeometry(2.35, 0.5, 20), new window.THREE.MeshLambertMaterial({ color: 0xffffff }));
    strip.position.y = 1.9;
    g.add(body); g.add(strip);
    return g;
  }

  function makePedMesh(color) {
    const g = new window.THREE.Group();
    const mat = new window.THREE.MeshLambertMaterial({ color: color || 0xcc6644 });
    const body = new window.THREE.Mesh(new window.THREE.CylinderGeometry(0.32, 0.38, 1.35, 8), mat);
    body.position.y = 0.85;
    const head = new window.THREE.Mesh(new window.THREE.SphereGeometry(0.24, 8, 6), new window.THREE.MeshLambertMaterial({ color: 0xe8c39e }));
    head.position.y = 1.75;
    g.add(body); g.add(head);
    g.userData.bodyMat = mat;
    return g;
  }

  function geomFromArrays(pos, col) {
    const g = new window.THREE.BufferGeometry();
    g.setAttribute('position', new window.THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new window.THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
  }

  function pushQuad(pos, col, a, b, c, d, color) {
    const tris = [a, b, c, a, c, d];
    for (const p of tris) {
      pos.push(p.x, p.y, p.z);
      col.push(color.r, color.g, color.b);
    }
  }

  function addPolygonFlat(pos, col, pts, y, color) {
    const v2 = pts.map(p => new window.THREE.Vector2(p.x, p.y));
    let tris;
    try { tris = window.THREE.ShapeUtils.triangulateShape(v2, []); } catch (e) { return; }
    for (const t of tris) {
      for (const idx of t) {
        pos.push(pts[idx].x, y, -pts[idx].y);
        col.push(color.r, color.g, color.b);
      }
    }
  }

  function buildRoads(pos, col) {
    const c = new window.THREE.Color(ROAD);
    for (const e of S.graph.edges) {
      const hw = Math.max(2, (e.w || 9.5) / 2);
      const pts = e.pts;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const dx = b.x - a.x, dy = b.y - a.y;
        const L = Math.hypot(dx, dy);
        if (L < 0.5) continue;
        const ux = dx / L, uy = dy / L;
        const nx = -uy * hw, ny = ux * hw;
        const ex = ux * hw * 0.6, ey = uy * hw * 0.6;
        const a1 = { x: a.x - ex, y: a.y - ey }, b1 = { x: b.x + ex, y: b.y + ey };
        pushQuad(pos, col,
          { x: a1.x + nx, y: 0.12, z: -(a1.y + ny) },
          { x: b1.x + nx, y: 0.12, z: -(b1.y + ny) },
          { x: b1.x - nx, y: 0.12, z: -(b1.y - ny) },
          { x: a1.x - nx, y: 0.12, z: -(a1.y - ny) },
          c);
      }
    }
  }

  function buildBuildings(pos, col) {
    const list = (S.buildings || []).slice(0, 2500);
    for (const b of list) {
      const base = new window.THREE.Color(BUILDING_COLORS[Math.floor(Math.random() * BUILDING_COLORS.length)]);
      const roof = base.clone().multiplyScalar(0.72);
      const h = b.h || 8;
      const n = b.pts.length;
      for (let i = 0; i < n; i++) {
        const p1 = b.pts[i], p2 = b.pts[(i + 1) % n];
        if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > 90) continue;
        pushQuad(pos, col,
          { x: p1.x, y: 0, z: -p1.y },
          { x: p2.x, y: 0, z: -p2.y },
          { x: p2.x, y: h, z: -p2.y },
          { x: p1.x, y: h, z: -p1.y },
          base);
      }
      addPolygonFlat(pos, col, b.pts, h, roof);
    }
  }

  const POI_COLORS = { migros: 0xff6a00, denner: 0xd42a2a, police: 0x2255dd, fuel: 0x2e8b57, hopital: 0xeeeeee, cafe: 0x8b5a2b, tpg_stop: 0xf5a800, kiosque: 0x22b8c8 };

  function disposeWorld() {
    if (entityGroup) {
      scene.remove(entityGroup);
      entityGroup.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
      });
    }
    if (scene) {
      scene.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
    }
    poolTraffic = []; poolTrams = []; poolPolice = []; poolParked = []; poolPeds = [];
    myCarMesh = null; myCarMarker = null; playerMesh = null;
  }

  function buildWorld() {
    disposeWorld();
    scene = new window.THREE.Scene();
    scene.background = new window.THREE.Color(SKY);
    scene.fog = new window.THREE.Fog(SKY, 300, 1600);

    scene.add(new window.THREE.HemisphereLight(0xe8f0ff, 0x909a80, 0.95));
    const sun = new window.THREE.DirectionalLight(0xfff4e0, 0.75);
    sun.position.set(300, 500, 200);
    scene.add(sun);

    const ground = new window.THREE.Mesh(
      new window.THREE.PlaneGeometry(9000, 9000),
      new window.THREE.MeshLambertMaterial({ color: GROUND })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = 0;
    scene.add(ground);

    const waterPos = [], waterCol = [], wc = new window.THREE.Color(WATER);
    for (const poly of GTA.BAKED.water) {
      const pts = poly.pts.map(p => GTA.toWorld(p[0], p[1]));
      addPolygonFlat(waterPos, waterCol, pts, -0.4, wc);
    }
    if (waterPos.length) {
      const wm = new window.THREE.Mesh(geomFromArrays(waterPos, waterCol), new window.THREE.MeshLambertMaterial({ vertexColors: true }));
      scene.add(wm);
    }

    const parkPos = [], parkCol = [], pc = new window.THREE.Color(PARK);
    for (const park of GTA.BAKED.parks) {
      const pts = park.pts.map(p => GTA.toWorld(p[0], p[1]));
      addPolygonFlat(parkPos, parkCol, pts, 0.05, pc);
    }
    if (parkPos.length) {
      const pm = new window.THREE.Mesh(geomFromArrays(parkPos, parkCol), new window.THREE.MeshLambertMaterial({ vertexColors: true }));
      scene.add(pm);
    }

    const roadPos = [], roadCol = [];
    buildRoads(roadPos, roadCol);
    const rm = new window.THREE.Mesh(geomFromArrays(roadPos, roadCol), new window.THREE.MeshLambertMaterial({ vertexColors: true }));
    scene.add(rm);

    const bldPos = [], bldCol = [];
    buildBuildings(bldPos, bldCol);
    if (bldPos.length) {
      const bm = new window.THREE.Mesh(geomFromArrays(bldPos, bldCol), new window.THREE.MeshLambertMaterial({ vertexColors: true }));
      scene.add(bm);
    }

    entityGroup = new window.THREE.Group();
    for (const poi of S.pois) {
      const w = GTA.poiWorld(poi);
      const color = POI_COLORS[poi.type] || 0x999999;
      const pillar = new window.THREE.Mesh(
        new window.THREE.CylinderGeometry(1.6, 1.6, 5, 10),
        new window.THREE.MeshLambertMaterial({ color: color })
      );
      pillar.position.set(w.x, 2.6, -w.y);
      entityGroup.add(pillar);
    }
    scene.add(entityGroup);
  }

  function syncPool(pool, list, makeFn) {
    while (pool.length < list.length) {
      const m = makeFn();
      entityGroup.add(m);
      pool.push(m);
    }
    for (let i = 0; i < pool.length; i++) {
      const m = pool[i];
      if (i < list.length) {
        const v = list[i];
        m.visible = true;
        m.position.set(v.x, 0, -v.y);
        m.rotation.y = v.ang + Math.PI / 2;
        if (m.userData.bodyMat && v.color) m.userData.bodyMat.color.set(v.color);
      } else {
        m.visible = false;
      }
    }
  }

  function syncEntities() {
    syncPool(poolTraffic, S.traffic, () => makeCarMesh(0x999999));
    syncPool(poolParked, S.parked, () => makeCarMesh(0x999999));
    syncPool(poolTrams, S.trams, makeTramMesh);
    syncPool(poolPolice, S.police, () => makeCarMesh(0x1e50c8, true));
    syncPool(poolPeds, S.peds, () => makePedMesh(0xcc6644));

    if (S.player.mode === 'car') {
      const v = S.player.vehicle;
      if (!myCarMesh) { myCarMesh = makeCarMesh(0xffd400); entityGroup.add(myCarMesh); }
      myCarMesh.visible = true;
      myCarMesh.position.set(v.x, 0, -v.y);
      myCarMesh.rotation.y = v.ang + Math.PI / 2;
      myCarMesh.userData.bodyMat.color.set(v.color || 0xffd400);
      if (myCarMarker) myCarMarker.visible = false;
      if (playerMesh) playerMesh.visible = false;
    } else {
      if (myCarMesh) myCarMesh.visible = false;
      const p = S.player;
      if (!playerMesh) {
        playerMesh = new window.THREE.Mesh(
          new window.THREE.CylinderGeometry(0.45, 0.45, 1.6, 8),
          new window.THREE.MeshLambertMaterial({ color: 0xffd400 })
        );
        playerMesh.position.y = 0.9;
        entityGroup.add(playerMesh);
      }
      playerMesh.visible = true;
      playerMesh.position.set(p.x, 0.9, -p.y);
      playerMesh.rotation.y = p.ang + Math.PI / 2;

      const m = S.myCar;
      if (m) {
        if (!myCarMarker) {
          myCarMarker = new window.THREE.Mesh(
            new window.THREE.ConeGeometry(1, 2.2, 4),
            new window.THREE.MeshBasicMaterial({ color: 0xffd400 })
          );
          myCarMarker.rotation.x = Math.PI;
          entityGroup.add(myCarMarker);
        }
        myCarMarker.visible = true;
        myCarMarker.position.set(m.x, 5.5, -m.y);
        myCarMarker.rotation.z = 0;
      } else if (myCarMarker) {
        myCarMarker.visible = false;
      }
    }
  }

  const camCur = { x: 0, y: 20, z: 0, init: false };

  function updateCamera(dt) {
    const p = S.player;
    const ta = p.mode === 'car' ? p.vehicle.ang : p.ang;
    const d = T.camDist;
    const tx = p.x - Math.cos(ta) * d;
    const tz = -p.y + Math.sin(ta) * d;
    const ty = d * 0.55 + 1.5;
    if (!camCur.init) { camCur.x = tx; camCur.y = ty; camCur.z = tz; camCur.init = true; }
    const f = 1 - Math.exp(-6 * dt);
    camCur.x += (tx - camCur.x) * f;
    camCur.y += (ty - camCur.y) * f;
    camCur.z += (tz - camCur.z) * f;
    camera.position.set(camCur.x, camCur.y, camCur.z);
    camera.lookAt(p.x, 1.6, -p.y);
  }

  T.ensureInit = function () {
    if (!window.THREE) return false;
    if (T.ready) return true;
    const cv = document.getElementById('game3d');
    if (!cv) return false;
    try {
      renderer = new window.THREE.WebGLRenderer({ canvas: cv, antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(window.innerWidth, window.innerHeight);
      camera = new window.THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 4000);
      buildWorld();
      T.ready = true;
      T._graph = S.graph;
      window.addEventListener('resize', () => {
        if (!T.ready) return;
        renderer.setSize(window.innerWidth, window.innerHeight);
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
      });
      cv.addEventListener('wheel', (e) => {
        e.preventDefault();
        T.camDist = Math.max(5, Math.min(45, T.camDist * (e.deltaY < 0 ? 0.9 : 1.1)));
      }, { passive: false });
      return true;
    } catch (err) {
      GTA.toast('3D impossible : ' + (err.message || err), '#ffcf7a');
      return false;
    }
  };

  T.toggle = function () {
    if (!window.THREE) {
      GTA.toast('Mode 3D indisponible : bibliothèque Three.js non chargée (connexion ?).', '#ffcf7a');
      return;
    }
    if (!T.ensureInit()) return;
    T.enabled = !T.enabled;
    const g2 = document.getElementById('game'), g3 = document.getElementById('game3d');
    if (g2) g2.style.display = T.enabled ? 'none' : 'block';
    if (g3) g3.style.display = T.enabled ? 'block' : 'none';
    GTA.toast(T.enabled ? 'Vue 3D activée (V pour revenir, molette pour le zoom)' : 'Vue 2D activée (V)', '#9fd8ff');
  };

  T.render = function (dt) {
    if (!T.enabled || !T.ready) return;
    if (T._graph !== S.graph || T.dirty) {
      buildWorld();
      T._graph = S.graph;
      T.dirty = false;
    }
    syncEntities();
    updateCamera(dt);
    renderer.render(scene, camera);
    if (GTA._drawMini) GTA._drawMini();
    if (GTA._drawLawPopup) GTA._drawLawPopup();
  };
})();
