#!/usr/bin/env python3
"""Build data JSON files for Scan'Sallanches.

Sources (open data):
- SNCF "HORAIRES SNCF" GTFS (TGV, Intercites, TER, Leman Express) - ODbL
- SNCF GTFS-RT Trip Updates via proxy.transport.data.gouv.fr - ODbL
- Cars Region Haute-Savoie (74) GTFS - open licence
- MontenVelo GBFS feed (Fifteen / CC Pays du Mont-Blanc)
- OpenStreetMap (rail mainline geometry) - ODbL

Outputs into ../data : trains.json, trains_map.json, bus.json, bus_map.json,
trains_rt.json, bikes.json, rail.json
"""

import csv
import heapq
import io
import json
import math
import os
import re
import sys
import time
import urllib.parse
import urllib.request
import zipfile
import xml.etree.ElementTree as ET
from collections import defaultdict
from datetime import datetime, timedelta, timezone

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(BASE, "data-src")
OUT = os.path.join(BASE, "data")

SNCF_GTFS_URL = "https://eu.ftp.opendatasoft.com/sncf/plandata/Export_OpenData_SNCF_GTFS_NewTripId.zip"
CARS74_GTFS_URL = "https://api.oura3.cityway.fr/dataflow/offre-tc/download?provider=HAUTE_SAVOIE&dataFormat=GTFS&dataProfil=OPENDATA"
RT_URL = "https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates"
GBFS_BASE = "https://gbfs.partners.fifteen.eu/gbfs/2.2/mont_blanc/en"
OSM_OVERPASS = ["https://overpass.kumi.systems/api/interpreter",
                "https://overpass.private.coffee/api/interpreter"]
OSM_API = "https://api.openstreetmap.org/api/0.6/map"

TRAIN_STATIONS = [
    {"uic": "87746438", "label": "Sallanches - Combloux - M\u00e8g\u00e8ve"},
    {"uic": "87746479", "label": "Saint-Gervais-les-Bains-Le Fayet"},
    {"uic": "87746701", "label": "Chedde"},
]
RAIL_FROM_NAME = "Cluses"
RAIL_FROM_FALLBACK = (46.06147, 6.58277)
RAIL_TO_NAME = "Saint-Gervais-les-Bains-Le Fayet"
RAIL_TO_FALLBACK = (45.90642, 6.70133)
RAIL_BBOX = (6.56, 45.89, 6.72, 46.07)  # lon0, lat0, lon1, lat1

SALLANCES_INSEE = "74256"
BUS_HORIZON_DAYS = 12
TRAIN_HORIZON_DAYS = 45
MAP_DAYS = 3

SHORTEN = [
    ("Saint-Gervais-les-Bains", "St-Gervais"),
    ("Sallanches - Combloux - Meg\u00e8ve", "Sallanches"),
    ("Sallanches - Combloux - M\u00e8g\u00e8ve", "Sallanches"),
    ("La Roche-sur-Foron", "La Roche/Foron"),
    ("Aix-les-Bains-Le Revard", "Aix-les-Bains"),
    ("Lyon-Perrache", "Lyon"),
    ("Lyon Part Dieu", "Lyon"),
    ("Gen\u00e8ve", "Gen\u00e8ve"),
    ("GENEVE", "Gen\u00e8ve"),
    ("COPPET", "Coppet"),
    ("ST-GERVAIS", "St-Gervais"),
    ("EVIAN", "Evian"),
    ("ANNECY", "Annecy"),
    ("VALAIRON", "Vallorbe"),
    ("FRASNE", "Frasne"),
    ("BELLEGARDE", "Bellegarde"),
]


def shorten(name):
    if not name:
        return name
    for a, b in SHORTEN:
        if name == a or name.startswith(a):
            return name.replace(a, b, 1)
    return name


