#!/usr/bin/env python3

from __future__ import annotations

import base64
import json
import os
import sys
import urllib.request

from paths import RESULTS_DIR

BASE_URL = os.environ.get("GRAFANA_URL", "http://127.0.0.1:3001")
DASHBOARD = os.environ.get("GRAFANA_DASHBOARD", "bench/sce-benchmark")
OUT_DIR = RESULTS_DIR / "site"
OUT_FILE = OUT_DIR / "index.html"
HTTP_OK = 200
WIDTH_PX = 1600
ROW_PX = 38
SCALE = 2


def get(path: str) -> bytes:
    with urllib.request.urlopen(f"{BASE_URL}{path}", timeout=180) as response:
        if response.status != HTTP_OK:
            msg = f"GET {path}: HTTP {response.status}"
            raise RuntimeError(msg)
        return response.read()


def dashboard() -> dict:
    uid = DASHBOARD.split("/")[0]
    return json.loads(get(f"/api/dashboards/uid/{uid}"))["dashboard"]


def data_uri(path: str, mime: str) -> str:
    return f"data:{mime};base64,{base64.b64encode(get(path)).decode()}"


def build() -> str:
    board = dashboard()
    rows = max(p["gridPos"]["y"] + p["gridPos"]["h"] for p in board["panels"])
    height = rows * ROW_PX + 80
    query = f"orgId=1&width={WIDTH_PX}&height={height}&scale={SCALE}&from=now-24h&to=now&theme=dark&tz=UTC&kiosk"
    image = data_uri(f"/render/d/{DASHBOARD}?{query}", "image/png")
    icon = data_uri("/public/img/fav32.png", "image/png")
    title = f"{board['title']} - Grafana"
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<link rel="icon" type="image/png" href="{icon}">
</head>
<body style="margin:0;background:#111217">
<img alt="{title}" src="{image}" style="display:block;width:100%;max-width:{WIDTH_PX}px;margin:0 auto">
</body>
</html>
"""


def main() -> int:
    try:
        document = build()
    except Exception as err:  # noqa: BLE001 - surface render failures as a CLI error
        print(f"grafana render failed ({BASE_URL}): {err}; run `make dashboard-up` first", file=sys.stderr)
        return 1
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    OUT_FILE.write_text(document)
    print(f"wrote {OUT_FILE}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
