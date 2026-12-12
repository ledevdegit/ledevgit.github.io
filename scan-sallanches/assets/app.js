"use strict";

const TZ = "Europe/Paris";
const $ = (sel) => document.querySelector(sel);

const state = {
  trains: null,
  rt: null,
  bus: null,
  bikes: null,
  station: "87746438",
  dayOffset: 0,
  busOpen: new Set(),
};

function fetchJSON(url) {
  return fetch(url + "?t=" + Date.now(), { cache: "no-store" }).then((r) => {
    if (!r.ok) throw new Error(r.status + " " + url);
    return r.json();
  });
}

function tzOffsetMs(epochMs) {
  const s = new Date(epochMs).toLocaleString("sv-SE", { timeZone: TZ, hour12: false });
  return new Date(s.replace(" ", "T") + "+00:00").getTime() - epochMs;
}

function parisNow() {
  const d = new Date();
  const s = d.toLocaleString("sv-SE", { timeZone: TZ, hour12: false });
  return new Date(s.replace(" ", "T") + "+00:00").getTime() - tzOffsetMs(d.getTime());
}

function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
}

function fmtDay(ts) {
  return new Date(ts).toLocaleDateString("fr-FR", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
}

function parisDayStart(offset) {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("fr-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const noon = Date.parse(parts + "T12:00:00Z");
  return Date.parse(parts + "T00:00:00Z") - tzOffsetMs(noon) + offset * 86400000;
}

function minutesBetween(a, b) {
  return Math.round((a - b) / 60000);
}

function updatedLabel() {
  const now = Date.now();
  const srcs = [state.rt && state.rt.updated, state.bikes && state.bikes.updated, state.trains && state.trains.generated].filter(Boolean);
  if (!srcs.length) return "";
  const t = Math.min(...srcs);
  const m = Math.max(0, Math.round((now - t) / 60000));
  return "données " + (m <= 1 ? "à l'instant" : "il y a " + m + " min");
}

function lineBadge(line) {
  const isLex = /^L[1-7]$/.test(line);
  const isTgv = /^([PT]\\d+I?|TGV.*|INOUI.*)$/.test(line);
  const cls = isLex ? "badge lex" : isTgv ? "badge tgv" : "badge";
  return `<span class="${cls}">${line}</span>`;
}

function rtFor(tripId, uic) {
  if (!state.rt || !state.rt.trips[tripId]) return null;
  return state.rt.trips[tripId][uic] || null;
}

function applyRt(planned, ev, rtEntry) {
  if (!rtEntry) return { ts: planned, state: null };
  const key = ev === "dep" ? "d" : "a";
  let e = rtEntry[key];
  if (!e) e = rtEntry[ev === "dep" ? "a" : "d"];
  if (rtEntry.skip && !e) return { ts: planned, state: "cancelled" };
  if (!e) return { ts: planned, state: null };
  if (e.t != null) {
    const diff = Math.round((e.t - planned) / 60000);
    return { ts: e.t, state: diff > 0 ? "late" : diff < 0 ? "early" : "ontime", diff };
  }
  if (e.delay) {
    const diff = Math.round(e.delay / 60);
    return { ts: planned + e.delay, state: diff > 0 ? "late" : "ontime", diff };
  }
  return { ts: planned, state: "ontime", diff: 0 };
}

function stateLabel(st) {
  if (!st || st === "ontime") return `<span class="state ontime">à l'heure</span>`;
  if (st === "cancelled") return `<span class="state cancelled">supprimé</span>`;
  if (st === "early") return `<span class="state ontime">en avance</span>`;
  return "";
}

function delayLabel(diff) {
  if (!diff || diff <= 0) return "";
  const cls = diff >= 10 ? "verylate" : "late";
  return `<span class="state ${cls}">+${diff} min</span>`;
}

function renderTrains() {
  if (!state.trains) return;
  const uic = state.station;
  const st = state.trains.stations[uic];
  if (!st) return;

  const pills = $("#station-pills");
  pills.innerHTML = "";
  Object.entries(state.trains.stations).forEach(([id, s]) => {
    const b = document.createElement("button");
    b.className = "pill" + (id === state.station ? " active" : "");
    b.textContent = s.label;
    b.onclick = () => { state.station = id; renderTrains(); };
    pills.appendChild(b);
  });

  const dayStart = parisDayStart(state.dayOffset);
  const dayEnd = dayStart + 86400000;
  const now = parisNow();

  const dayPills = $("#day-pills");
  dayPills.innerHTML = "";
  for (let i = 0; i < 3; i++) {
    const b = document.createElement("button");
    b.className = "pill" + (i === state.dayOffset ? " active" : "");
    b.textContent = i === 0 ? "Aujourd'hui" : i === 1 ? "Demain" : fmtDay(parisDayStart(i));
    b.onclick = () => { state.dayOffset = i; renderTrains(); };
    dayPills.appendChild(b);
  }

  const names = state.trains.names;
  const lines = state.trains.lines;

  const renderBoard = (listEl, ev) => {
    listEl.innerHTML = "";
    const events = (st[ev] || []).filter((e) => e[0] >= dayStart && e[0] < dayEnd);
    if (!events.length) {
      listEl.innerHTML = `<li class="past"><span class="who">Aucun passage ce jour.</span></li>`;
      return;
    }
    for (const e of events) {
      const [tsP, li, num, head, orig, tripId] = e;
      const rt = applyRt(tsP, ev, rtFor(tripId, uic));
      const li2 = document.createElement("li");
      if (rt.ts < now) li2.className = "past";
      const cancelled = rt.state === "cancelled";
      const timeCls = cancelled ? ' style="text-decoration:line-through"' : "";
      li2.innerHTML =
        `<span class="time"${timeCls}>${fmtTime(tsP)}</span>` +
        lineBadge(lines[li]) +
        `<span class="who"><span class="dest"${timeCls}>${names[ev === "dep" ? head : orig] || "…"}</span>` +
        `<span class="via">${ev === "dep" ? "en provenance de " + (names[orig] || "?") : "à destination de " + (names[head] || "?")}</span></span>` +
        (cancelled ? `<span class="state cancelled">supprimé</span>` : delayLabel(rt.diff)) +
        (num ? `<span class="num">${num}</span>` : "");
      listEl.appendChild(li2);
    }
  };

  renderBoard($("#dep-list"), "dep");
  renderBoard($("#arr-list"), "arr");
  $("#updated").textContent = updatedLabel();
}

function renderBus() {
  if (!state.bus) return;
  const now = parisNow();
  const dayStart = parisDayStart(state.dayOffset);
  const dayEnd = dayStart + 86400000;
  const names = state.bus.names;
  const lines = state.bus.lines;
  const host = $("#bus-list");
  host.innerHTML = "";

  const stops = state.bus.stops
    .map((s) => {
      const next = s.dep.filter((e) => e[0] >= Math.max(now, dayStart) && e[0] < dayEnd);
      return { ...s, next };
    })
    .filter((s) => s.next.length > 0 || state.dayOffset === 0)
    .sort((a, b) => (a.next[0]?.[0] ?? Infinity) - (b.next[0]?.[0] ?? Infinity));

  if (!stops.length) {
    host.innerHTML = `<div class="err">Aucun bus prévu aujourd'hui dans les données.</div>`;
    return;
  }

  for (const s of stops) {
    const card = document.createElement("div");
    card.className = "stop-card" + (state.busOpen.has(s.id) ? " open" : "");
    const next3 = s.next.slice(0, 3).map((e) => fmtTime(e[0])).join(" · ");
    card.innerHTML =
      `<div class="stop-head"><span class="name">${s.name}</span>` +
      `<span class="next">${next3 ? "prochains : " + next3 : "—"}</span><span class="chev">›</span></div>` +
      `<div class="stop-body"><ul>` +
      s.next
        .map(
          (e) =>
            `<li><span class="time">${fmtTime(e[0])}</span>${lineBadge(lines[e[1]])}` +
            `<span class="who"><span class="dest">${names[e[2]] || ""}</span></span></li>`
        )
        .join("") +
      `</ul></div>`;
    card.querySelector(".stop-head").onclick = () => {
      if (state.busOpen.has(s.id)) state.busOpen.delete(s.id);
      else state.busOpen.add(s.id);
      card.classList.toggle("open");
    };
    host.appendChild(card);
  }
  $("#updated").textContent = updatedLabel();
}

function renderVelos() {
  if (!state.bikes) return;
  const center = [45.9357, 6.6365];
  const dist = (s) => {
    const R = 6371;
    const dLat = (s.lat - center[0]) * Math.PI / 180;
    const dLon = (s.lon - center[1]) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(center[0] * Math.PI / 180) * Math.cos(s.lat * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  };
  const stations = state.bikes.stations.map((s) => ({ ...s, km: dist(s) })).sort((a, b) => a.km - b.km);
  const totalBikes = stations.reduce((n, s) => n + s.b, 0);
  const totalDocks = stations.reduce((n, s) => n + s.d, 0);
  const sall = stations.filter((s) => s.km < 2.5);

  $("#velo-chips").innerHTML =
    `<div class="chip"><div class="v">${totalBikes}</div><div class="l">vélos disponibles</div></div>` +
    `<div class="chip"><div class="v">${totalDocks}</div><div class="l">places libres</div></div>` +
    `<div class="chip"><div class="v">${sall.length}</div><div class="l">stations à Sallanches</div></div>` +
    `<div class="chip"><div class="v">${stations.length}</div><div class="l">stations Pays du Mont-Blanc</div></div>`;

  const row = (s) => {
    const cap = s.cap || s.b + s.d || 1;
    const pct = Math.min(100, Math.round((s.b / cap) * 100));
    return (
      `<div class="velo-row${s.inst && s.rent ? "" : " off"}">` +
      `<span class="velo-name"><span class="vn">${s.name.trim()}</span>` +
      `<span class="vd">${s.km < 2.5 ? "Sallanches" : "à " + s.km.toFixed(1) + " km"}${s.inst && s.rent ? "" : " · hors service"}</span></span>` +
      `<span class="bar"><i style="width:${pct}%"></i></span>` +
      `<span class="bikes">${s.b}</span><span class="docks">/ ${s.d} places</span></div>`
    );
  };

  const host = $("#velo-list");
  host.innerHTML = "";
  const h1 = document.createElement("div");
  h1.className = "group-h";
  h1.textContent = "À Sallanches";
  host.appendChild(h1);
  sall.forEach((s) => host.insertAdjacentHTML("beforeend", row(s)));
  if (!sall.length) host.insertAdjacentHTML("beforeend", `<div class="note">Aucune station à moins de 2,5 km.</div>`);
  const h2 = document.createElement("div");
  h2.className = "group-h";
  h2.textContent = "Pays du Mont-Blanc";
  host.appendChild(h2);
  stations.filter((s) => s.km >= 2.5).forEach((s) => host.insertAdjacentHTML("beforeend", row(s)));
  $("#updated").textContent = updatedLabel();
}

function switchTab(name) {
  document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === "tab-" + name));
  if (window.scanMap) window.scanMap.onTab(name);
}

async function loadStatic() {
  const [trains, bus] = await Promise.all([fetchJSON("data/trains.json"), fetchJSON("data/bus.json")]);
  state.trains = trains;
  state.bus = bus;
}

async function loadLive() {
  try {
    const [rt, bikes] = await Promise.all([fetchJSON("data/trains_rt.json"), fetchJSON("data/bikes.json")]);
    state.rt = rt;
    state.bikes = bikes;
  } catch (e) {
    console.error(e);
  }
  renderTrains();
  renderVelos();
  renderBus();
}

async function init() {
  document.querySelectorAll(".tab").forEach((b) => (b.onclick = () => switchTab(b.dataset.tab)));
  try {
    await loadStatic();
  } catch (e) {
    document.querySelector("main").innerHTML = `<div class="err">Impossible de charger les données : ${e.message}</div>`;
    return;
  }
  renderTrains();
  renderBus();
  await loadLive();
  setInterval(async () => {
    await loadLive();
  }, 60000);
}

init();