def http_get(url, timeout=180):
    req = urllib.request.Request(url, headers={"User-Agent": "ScanSallanches/1.0 (+github pages)"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def cached_download(url, fname, max_age_hours=20, refresh=False):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, fname)
    if not refresh and os.path.exists(path) and (time.time() - os.path.getmtime(path)) < max_age_hours * 3600:
        return path
    data = http_get(url)
    with open(path, "wb") as f:
        f.write(data)
    return path


def gtfs_rows(zpath, name):
    zf = zipfile.ZipFile(zpath)
    return csv.DictReader(io.TextIOWrapper(zf.open(name), encoding="utf-8-sig"))


def parse_gtfs_time(s):
    parts = s.split(":")
    return int(parts[0]) * 3600 + int(parts[1]) * 60 + int(parts[2])


def date_to_epoch(d):
    """Epoch of local (Europe/Paris) midnight of service date d (YYYYMMDD)."""
    from zoneinfo import ZoneInfo
    return int(datetime(int(d[:4]), int(d[4:6]), int(d[6:8]), tzinfo=ZoneInfo("Europe/Paris")).timestamp())


def write_json(fname, obj):
    os.makedirs(OUT, exist_ok=True)
    tmp = os.path.join(OUT, fname + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, os.path.join(OUT, fname))


def uic_of(stop_id):
    m = re.search(r"(\d{8})", stop_id)
    return m.group(1) if m else None


# ---------------------------------------------------------------------------
# Geometry helpers
# ---------------------------------------------------------------------------

def haversine(lat1, lon1, lat2, lon2):
    R = 6371000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))


def polyline_dists(pts):
    dists = [0.0]
    for i in range(1, len(pts)):
        dists.append(dists[-1] + haversine(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]))
    return dists


def point_to_segment(lat, lon, a, b):
    """Return (dist_along_seg_m, distance_to_seg_m) of the projection of point on AB."""
    ax, ay = math.radians(a[1]), math.radians(a[0])
    bx, by = math.radians(b[1]), math.radians(b[0])
    px, py = math.radians(lon), math.radians(lat)
    dx, dy = bx - ax, by - ay
    den = dx * dx + dy * dy
    if den == 0:
        return 0.0, haversine(lat, lon, a[0], a[1])
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / den))
    proj = (a[0] + math.degrees(t * (math.radians(b[0]) - math.radians(a[0]))),
            a[1] + math.degrees(t * (math.radians(b[1]) - math.radians(a[1]))))
    return t * haversine(a[0], a[1], b[0], b[1]), haversine(lat, lon, proj[0], proj[1])


def project_onto_polyline(pts, cum, lat, lon):
    best = (0.0, float("inf"))
    for i in range(1, len(pts)):
        t, d = point_to_segment(lat, lon, pts[i - 1], pts[i])
        if d < best[1]:
            best = (cum[i - 1] + t, d)
    return best[0]


def dp_simplify(pts, tol_m):
    """Douglas-Peucker with metric tolerance."""
    if len(pts) < 3:
        return pts[:]
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i0, i1 = stack.pop()
        if i1 <= i0 + 1:
            continue
        dmax, imax = -1.0, -1
        for i in range(i0 + 1, i1):
            _, d = point_to_segment(pts[i][0], pts[i][1], pts[i0], pts[i1])
            if d > dmax:
                dmax, imax = d, i
        if dmax > tol_m:
            keep[imax] = True
            stack.append((i0, imax))
            stack.append((imax, i1))
    return [p for p, k in zip(pts, keep) if k]


# ---------------------------------------------------------------------------
# Rail geometry from OpenStreetMap
# ---------------------------------------------------------------------------

def _overpass_rail(bbox):
    q = (f"[out:json][timeout:60];way({bbox[1]},{bbox[0]},{bbox[3]},{bbox[2]})"
         f"[railway=rail][!service];out geom;")
    data = urllib.parse.urlencode({"data": q}).encode()
    for base in OSM_OVERPASS:
        try:
            req = urllib.request.Request(base, data=data, headers={"User-Agent": "ScanSallanches/1.0"})
            return json.loads(http_get_req(req, 120))
        except Exception as e:
            print("  overpass mirror failed:", base, str(e)[:100])
    return None


