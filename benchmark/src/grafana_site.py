#!/usr/bin/env python3

from __future__ import annotations

import base64
import html
import json
import os
import sys
import urllib.request
from datetime import UTC, datetime

from paths import RESULTS_DIR

BASE_URL = os.environ.get("GRAFANA_URL", "http://127.0.0.1:3001")
DASHBOARD = os.environ.get("GRAFANA_DASHBOARD", "bench/sce-benchmark")
OUT_DIR = RESULTS_DIR / "site"
OUT_FILE = OUT_DIR / "index.html"
HTTP_OK = 200

GRID_COLS = 24
COL_PX = 80
ROW_PX = 36
SCALE = 2
TABLE_HEIGHT_PX = 1100

STYLE = """
:root { color-scheme: dark; --bg:#111217; --panel:#181b1f; --border:#2c3235;
  --text:#ccccdc; --muted:#8e8e9e;
}
* { box-sizing: border-box; }
body {
  margin:0; background:var(--bg); color:var(--text);
  font:14px/1.5 Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
}
header {
  padding:16px 24px; border-bottom:1px solid var(--border);
  display:flex; flex-wrap:wrap; gap:8px 16px; align-items:baseline;
}
h1 { margin:0; font-size:18px; font-weight:500; }
.meta { color:var(--muted); font-size:12px; }
.grid {
  display:grid; grid-template-columns:repeat(24, 1fr); gap:8px;
  padding:16px 24px; max-width:1960px; margin:0 auto;
}
.panel { background:var(--panel); border:1px solid var(--border); border-radius:2px; overflow:hidden; }
.panel img { width:100%; height:auto; display:block; }
@media (max-width: 900px) {
  .grid { grid-template-columns:1fr; padding:16px; }
  .panel { grid-column:1 / -1 !important; grid-row:auto !important; }
}
"""


def get(path: str) -> bytes:
    with urllib.request.urlopen(f"{BASE_URL}{path}", timeout=120) as response:
        if response.status != HTTP_OK:
            msg = f"GET {path}: HTTP {response.status}"
            raise RuntimeError(msg)
        return response.read()


def panels() -> list[dict]:
    uid = DASHBOARD.split("/")[0]
    dashboard = json.loads(get(f"/api/dashboards/uid/{uid}"))["dashboard"]
    found = [p for p in dashboard["panels"] if p.get("type") != "row"]
    return sorted(found, key=lambda p: (p["gridPos"]["y"], p["gridPos"]["x"]))


def panel_html(panel: dict) -> str:
    pos = panel["gridPos"]
    width, height = pos["w"] * COL_PX, pos["h"] * ROW_PX
    if panel.get("type") == "table":
        height = max(height, TABLE_HEIGHT_PX)
    query = (
        f"orgId=1&panelId={panel['id']}&width={width}&height={height}&scale={SCALE}"
        "&from=now-24h&to=now&theme=dark&tz=UTC"
    )
    encoded = base64.b64encode(get(f"/render/d-solo/{DASHBOARD}?{query}")).decode()
    title = html.escape(panel.get("title", ""))
    placement = f"grid-column:{pos['x'] + 1} / span {pos['w']}"
    return (
        f'<section class="panel" style="{placement}">'
        f'<img alt="{title}" width="{width}" height="{height}" src="data:image/png;base64,{encoded}">'
        "</section>"
    )


def build() -> str:
    body = "".join(panel_html(p) for p in panels())
    generated = datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC")
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SCE Benchmark</title>
<style>{STYLE}</style>
</head>
<body>
<header>
<h1>SCE Benchmark</h1>
<span class="meta">rads vs secure-rads, rendered from Grafana, generated {generated}</span>
</header>
<div class="grid">{body}</div>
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
