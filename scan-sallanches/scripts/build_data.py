#!/usr/bin/env python3
"""Build data JSON files for Scan'Sallanches.

Sources (open data):
- SNCF "HORAIRES SNCF" GTFS (TGV, Intercites, TER, Leman Express) - ODbL
- SNCF GTFS-RT Trip Updates via proxy.transport.data.gouv.fr - ODbL
- Cars Region Haute-Savoie (74) GTFS - open licence
- MontenVelo GBFS feed (Fifteen / CC Pays du Mont-Blanc)

Outputs into ../data : trains.json, trains_rt.json, bus.json, bikes.json
"""

import csv
import io
import json
import os
import re
import sys
import time
import urllib.request
import zipfile
from collections import defaultdict
from datetime import datetime, timedelta, timezone

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(BASE, "data-src")
OUT = os.path.join(BASE, "data")

SNCF_GTFS_URL = "https://eu.ftp.opendatasoft.com/sncf/plandata/Export_OpenData_SNCF_GTFS_NewTripId.zip"
CARS74_GTFS_URL = "https://api.oura3.cityway.fr/dataflow/offre-tc/download?provider=HAUTE_SAVOIE&dataFormat=GTFS&dataProfil=OPENDATA"
RT_URL = "https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates"
GBFS_BASE = "https://gbfs.partners.fifteen.eu/gbfs/2.2/mont_blanc/en"

TRAIN_STATIONS = [
    {"uic": "87746438", "label": "Sallanches - Combloux - M\u00e8g\u00e8ve"},
    {"uic": "87746479", "label": "Saint-Gervais-les-Bains-Le Fayet"},
    {"uic": "87746701", "label": "Chedde"},
]
SALLANCES_INSEE = "74256"
BUS_HORIZON_DAYS = 12
TRAIN_HORIZON_DAYS = 45
PARIS_TZ = timezone(timedelta(hours=1))  # fixed offset only for "now" bucketing; events use epochs