def http_get_req(req, timeout):
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def _osm_api_rail(bbox):
    """Fetch railway=rail ways via OSM API 0.6 on a grid (50k node limit workaround)."""
    ways = []
    nodes = {}
    lon0, lat0, lon1, lat1 = bbox
    nlon = max(1, int(math.ceil((lon1 - lon0) / 0.035)))
    nlat = max(1, int(math.ceil((lat1 - lat0) / 0.022)))
    for i in range(nlon):
        for j in range(nlat):
            b = (round(lon0 + i * (lon1 - lon0) / nlon, 5), round(lat0 + j * (lat1 - lat0) / nlat, 5),
                 round(lon0 + (i + 1) * (lon1 - lon0) / nlon, 5), round(lat0 + (j + 1) * (lat1 - lat0) / nlat, 5))
            cache = os.path.join(CACHE, f"osm_map_{b[0]}_{b[1]}_{b[2]}_{b[3]}.osm")
            if os.path.exists(cache) and (time.time() - os.path.getmtime(cache)) < 48 * 3600:
                body = open(cache, "rb").read()
            else:
                try:
                    body = http_get(f"{OSM_API}?bbox={b[0]},{b[1]},{b[2]},{b[3]}", timeout=180)
                    with open(cache, "wb") as f:
                        f.write(body)
                except Exception as e:
                    print(f"  osm tile {b} failed: {str(e)[:80]}")
                    time.sleep(1)
                    continue
                time.sleep(1)
            try:
                root = ET.fromstring(body)
            except Exception:
                print(f"  osm tile {b}: unparseable body, skipped")
                continue
            for n in root.iter("node"):
                nodes[n.get("id")] = (float(n.get("lat")), float(n.get("lon")))
            for w in root.iter("way"):
                tags = {t.get("k"): t.get("v") for t in w.iter("tag")}
                if tags.get("railway") == "rail" and "service" not in tags:
                    ways.append([nd.get("ref") for nd in w.iter("nd")])
            print(f"  osm tile {b}: {len(ways)} rail ways so far")
    return ways, nodes


def build_rail():
    """Mainline polyline Cluses -> Saint-Gervais-Le Fayet via Sallanches (OSM)."""
    cache_path = os.path.join(CACHE, "rail_pts.json")
    if not os.path.exists(cache_path) or (time.time() - os.path.getmtime(cache_path)) > 48 * 3600:
        bbox = RAIL_BBOX
        chain = None
        over = _overpass_rail(bbox)
        if over and over.get("elements"):
            pts_all = []
            for el in over["elements"]:
                tags = el.get("tags") or {}
                if tags.get("service"):
                    continue
                g = el.get("geometry") or []
                if len(g) >= 2:
                    pts_all.append([(p["lat"], p["lon"]) for p in g])
            if pts_all:
                chain = pts_all[0]
                used = {0}
                while len(used) < len(pts_all):
                    end = chain[-1]
                    best, bd = None, 1e18
                    for k, pts in enumerate(pts_all):
                        if k in used:
                            continue
                        for rev in (False, True):
                            p = pts[-1] if rev else pts[0]
                            d = haversine(end[0], end[1], p[0], p[1])
                            if d < bd:
                                best, bd = (k, rev), d
                    if bd > 60 or best is None:
                        break
                    k, rev = best
                    seg = pts_all[k][::-1] if rev else pts_all[k]
                    chain = chain + seg[1:]
                    used.add(k)
            print("  rail from overpass:", len(used) if pts_all else 0, "ways stitched")
        if chain is None:
            way_nodes, nodes = _osm_api_rail(bbox)
            adj = defaultdict(set)
            nways = 0
            for ids in way_nodes:
                if all(i in nodes for i in ids) and len(ids) >= 2:
                    nways += 1
                    for a, b in zip(ids, ids[1:]):
                        adj[a].add(b)
                        adj[b].add(a)
            print("  rail from osm api:", nways, "ways,", len(nodes), "nodes")

            def nearest_node(pt):
                best, bd = None, 1e18
                for nid in adj:
                    la, lo = nodes[nid]
                    d = haversine(la, lo, pt[0], pt[1])
                    if d < bd:
                        best, bd = nid, d
                return best

            src = nearest_node(RAIL_FROM_FALLBACK)
            dst = nearest_node(RAIL_TO_FALLBACK)
            dist = {src: 0.0}
            prev = {}
            pq = [(0.0, src)]
            seen = set()
            while pq:
                d, u = heapq.heappop(pq)
                if u in seen:
                    continue
                seen.add(u)
                if u == dst:
                    break
                for v in adj[u]:
                    if v in seen:
                        continue
                    nd = d + haversine(nodes[u][0], nodes[u][1], nodes[v][0], nodes[v][1])
                    if nd < dist.get(v, 1e18):
                        dist[v] = nd
                        prev[v] = u
                        heapq.heappush(pq, (nd, v))
            if dst not in dist:
                raise RuntimeError("rail path not found between anchors")
            path_ids = [dst]
            while path_ids[-1] != src:
                path_ids.append(prev[path_ids[-1]])
            path_ids.reverse()
            chain = [nodes[i] for i in path_ids]
        pts = dp_simplify(chain, 5.0)
        with open(cache_path, "w") as f:
            json.dump(pts, f)
    else:
        pts = json.load(open(cache_path))
    cum = polyline_dists(pts)
    write_json("rail.json", {"generated": int(time.time()),
                             "pts": [[round(a, 6), round(b, 6)] for a, b in pts],
                             "length": round(cum[-1])})
    print("rail.json ok", len(pts), "pts", round(cum[-1] / 1000), "km")
    return pts, cum


