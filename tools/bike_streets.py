"""Download Chicago streets from OpenStreetMap and save a compact copy for docs/bike/.

Run by .github/workflows/bike-streets.yml. Map data (c) OpenStreetMap contributors, ODbL.
"""
import json
import pathlib
import re
import sys
import time
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "docs/bike/streets.json"
SERVERS = re.search(r"const SERVERS = \[(.*?)\]", (ROOT / "docs/bike/app.js").read_text(), re.S)[1]
SERVERS = re.findall(r"'([^']+)'", SERVERS)
QUERY = re.search(r"const ASK = '(.*?)';", (ROOT / "docs/bike/app.js").read_text())[1].replace("[out:xml]", "[out:json]")
# Only the tags engine.js reads.
KEEP = re.compile(r"^(highway|name|bicycle|access|oneway|oneway:bicycle|junction|motorroad|area|footway|service|is_sidepath|"
                  r"bicycle_road|cyclestreet|maxspeed|lanes|surface|bridge|layer|leisure|waterway|"
                  r"cycleway(:(left|right|both))?(:(buffer|separation|oneway))?)$")


def download():
    for attempt in range(9):
        url = SERVERS[attempt % len(SERVERS)]
        try:
            req = urllib.request.Request(url, urllib.parse.urlencode({"data": QUERY}).encode(),
                                         {"User-Agent": "bike-map monthly update (github.com/johnstocktonfan1678/bot)"})
            with urllib.request.urlopen(req, timeout=240) as r:
                data = json.load(r)
            if "remark" in data:
                raise ValueError(data["remark"])
            return data["elements"]
        except (OSError, ValueError, KeyError) as e:
            print(url, "failed:", e)
            time.sleep(20)
    sys.exit("Every map server failed. The app keeps its current streets.")


def compact(elements):
    where = {e["id"]: (e["lat"], e["lon"]) for e in elements if e["type"] == "node"}
    ways = sorted((e for e in elements if e["type"] == "way"), key=lambda e: e["id"])
    index, points, lines = {}, [], []
    for w in ways:
        refs = []
        for n in w["nodes"]:
            if n not in where:
                continue
            if n not in index:
                index[n] = len(index)
                points += [round(where[n][0] * 1e6), round(where[n][1] * 1e6)]
            refs.append(index[n])
        tags = {k: v for k, v in sorted(w.get("tags", {}).items()) if KEEP.match(k)}
        lines.append(json.dumps([w["id"], refs, tags], separators=(",", ":"), ensure_ascii=False))
    return '{"bikemap":1,"points":' + json.dumps(points, separators=(",", ":")) + ',\n"ways":[\n' + ",\n".join(lines) + "\n]}\n", ways


if __name__ == "__main__":
    text, ways = compact(download())
    streets = sum("highway" in w.get("tags", {}) for w in ways)
    if streets < 3000:
        sys.exit(f"Only {streets} streets came back, so something is off. Keeping the current file.")
    OUT.write_text(text, encoding="utf-8")
    print(streets, "streets saved,", len(text) // 1000, "KB")
