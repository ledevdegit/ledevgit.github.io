'use strict';

window.GTA = window.GTA || {};

(function () {
  const S = GTA.S;

  function speedLimitAt() {
    const e = GTA.nearestEdgeTo(S.player.x, S.player.y);
    if (!e) return 50;
    const d = GTA.distToSeg(S.player.x, S.player.y, e.pts[0], e.pts[e.pts.length - 1]);
    if (d > 25) return 50;
    return e.speed || 50;
  }

  GTA.checkDrivingCrimes = function () {
    const t = GTA.now();
    const limit = speedLimitAt();
    const kmh = S.player.speed;
    if (kmh > limit + 10 && t - S.lastSpeedCrime > 12) {
      S.lastSpeedCrime = t;
      if (limit <= 30) GTA.law('speed30'); else GTA.law('speed');
    }
    const v = S.player.vehicle;
    for (const p of S.peds) {
      if (p.down) continue;
      if (GTA.dist(p, v) < 1.6 && Math.abs(v.speed) > 3) {
        p.down = true; p.downT = 0;
        GTA.crashSound();
        if (t - S.lastPedCrime > 4) { S.lastPedCrime = t; GTA.law('ped_hit'); }
        break;
      }
    }
    for (const tv of S.traffic) {
      if (tv.wrecked) continue;
      if (GTA.dist(tv, v) < 3.4 && Math.abs(v.speed) > 4) {
        tv.wrecked = true;
        GTA.crashSound();
        if (t - S.lastCarCrime > 6) { S.lastCarCrime = t; GTA.law('car_hit'); }
        break;
      }
    }
    for (const po of S.police) {
      if (GTA.dist(po, v) < 3.2 && Math.abs(v.speed) > 3 && t - S.lastCarCrime > 6) {
        S.lastCarCrime = t;
        GTA.crashSound();
        GTA.law('car_hit');
        break;
      }
    }
  };

  GTA.updatePlayer = function (dt) {
    const pl = S.player;
    const k = S.keys;
    let ax = 0, ay = 0;
    if (k['arrowup'] || k['z'] || k['w']) ay -= 1;
    if (k['arrowdown'] || k['s']) ay += 1;
    if (k['arrowleft'] || k['q'] || k['a']) ax -= 1;
    if (k['arrowright'] || k['d']) ax += 1;
    const moving = ax !== 0 || ay !== 0;
    if (pl.mode === 'foot') {
      const sprint = k['shift'] ? 4.2 : 2.2;
      if (moving) {
        const a = Math.atan2(ay, ax);
        pl.ang = a;
        pl.x += Math.cos(a) * sprint * dt;
        pl.y += Math.sin(a) * sprint * dt;
      }
      pl.speed = moving ? sprint : 0;
      for (const v of S.traffic) {
        if (v.wrecked) continue;
        if (GTA.dist(v, pl) < 2.4 && v.speed > 6) {
          GTA.damagePlayer(45);
          GTA.crashSound();
          GTA.toast('A\u00efe ! Un automobiliste press\u00e9 (art. 90 LCR : traverse aux passages !)', '#ff9d9d');
          break;
        }
      }
    } else {
      const V = GTA.VEHICLE[pl.vehicle.type];
      const v = pl.vehicle;
      if (v.type === 'tram') {
        let thr = 0;
        if (k['arrowup'] || k['z'] || k['w']) thr = 1;
        if (k['arrowdown'] || k['s']) thr = -1;
        v.speed = GTA.clamp(v.speed + thr * V.acc * dt, 0, V.vmax);
        v.tramDist = (v.tramDist || 0) + v.speed * dt;
        const track = GTA.tramTrackFor(v);
        if (track && track.length > 1) {
          const d = v.tramDist % GTA.trackTotal(track);
          const pos = GTA.trackPos(track, d);
          v.x = pos.x; v.y = pos.y; v.ang = pos.ang;
        }
      } else {
        const fwd = (k['arrowup'] || k['z'] || k['w']) ? 1 : (k['arrowdown'] || k['s']) ? -1 : 0;
        const steerIn = ((k['arrowleft'] || k['q'] || k['a']) ? -1 : 0) + ((k['arrowright'] || k['d']) ? 1 : 0);
        const vmax = V.vmax * (k[' '] ? 0.4 : 1);
        v.speed += fwd * V.acc * dt;
        if (!fwd) v.speed *= (1 - 0.6 * dt);
        v.speed = GTA.clamp(v.speed, -V.vmax * 0.4, vmax);
        const grip = k[' '] ? 2.6 : 1.6;
        v.ang += steerIn * grip * dt * GTA.clamp(Math.abs(v.speed) / 8, 0, 1) * (v.speed < 0 ? -1 : 1);
        v.x += Math.cos(v.ang) * v.speed * dt;
        v.y += Math.sin(v.ang) * v.speed * dt;
      }
      pl.x = v.x; pl.y = v.y;
      pl.speed = Math.abs(v.speed) * 3.6;
      GTA.checkDrivingCrimes();
    }
    if (S.wasted > 0) {
      S.wasted -= dt;
      if (S.wasted <= 0) GTA.hideOverlay();
    }
  };

  GTA.tryInteract = function () {
    const pl = S.player;
    if (pl.mode === 'foot') {
      const v = GTA.nearestVehicle(pl, 3.5);
      if (v) { GTA.enterVehicle(v); return; }
      for (const poi of S.pois) {
        if (GTA.dist(pl, GTA.poiWorld(poi)) < 14) { GTA.poiAction(poi); return; }
      }
      GTA.toast('Rien \u00e0 faire ici.');
    } else {
      GTA.exitVehicle();
    }
  };

  GTA.poiAction = function (poi) {
    switch (poi.type) {
      case 'migros':
        if (S.mission && S.mission.id === 'courses' && S.mission.step === 'pickup' && poi.nom === S.mission.migros) {
          S.mission.step = 'load';
          S.mission.loadT = 4;
          GTA.toast('Chargement des courses Migros...', '#a8e6a1');
        } else {
          S.chf = Math.max(0, S.chf - 12);
          GTA.toast('Courses au Comptoir : CHF 12 d\u00e9bit\u00e9s. La caissi\u00e8re te sourit.', '#a8e6a1');
          GTA.updateHUD();
        }
        break;
      case 'denner':
        S.hp = 100;
        GTA.toast('Denner : boisson \u00e0 CHF 1.90. Sant\u00e9 ! (PV restaur\u00e9s)', '#a8e6a1');
        break;
      case 'cafe':
        S.chf = Math.max(0, S.chf - 4);
        S.hp = Math.min(100, S.hp + 25);
        GTA.toast('Caf\u00e9 expresso : CHF 4. Le serveur t\u2019ignore, comme toujours.', '#a8e6a1');
        GTA.updateHUD();
        break;
      case 'kiosque':
        GTA.toast('Kiosque : presse genevoise et tabac.', '#ddd');
        break;
      case 'police':
        if (S.stars > 0) {
          GTA.fine(300 * S.stars, 'avouage volontaire \u2014 \u00e9toiles remises \u00e0 z\u00e9ro');
          S.stars = 0;
          GTA.Sound.setSiren(false);
        } else {
          GTA.toast('Poste de police : \u00ab Rien \u00e0 signaler. \u00bb', '#9fd8ff');
        }
        break;
      case 'decheterie':
        if (S.invPiles > 0) {
          const gain = S.invPiles * 15;
          S.chf += gain;
          GTA.toast(S.invPiles + ' pile(s) recycl\u00e9e(s) (+CHF ' + gain + '). Citoyen exemplaire !', '#a8e6a1');
          S.invPiles = 0;
          GTA.updateHUD();
        } else {
          GTA.toast('D\u00e9ch\u00e8terie : les piles ne vont JAMAIS \u00e0 la poubelle (art. 17 OED).', '#ddd');
        }
        break;
      case 'hopital':
        S.chf = Math.max(0, S.chf - 40);
        S.hp = 100;
        GTA.toast('HUG : brancard, attente de 4h, CHF 40. Tu es soign\u00e9.', '#a8e6a1');
        GTA.updateHUD();
        break;
      case 'animalerie':
        GTA.law('guinea');
        GTA.toast('Tu as achet\u00e9 UN SEUL cobaye. O\u00f9 est sa compagne ?', '#ffcf7a');
        break;
      case 'piscine':
        GTA.law('pool');
        break;
      case 'fuel':
        S.chf = Math.max(0, S.chf - 85);
        GTA.toast('Plein fait : CHF 85. Bienvenue en Suisse.', '#ffcf7a');
        GTA.updateHUD();
        break;
      case 'gare':
        GTA.toast('Gare Cornavin : ton CFF est retard\u00e9 de 3 minutes, \u00e9videmment.', '#ddd');
        break;
      case 'tpg_stop':
        GTA.toast('Arr\u00eat TPG : \u00ab Prochaine station : la m\u00eame qu\u2019avant. \u00bb', '#f5c56b');
        break;
      default:
        GTA.toast(poi.nom);
    }
  };

  GTA.nearestPOI = function (type, maxD) {
    let best = null, bd = maxD;
    for (const poi of S.pois) {
      if (poi.type !== type) continue;
      const d = GTA.dist(S.player, GTA.poiWorld(poi));
      if (d < bd) { bd = d; best = poi; }
    }
    return best;
  };

  GTA.MISSIONS = [
    {
      id: 'courses',
      titre: 'Livraison Migros Online',
      start() {
        const m = GTA.nearestPOI('migros', 4000) || S.pois.find(p => p.type === 'migros') || S.pois[0];
        const nodes = Object.values(S.graph.nodes);
        const drops = [];
        for (let i = 0; i < 3; i++) drops.push({ node: GTA.pick(nodes).id, done: false });
        S.mission = { id: this.id, step: 'pickup', migros: m ? m.nom : 'Migros', drops: drops, reward: 140 };
        return 'Va \u00e0 ' + (m ? m.nom : 'Migros') + ' et appuie sur F.';
      }
    },
    {
      id: 'tpg',
      titre: 'Chauffeur TPG (int\u00e9rim)',
      start() {
        S.mission = { id: this.id, step: 'vehicle', stops: 0, need: 4, reward: 110 };
        return 'Vole un v\u00e9hicule TPG (jaune) ou un tram.';
      }
    },
    {
      id: 'piles',
      titre: 'Collecte de piles (art. 17 OED)',
      start() {
        const nodes = Object.values(S.graph.nodes);
        S.piles = [];
        for (let i = 0; i < 5; i++) {
          const n = GTA.pick(nodes);
          S.piles.push({ x: n.x + GTA.rand(-5, 5), y: n.y + GTA.rand(-5, 5), taken: false });
        }
        S.mission = { id: this.id, step: 'collect', taken: 0, need: 5, reward: 90 };
        return 'Ramasse 5 piles (F \u00e0 proximit\u00e9).';
      }
    },
    {
      id: 'evasion',
      titre: 'Vice de proc\u00e9dure',
      start() {
        S.mission = { id: this.id, step: 'run', t: 90, reward: 160 };
        return 'Survis 90 s sans te faire interpiler.';
      }
    }
  ];

  GTA.startMission = function () {
    const m = GTA.MISSIONS[S.missionIdx % GTA.MISSIONS.length];
    S.missionIdx++;
    const first = m.start();
    GTA.toast('NOUVELLE MISSION : ' + m.titre, '#ffd66b');
    GTA.toast(first, '#ffd66b');
    GTA.updateHUD();
  };

  GTA.updateMission = function (dt) {
    const M = S.mission;
    if (!M) return;
    const pl = S.player;
    if (M.id === 'courses') {
      if (M.step === 'load') {
        M.loadT -= dt;
        if (M.loadT <= 0) {
          M.step = 'deliver';
          GTA.toast('Courses charg\u00e9es ! Livre aux 3 adresses (marqueurs verts).', '#a8e6a1');
        }
      } else if (M.step === 'deliver') {
        for (const d of M.drops) {
          if (d.done) continue;
          const n = S.graph.nodes[d.node];
          if (n && GTA.dist(pl, n) < 10) {
            d.done = true;
            GTA.beep(660, 0.12, 'sine', 0.07);
            GTA.toast('Colis livr\u00e9 (' + M.drops.filter(x => x.done).length + '/3)', '#a8e6a1');
          }
          break;
        }
        if (M.drops.every(d => d.done)) {
          S.chf += M.reward;
          GTA.toast('Mission r\u00e9ussie ! +CHF ' + M.reward + '. La Migros te remercie.', '#a8e6a1');
          GTA.beep(880, 0.15, 'sine', 0.08);
          S.mission = null;
          GTA.updateHUD();
        }
      }
    } else if (M.id === 'tpg') {
      if (M.step === 'vehicle') {
        if (pl.mode === 'car' && (pl.vehicle.type === 'tpg' || pl.vehicle.type === 'tram')) {
          M.step = 'drive';
          GTA.toast('Bienvenue aux TPG. Effectue ' + M.need + ' arr\u00eats.', '#f5c56b');
        }
      } else if (M.step === 'drive') {
        if (pl.mode !== 'car' || (pl.vehicle.type !== 'tpg' && pl.vehicle.type !== 'tram')) {
          S.mission = null;
          GTA.toast('Mission abandonn\u00e9e : tu as quitt\u00e9 le v\u00e9hicule TPG.', '#ff9d9d');
          GTA.updateHUD();
          return;
        }
        for (const st of GTA.BAKED.tpgStops) {
          const bn = GTA.BAKED.nodes[st.node];
          if (!bn) continue;
          const wp = GTA.toWorld(bn[0], bn[1]);
          if (GTA.dist(pl, wp) < 18 && (M.lastStopT || 0) + 6 < GTA.now()) {
            M.stops++;
            M.lastStopT = GTA.now();
            GTA.beep(520, 0.15, 'sine', 0.07);
            GTA.toast('Arr\u00eat effectu\u00e9 \u00ab ' + st.nom + ' \u00bb (' + M.stops + '/' + M.need + ')', '#f5c56b');
            break;
          }
        }
        if (M.stops >= M.need) {
          S.chf += M.reward;
          GTA.toast('Service termin\u00e9 ! +CHF ' + M.reward + '. Les TPG t\u2019embauchent (CDD).', '#a8e6a1');
          S.mission = null;
          GTA.updateHUD();
        }
      }
    } else if (M.id === 'piles') {
      if (M.step === 'collect') {
        for (const p of S.piles) {
          if (p.taken) continue;
          if (GTA.dist(pl, p) < 5) {
            p.taken = true;
            S.invPiles++;
            M.taken++;
            GTA.beep(600, 0.1, 'sine', 0.06);
            GTA.toast('Pile ramass\u00e9e (' + M.taken + '/' + M.need + ')', '#a8e6a1');
          }
        }
        if (M.taken >= M.need) M.step = 'deliver';
      } else if (M.step === 'deliver') {
        const d = GTA.nearestPOI('decheterie', 4000);
        if (d && GTA.dist(pl, GTA.poiWorld(d)) < 14) {
          const gain = M.reward + S.invPiles * 15;
          S.chf += gain;
          GTA.toast('Piles recycl\u00e9es ! +CHF ' + gain + '. La nature te remercie.', '#a8e6a1');
          S.invPiles = 0;
          S.mission = null;
          GTA.updateHUD();
        }
      }
    } else if (M.id === 'evasion') {
      M.t -= dt;
      if (M.t <= 0) {
        S.chf += M.reward;
        GTA.toast('Classement sans suite : +CHF ' + M.reward + '. Le juge s\u2019excuse.', '#a8e6a1');
        S.stars = 0;
        S.mission = null;
        GTA.updateHUD();
      }
    }
  };

  GTA.dropLitter = function () {
    if (S.player.mode !== 'car') { GTA.toast('Il faut \u00eatre en voiture pour jeter par la fen\u00eatre (art. 26a LCR).'); return; }
    if (S.invPiles > 0) {
      S.invPiles--;
      GTA.law('battery');
      S.piles.push({ x: S.player.x, y: S.player.y, taken: false });
      GTA.toast('Pile jet\u00e9e par la fen\u00eatre. La d\u00e9ch\u00e8terie jugera.', '#ff9d9d');
    } else {
      GTA.law('litter');
    }
  };

  GTA.honk = function () {
    const t = GTA.now();
    GTA.beep(370, 0.35, 'sawtooth', 0.09);
    if (t - S.lastHonk > 20 && S.player.mode === 'car') {
      S.lastHonk = t;
      GTA.law('honk');
    }
  };

  GTA.washCar = function () {
    if (S.player.mode !== 'car') { GTA.toast('Tu ne peux pas laver une voiture \u00e0 pied.'); return; }
    let nearWater = false;
    outer:
    for (const w of GTA.BAKED.water) {
      for (const p of w.pts) {
        const wp = GTA.toWorld(p[0], p[1]);
        if (GTA.dist(S.player, wp) < 90) { nearWater = true; break outer; }
      }
    }
    if (!nearWater) { GTA.toast('Va pr\u00e8s du Rh\u00f4ne ou du lac pour laver la voiture.'); return; }
    if (GTA.isSunday()) GTA.law('wash');
    else GTA.toast('C\u2019est ' + GTA.dayName() + ' : lavage autoris\u00e9. Voiture reluisante !');
  };

  GTA.randomLaw = function () {
    const t = GTA.now();
    if (t - S.lastRandomLaw < 25) { GTA.toast('Une infraction douteuse \u00e0 la fois, quand m\u00eame.'); return; }
    S.lastRandomLaw = t;
    GTA.law(GTA.pick(['lawn', 'flush', 'hazelnut', 'stairs', 'flower']));
  };

  GTA.cycleLayer = function () {
    S.layerIdx = (S.layerIdx + 1) % GTA.TILE_LAYERS.length;
    GTA.toast(GTA.TILE_LAYERS[S.layerIdx].nom, '#9fd8ff');
  };

  GTA.updateHUD = function () {
    const q = (id) => document.getElementById(id);
    if (!q('chf')) return;
    q('chf').textContent = 'CHF ' + S.chf.toFixed(0);
    q('stars').textContent = '\u2605'.repeat(S.stars) + '\u2606'.repeat(Math.max(0, 6 - S.stars));
    const h = Math.floor(S.hour), m = Math.floor((S.hour - h) * 60);
    q('clock').textContent = GTA.dayName() + ' ' + String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
    q('hp').textContent = 'PV ' + Math.max(0, Math.round(S.hp));
    const mp = q('mission');
    if (S.mission) {
      const def = GTA.MISSIONS.find(x => x.id === S.mission.id);
      let detail = '';
      if (S.mission.id === 'courses') {
        if (S.mission.step === 'pickup' || S.mission.step === 'load') detail = 'Passer \u00e0 ' + S.mission.migros;
        else detail = 'Livraisons : ' + S.mission.drops.filter(d => d.done).length + '/3';
      } else if (S.mission.id === 'tpg') detail = S.mission.step === 'vehicle' ? 'Trouver un v\u00e9hicule TPG' : 'Arr\u00eats : ' + S.mission.stops + '/' + S.mission.need;
      else if (S.mission.id === 'piles') detail = S.mission.step === 'collect' ? 'Piles : ' + S.mission.taken + '/' + S.mission.need : 'Aller \u00e0 la d\u00e9ch\u00e8terie';
      else if (S.mission.id === 'evasion') detail = 'Tenir encore ' + Math.ceil(S.mission.t) + ' s';
      mp.innerHTML = '<b>' + def.titre + '</b><br>' + detail;
    } else {
      mp.innerHTML = '<b>Mission libre</b><br>Appuie sur N pour une mission';
    }
  };

  GTA.updateWorldClock = function (dt) {
    S.hour += dt / 45;
    while (S.hour >= 24) {
      S.hour -= 24;
      S.day = (S.day + 1) % 7;
      if (S.day === 6) GTA.toast('\u00ab Dimanche \u00bb : ne tondez pas, ne lavez rien.', '#ffcf7a');
    }
    const t = GTA.now();
    if (S.stars > 0 && t - S.lastCrime > 40) {
      S.stars--;
      S.lastCrime = t;
      if (S.stars === 0) GTA.toast('La police a perdu ta trace. Ouf.', '#a8e6a1');
      GTA.updateHUD();
    }
    GTA.Sound.setSiren(S.stars > 0 && !S.paused);
  };
})();