# ---------------------------------------------------------------------------
# Trains (SNCF): theoretical schedules + map trips
# ---------------------------------------------------------------------------

class Tables:
    def __init__(self):
        self.names = []
        self.lines = []

    def nid(self, n):
        if n not in self.names:
            self.names.append(n)
        return self.names.index(n)

    def lid(self, l):
        if l not in self.lines:
            self.lines.append(l)
        return self.lines.index(l)


def build_trains(refresh):
    zpath = cached_download(SNCF_GTFS_URL, "sncf_gtfs.zip", refresh=refresh)
    uics = [s["uic"] for s in TRAIN_STATIONS]

    station_labels = {s["uic"]: s["label"] for s in TRAIN_STATIONS}
    stop_points = defaultdict(set)
    station_meta = {}
    stop_names = {}
    anchor_coords = {}
    for r in gtfs_rows(zpath, "stops.txt"):
        stop_names[r["stop_id"]] = r["stop_name"]
        for uic in uics:
            if uic in r["stop_id"]:
                stop_points[uic].add(r["stop_id"])
                if r["stop_id"].startswith("StopArea:"):
                    station_meta[uic] = (float(r["stop_lat"]), float(r["stop_lon"]))
        if r.get("location_type") == "1" and r["stop_name"] in (RAIL_FROM_NAME, RAIL_TO_NAME):
            anchor_coords[r["stop_name"]] = (float(r["stop_lat"]), float(r["stop_lon"]))
    for uic in uics:
        assert stop_points[uic], f"no stop points for {uic}"

    rail_pts, rail_cum = build_rail()

    target_sp = set().union(*stop_points.values())

    at_station = defaultdict(list)
    trips_needed = set()
    for r in gtfs_rows(zpath, "stop_times.txt"):
        sid = r["stop_id"]
        if sid in target_sp:
            uic = next(u for u in uics if u in sid)
            t = r["trip_id"]
            at_station[t].append((uic, int(r["stop_sequence"]),
                                  parse_gtfs_time(r["arrival_time"]), parse_gtfs_time(r["departure_time"])))
            trips_needed.add(t)

    trip_meta = {}
    for r in gtfs_rows(zpath, "trips.txt"):
        t = r["trip_id"]
        if t in trips_needed:
            trip_meta[t] = (r["service_id"], r["route_id"], r["trip_headsign"])

    routes = {}
    for r in gtfs_rows(zpath, "routes.txt"):
        routes[r["route_id"]] = r["route_short_name"]

    trip_stops = defaultdict(list)
    for r in gtfs_rows(zpath, "stop_times.txt"):
        t = r["trip_id"]
        if t in trips_needed:
            trip_stops[t].append((int(r["stop_sequence"]), r["stop_id"],
                                  parse_gtfs_time(r["arrival_time"]), parse_gtfs_time(r["departure_time"])))
    for t in trip_stops:
        trip_stops[t].sort()
    first_stop = {t: lst[0][1] for t, lst in trip_stops.items()}
    last_stop = {t: lst[-1][1] for t, lst in trip_stops.items()}

    stop_coords = {}
    for r in gtfs_rows(zpath, "stops.txt"):
        stop_coords[r["stop_id"]] = (float(r["stop_lat"]), float(r["stop_lon"]))

    needed_services = {m[0] for m in trip_meta.values()}
    svc_dates = defaultdict(set)
    for r in gtfs_rows(zpath, "calendar_dates.txt"):
        if r["service_id"] in needed_services and r["exception_type"] == "1":
            svc_dates[r["service_id"]].add(r["date"])

    names = Tables()
    now = time.time()
    start_date = datetime.now(timezone.utc) - timedelta(hours=2)
    horizon_end = start_date + timedelta(days=TRAIN_HORIZON_DAYS)
    map_end = start_date + timedelta(days=MAP_DAYS)

    stations = {}
    for uic in uics:
        lat, lon = station_meta.get(uic, (0, 0))
        stations[uic] = {"label": station_labels[uic], "lat": lat, "lon": lon, "dep": [], "arr": []}

    map_trips = []
    for t, meta in trip_meta.items():
        service_id, route_id, headsign = meta
        dates = svc_dates.get(service_id)
        if not dates:
            continue
        line = routes.get(route_id, "?")
        li = names.lid(line)
        num = ""
        m = re.match(r"OCESN(\d+)[FR]", t)
        if m:
            num = m.group(1)
        num = (headsign or num).strip()
        head = names.nid(shorten(stop_names.get(last_stop[t], "")))
        orig = names.nid(shorten(stop_names.get(first_stop[t], "")))
        for (uic, seq, arr_t, dep_t) in at_station[t]:
            for d in dates:
                if not (start_date.strftime("%Y%m%d") <= d <= horizon_end.strftime("%Y%m%d")):
                    continue
                base = date_to_epoch(d)
                stations[uic]["dep"].append([base + dep_t, li, num, head, orig, t])
                stations[uic]["arr"].append([base + arr_t, li, num, head, orig, t])

        is_cte = ":CTE:" in t or "_R:CTE" in t
        map_dates = sorted(d for d in dates if d <= map_end.strftime("%Y%m%d"))
        if not map_dates or is_cte:
            continue
        raw = [(sq, sid, arr_t if arr_t is not None else dep_t) for (sq, sid, arr_t, dep_t) in trip_stops[t]]
        dists = [project_onto_polyline(rail_pts, rail_cum, *stop_coords[sid]) for (sq, sid, ts) in raw]
        direction = -1 if len(dists) > 1 and dists[-1] < dists[0] else 1
        last = dists[0] if direction == 1 else dists[-1]
        stops = []
        for k, (sq, sid, ts) in enumerate(raw):
            d = dists[k]
            if direction == 1:
                d = max(d, last)
                last = d
            else:
                d = min(d, last)
                last = d
            stops.append([ts, round(d), uic_of(sid) or ""])
        map_trips.append({"id": t, "li": li, "num": num, "head": head, "orig": orig,
                          "dates": map_dates, "stops": stops})

    for uic in uics:
        stations[uic]["dep"].sort(key=lambda e: e[0])
        stations[uic]["arr"].sort(key=lambda e: e[0])

    write_json("trains.json", {
        "generated": int(now),
        "horizon_days": TRAIN_HORIZON_DAYS,
        "lines": names.lines,
        "names": names.names,
        "stations": stations,
    })
    print("trains.json ok", {u: (len(stations[u]["dep"]), len(stations[u]["arr"])) for u in uics})

    write_json("trains_map.json", {
        "generated": int(now),
        "lines": names.lines,
        "names": names.names,
        "trips": map_trips,
    })
    print("trains_map.json ok", len(map_trips), "trips (CTE excluded)")