SHORTEN = [
    ("Saint-Gervais-les-Bains", "St-Gervais"),
    ("Sallanches - Combloux - Meg\u00e8ve", "Sallanches"),
    ("Sallanches - Combloux - M\u00e8g\u00e8ve", "Sallanches"),
    ("Annemasse", "Annemasse"),
    ("Cluses", "Cluses"),
    ("La Roche-sur-Foron", "La Roche/Foron"),
    ("Annecy", "Annecy"),
    ("Aix-les-Bains-Le Revard", "Aix-les-Bains"),
    ("Chamb\u00e9ry", "Chamb\u00e9ry"),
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
    return int(datetime(int(d[:4]), int(d[4:6]), int(d[6:8]), tzinfo=timezone.utc).timestamp())


# ---------------------------------------------------------------------------
# Trains (SNCF)
# ---------------------------------------------------------------------------

def build_trains():
    zpath = cached_download(SNCF_GTFS_URL, "sncf_gtfs.zip")
    uics = [s["uic"] for s in TRAIN_STATIONS]

    station_labels = {s["uic"]: s["label"] for s in TRAIN_STATIONS}
    stop_points = defaultdict(set)   # uic -> {stop_id}
    station_meta = {}
    for r in gtfs_rows(zpath, "stops.txt"):
        for uic in uics:
            if uic in r["stop_id"]:
                stop_points[uic].add(r["stop_id"])
                if r["stop_id"].startswith("StopArea:"):
                    station_meta[uic] = (float(r["stop_lat"]), float(r["stop_lon"]))
    for uic in uics:
        assert stop_points[uic], f"no stop points for {uic}"

    target_sp = set().union(*stop_points.values())

    stop_names = {}
    for r in gtfs_rows(zpath, "stops.txt"):
        stop_names[r["stop_id"]] = r["stop_name"]

    # pass 1: stop_times at target stops
    at_station = defaultdict(list)   # trip_id -> [(uic, seq, arr, dep)]
    trips_needed = set()
    for r in gtfs_rows(zpath, "stop_times.txt"):
        sid = r["stop_id"]
        if sid in target_sp:
            uic = next(u for u in uics if u in sid)
            t = r["trip_id"]
            at_station[t].append((uic, int(r["stop_sequence"]), parse_gtfs_time(r["arrival_time"]), parse_gtfs_time(r["departure_time"])))
            trips_needed.add(t)

    # pass 2: trip metadata
    trip_meta = {}
    for r in gtfs_rows(zpath, "trips.txt"):
        t = r["trip_id"]
        if t in trips_needed:
            trip_meta[t] = (r["service_id"], r["route_id"], r["trip_headsign"])

    routes = {}
    for r in gtfs_rows(zpath, "routes.txt"):
        routes[r["route_id"]] = r["route_short_name"]

    # pass 3: full stop_times for needed trips (origin / destination)
    first_stop, last_stop = {}, {}
    seqs = defaultdict(list)
    for r in gtfs_rows(zpath, "stop_times.txt"):
        t = r["trip_id"]
        if t in trips_needed:
            seqs[t].append((int(r["stop_sequence"]), r["stop_id"]))
    for t, lst in seqs.items():
        lst.sort()
        first_stop[t] = lst[0][1]
        last_stop[t] = lst[-1][1]

    # pass 4: service dates (SNCF GTFS has calendar_dates only)
    needed_services = {m[0] for m in trip_meta.values()}
    svc_dates = defaultdict(set)
    for r in gtfs_rows(zpath, "calendar_dates.txt"):
        if r["service_id"] in needed_services and r["exception_type"] == "1":
            svc_dates[r["service_id"]].add(r["date"])

    # build event lists
    names = []
    name_idx = {}
    def nid(n):
        if n not in name_idx:
            name_idx[n] = len(names)
            names.append(n)
        return name_idx[n]

    lines = []
    line_idx = {}
    def lid(l):
        if l not in line_idx:
            line_idx[l] = len(lines)
            lines.append(l)
        return line_idx[l]

    now = time.time()
    start_date = datetime.now(timezone.utc) - timedelta(hours=2)
    horizon_end = start_date + timedelta(days=TRAIN_HORIZON_DAYS)
    stations = {}
    for uic in uics:
        lat, lon = station_meta.get(uic, (0, 0))
        stations[uic] = {"label": station_labels[uic], "lat": lat, "lon": lon, "dep": [], "arr": []}

    for t, meta in trip_meta.items():
        service_id, route_id, headsign = meta
        dates = svc_dates.get(service_id)
        if not dates:
            continue
        line = routes.get(route_id, "?")
        li = lid(line)
        num = ""
        m = re.match(r"OCESN(\d+)[FR]", t)
        if m:
            num = m.group(1)
        head = nid(shorten(stop_names.get(last_stop[t], "")))
        orig = nid(shorten(stop_names.get(first_stop[t], "")))
        num = (headsign or num).strip()
        for (uic, seq, arr_t, dep_t) in at_station[t]:
            for d in dates:
                if not (start_date.strftime("%Y%m%d") <= d <= horizon_end.strftime("%Y%m%d")):
                    continue
                base = date_to_epoch(d)
                stations[uic]["dep"].append([base + dep_t, li, num, head, orig, t])
                stations[uic]["arr"].append([base + arr_t, li, num, head, orig, t])

    for uic in uics:
        stations[uic]["dep"].sort(key=lambda e: e[0])
        stations[uic]["arr"].sort(key=lambda e: e[0])

    out = {
        "generated": int(now),
        "horizon_days": TRAIN_HORIZON_DAYS,
        "lines": lines,
        "names": names,
        "stations": stations,
    }
    write_json("trains.json", out)
    counts = {u: (len(stations[u]["dep"]), len(stations[u]["arr"])) for u in uics}
    print("trains.json ok", counts)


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

    trips = defaultdict(dict)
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
            if not uic:
                continue
            entry = {}
            if arr:
                entry["a"] = arr
            if dep:
                entry["d"] = dep
            if skip:
                entry["skip"] = True
            if entry:
                trips[tid][uic] = entry

    out = {"updated": int(time.time()), "trips": dict(trips)}
    write_json("trains_rt.json", out)
    print("trains_rt.json ok", len(trips), "trip updates")


# ---------------------------------------------------------------------------
# Bus (Cars Region 74) - stops in Sallanches (INSEE 74256)
# ---------------------------------------------------------------------------

def build_bus():
    zpath = cached_download(CARS74_GTFS_URL, "cars74_gtfs.zip")

    stops = {}
    for r in gtfs_rows(zpath, "stops.txt"):
        if f"FR:{SALLANCES_INSEE}:" in r["stop_id"] and r.get("location_type", "0") in ("", "0"):
            stops[r["stop_id"]] = r
    assert stops, "no Sallanches bus stops found"

    grouped = defaultdict(list)
    for s in stops.values():
        grouped[s["stop_name"]].append(s)

    stop_ids = set(stops)
    trips_needed = set()
    stop_events = defaultdict(list)
    for r in gtfs_rows(zpath, "stop_times.txt"):
        if r["stop_id"] in stop_ids:
            stop_events[r["stop_id"]].append(r)
            trips_needed.add(r["trip_id"])

    trip_meta = {}
    for r in gtfs_rows(zpath, "trips.txt"):
        if r["trip_id"] in trips_needed:
            trip_meta[r["trip_id"]] = (r["service_id"], r["route_id"], r["trip_headsign"])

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

    names = []
    name_idx = {}
    def nid(n):
        if n not in name_idx:
            name_idx[n] = len(names)
            names.append(n)
        return name_idx[n]

    lines = []
    line_idx = {}
    def lid(l):
        if l not in line_idx:
            line_idx[l] = len(lines)
            lines.append(l)
        return line_idx[l]

    start_date = datetime.now(timezone.utc) - timedelta(hours=2)
    horizon_end = start_date + timedelta(days=BUS_HORIZON_DAYS)

    out_stops = []
    for name, group in sorted(grouped.items()):
        ev = []
        lat = lon = 0.0
        for s in group:
            lat, lon = float(s["stop_lat"]), float(s["stop_lon"])
            for r in stop_events.get(s["stop_id"], []):
                meta = trip_meta.get(r["trip_id"])
                if not meta:
                    continue
                service_id, route_id, headsign = meta
                dates = active.get(service_id)
                if not dates:
                    continue
                line = routes.get(route_id, "?")
                li = lid(line)
                hd = nid(shorten(headsign or name))
                t = parse_gtfs_time(r["departure_time"])
                for d in dates:
                    if not (start_date.strftime("%Y%m%d") <= d <= horizon_end.strftime("%Y%m%d")):
                        continue
                    ev.append([date_to_epoch(d) + t, li, hd])
        ev.sort(key=lambda e: e[0])
        out_stops.append({"id": group[0]["stop_id"], "name": name, "lat": lat, "lon": lon, "dep": ev})

    out = {
        "generated": int(time.time()),
        "horizon_days": BUS_HORIZON_DAYS,
        "lines": lines,
        "names": names,
        "stops": out_stops,
    }
    write_json("bus.json", out)
    print("bus.json ok", len(out_stops), "stops", sum(len(s["dep"]) for s in out_stops), "events")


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
    data = {"updated": int(time.time()), "ttl": info.get("ttl", 60), "stations": out}
    write_json("bikes.json", data)
    print("bikes.json ok", len(out), "stations")


def write_json(fname, obj):
    os.makedirs(OUT, exist_ok=True)
    tmp = os.path.join(OUT, fname + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, os.path.join(OUT, fname))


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
        build_trains()
        build_bus()
        build_trains_rt(uics)
        build_bikes()


if __name__ == "__main__":
    main()