# ---------------------------------------------------------------------------
# GTFS-RT decoding (minimal protobuf reader, no dependencies)
# ---------------------------------------------------------------------------

def _varint(b, i):
    v = 0
    s = 0
    while True:
        x = b[i]
        i += 1
        v |= (x & 0x7F) << s
        if not x & 0x80:
            return v, i
        s += 7


def _fields(b):
    i = 0
    n = len(b)
    while i < n:
        tag, i = _varint(b, i)
        fn, wt = tag >> 3, tag & 7
        if wt == 0:
            v, i = _varint(b, i)
            yield fn, v
        elif wt == 2:
            l, i = _varint(b, i)
            yield fn, b[i:i + l]
            i += l
        else:
            raise ValueError(f"unsupported wire type {wt}")


def _zigzag(v):
    return (v >> 1) ^ -(v & 1)


def build_trains_rt(uics):
    try:
        data = http_get(RT_URL, timeout=60)
    except Exception as e:
        print("RT fetch failed:", e)
        if os.path.exists(os.path.join(OUT, "trains_rt.json")):
            print("keeping previous trains_rt.json")
            return
        data = b""

    known = set()
    mp = os.path.join(OUT, "trains_map.json")
    if os.path.exists(mp):
        try:
            known = {t["id"] for t in json.load(open(mp))["trips"]}
        except Exception:
            known = set()

    trips = defaultdict(dict)
    all_stops = {}
    for fn, v in _fields(data):
        if fn != 2:
            continue
        tid = None
        stus = []
        for f, v2 in _fields(v):
            if f == 3:
                for f3, v3 in _fields(v2):
                    if f3 == 1:
                        for f4, v4 in _fields(v3):
                            if f4 == 1:
                                tid = v4.decode()
                    elif f3 == 2:
                        stus.append(v3)
        if not tid:
            continue
        if known and tid not in known:
            continue
        for stu in stus:
            stop_id = None
            arr = dep = None
            skip = False
            for f, v3 in _fields(stu):
                if f == 4:
                    stop_id = v3.decode()
                elif f in (2, 3):
                    delay = 0
                    ts = None
                    for f2, v4 in _fields(v3):
                        if f2 == 1:
                            delay = _zigzag(v4)
                        elif f2 == 2:
                            ts = v4
                    evt = {"delay": delay}
                    if ts:
                        evt["t"] = ts
                    if f == 2:
                        arr = evt
                    else:
                        dep = evt
                elif f == 5:
                    skip = v3 == 1
            if not stop_id:
                continue
            uic = next((u for u in uics if u in stop_id), None)
            if uic:
                entry = {}
                if arr:
                    entry["a"] = arr
                if dep:
                    entry["d"] = dep
                if skip:
                    entry["skip"] = True
                if entry:
                    trips[tid][uic] = entry
            if tid in known:
                a_t = arr.get("t") if arr else None
                d_t = dep.get("t") if dep else None
                a_d = arr.get("delay", 0) if arr else 0
                d_d = dep.get("delay", 0) if dep else 0
                all_stops.setdefault(tid, []).append(
                    [uic_of(stop_id) or "", a_t, d_t, a_d, d_d, 1 if skip else 0])

    out = {"updated": int(time.time()), "trips": dict(trips), "all": all_stops}
    write_json("trains_rt.json", out)
    print("trains_rt.json ok", len(trips), "station updates,", len(all_stops), "full sequences")


# ---------------------------------------------------------------------------
# Bus (Cars Region 74): schedules + map trips with shapes
# ---------------------------------------------------------------------------

def build_bus():
    zpath = cached_download(CARS74_GTFS_URL, "cars74_gtfs.zip")
    lines = Tables()

    stops = {}
    for r in gtfs_rows(zpath, "stops.txt"):
        if f"FR:{SALLANCES_INSEE}:" in r["stop_id"] and r.get("location_type", "0") in ("", "0"):
            stops[r["stop_id"]] = r
    assert stops, "no Sallanches bus stops found"

    grouped = defaultdict(list)
    for s in stops.values():
        grouped[s["stop_name"]].append(s)

    stop_ids = set(stops)
    stop_events = defaultdict(list)
    trips_needed = set()
    for r in gtfs_rows(zpath, "stop_times.txt"):
        if r["stop_id"] in stop_ids:
            stop_events[r["stop_id"]].append(r)
            trips_needed.add(r["trip_id"])

    trip_meta = {}
    for r in gtfs_rows(zpath, "trips.txt"):
        if r["trip_id"] in trips_needed:
            trip_meta[r["trip_id"]] = (r["service_id"], r["route_id"], r["trip_headsign"], r.get("shape_id", ""))

    routes = {}
    for r in gtfs_rows(zpath, "routes.txt"):
        routes[r["route_id"]] = r["route_short_name"]

    services = {m[0] for m in trip_meta.values()}
    active = defaultdict(set)
    for r in gtfs_rows(zpath, "calendar.txt"):
        if r["service_id"] in services:
            days = [k for k, v in (("1", "monday"), ("2", "tuesday"), ("3", "wednesday"), ("4", "thursday"),
                                   ("5", "friday"), ("6", "saturday"), ("7", "sunday")) if r[v] == "1"]
            d0 = datetime.strptime(r["start_date"], "%Y%m%d").date()
            d1 = datetime.strptime(r["end_date"], "%Y%m%d").date()
            d = d0
            while d <= d1:
                if str(d.isoweekday()) in days:
                    active[r["service_id"]].add(d.strftime("%Y%m%d"))
                d += timedelta(days=1)
    for r in gtfs_rows(zpath, "calendar_dates.txt"):
        sid = r["service_id"]
        if sid in services:
            if r["exception_type"] == "1":
                active[sid].add(r["date"])
            elif r["exception_type"] == "2":
                active[sid].discard(r["date"])

    start_date = datetime.now(timezone.utc) - timedelta(hours=2)
    horizon_end = start_date + timedelta(days=BUS_HORIZON_DAYS)
    map_end = start_date + timedelta(days=MAP_DAYS)

    trip_seq = defaultdict(list)
    for r in gtfs_rows(zpath, "stop_times.txt"):
        t = r["trip_id"]
        if t in trips_needed:
            sd = r.get("shape_dist_traveled")
            trip_seq[t].append((int(r["stop_sequence"]), r["stop_id"],
                                parse_gtfs_time(r["departure_time"]), parse_gtfs_time(r["arrival_time"]),
                                float(sd) if sd else None))
    for t in trip_seq:
        trip_seq[t].sort()

    shape_ids = {m[3] for m in trip_meta.values() if m[3]}
    raw_shapes = defaultdict(list)
    for r in gtfs_rows(zpath, "shapes.txt"):
        if r["shape_id"] in shape_ids:
            sd = r["shape_dist_traveled"]
            raw_shapes[r["shape_id"]].append((int(r["shape_pt_sequence"]),
                                              float(r["shape_pt_lat"]), float(r["shape_pt_lon"]),
                                              float(sd) if sd else None))
    shapes = {}
    shape_cum = {}
    for sid, pts in raw_shapes.items():
        pts.sort()
        coords = [(p[1], p[2]) for p in pts]
        simp = dp_simplify(coords, 15.0)
        shapes[sid] = [[round(a, 6), round(b, 6)] for a, b in simp]
        shape_cum[sid] = polyline_dists(simp)

    stop_coords = {}
    for r in gtfs_rows(zpath, "stops.txt"):
        stop_coords[r["stop_id"]] = (float(r["stop_lat"]), float(r["stop_lon"]))

    out_stops = []
    seen_trips = set()
    for name, group in sorted(grouped.items()):
        ev = []
        lat = lon = 0.0
        for s in group:
            lat, lon = float(s["stop_lat"]), float(s["stop_lon"])
            for r in stop_events.get(s["stop_id"], []):
                meta = trip_meta.get(r["trip_id"])
                if not meta:
                    continue
                service_id, route_id, headsign, shape_id = meta
                dates = active.get(service_id)
                if not dates:
                    continue
                li = lines.lid(routes.get(route_id, "?"))
                hd = lines.nid(shorten(headsign or name))
                t = parse_gtfs_time(r["departure_time"])
                for d in sorted(dates):
                    if not (start_date.strftime("%Y%m%d") <= d <= horizon_end.strftime("%Y%m%d")):
                        continue
                    ev.append([date_to_epoch(d) + t, li, hd, r["trip_id"]])
                    seen_trips.add(r["trip_id"])
        ev.sort(key=lambda e: e[0])
        out_stops.append({"id": group[0]["stop_id"], "name": name, "lat": lat, "lon": lon, "dep": ev})

    map_trips = []
    for t in sorted(seen_trips):
        meta = trip_meta.get(t)
        if not meta:
            continue
        service_id, route_id, headsign, shape_id = meta
        dates = sorted(d for d in active.get(service_id, ()) if d <= map_end.strftime("%Y%m%d"))
        if not dates or not shape_id or shape_id not in shapes:
            continue
        cum = shape_cum[shape_id]
        seq = []
        last = -1.0
        for (sq, sid, dep_t, arr_t, sd) in trip_seq.get(t, []):
            if sd is not None:
                d = min(max(sd, 0.0), cum[-1])
            elif sid in stop_coords:
                d = project_onto_polyline(shapes[shape_id], cum, *stop_coords[sid])
            else:
                d = 0.0
            d = max(d, last)
            last = d
            tt = dep_t if dep_t is not None else arr_t
            seq.append([tt, round(d)])
        map_trips.append({"id": t, "li": lines.lid(routes.get(route_id, "?")),
                          "head": lines.nid(shorten(headsign or "")), "dates": dates,
                          "shape": shape_id, "stops": seq})

    write_json("bus.json", {
        "generated": int(time.time()),
        "horizon_days": BUS_HORIZON_DAYS,
        "lines": lines.lines,
        "names": lines.names,
        "stops": out_stops,
    })
    print("bus.json ok", len(out_stops), "stops", sum(len(s["dep"]) for s in out_stops), "events")

    write_json("bus_map.json", {
        "generated": int(time.time()),
        "lines": lines.lines,
        "names": lines.names,
        "shapes": shapes,
        "trips": map_trips,
    })
    print("bus_map.json ok", len(map_trips), "trips,", len(shapes), "shapes")


# ---------------------------------------------------------------------------
# MontenVelo GBFS
# ---------------------------------------------------------------------------

def build_bikes():
    info = json.loads(http_get(f"{GBFS_BASE}/station_information.json", timeout=60))
    status = json.loads(http_get(f"{GBFS_BASE}/station_status.json", timeout=60))
    infos = {s["station_id"]: s for s in info["data"]["stations"]}
    out = []
    for s in status["data"]["stations"]:
        i = infos.get(s["station_id"], {})
        vt = {v["vehicle_type_id"]: v["count"] for v in s.get("vehicle_types_available", [])}
        out.append({
            "id": s["station_id"],
            "name": i.get("name", s["station_id"]),
            "lat": i.get("lat", 0),
            "lon": i.get("lon", 0),
            "b": s.get("num_bikes_available", vt.get("1", 0)),
            "d": s.get("num_docks_available", 0),
            "cap": i.get("capacity", s.get("num_docks_available", 0) + s.get("num_bikes_available", 0)),
            "inst": bool(s.get("is_installed", True)),
            "rent": bool(s.get("is_renting", True)),
            "ret": bool(s.get("is_returning", True)),
        })
    out.sort(key=lambda s: s["name"].lower())
    write_json("bikes.json", {"updated": int(time.time()), "ttl": info.get("ttl", 60), "stations": out})
    print("bikes.json ok", len(out), "stations")


def main():
    refresh = "--refresh" in sys.argv
    mode = "full"
    for a in sys.argv[1:]:
        if a.startswith("--mode="):
            mode = a.split("=", 1)[1]
    uics = [s["uic"] for s in TRAIN_STATIONS]
    if mode == "rt":
        build_trains_rt(uics)
        build_bikes()
    else:
        build_rail()
        build_trains(refresh)
        build_bus()
        build_trains_rt(uics)
        build_bikes()


if __name__ == "__main__":
    main()
