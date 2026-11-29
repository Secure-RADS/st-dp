#!/usr/bin/env python3

from __future__ import annotations

import base64
import html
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

PANELS = [
    (1, "Scaling: total execution time by dataset size", 1400, 700, False),
    (2, "Cost: total execution cost by dataset size", 1400, 700, False),
    (3, "CE (baseline) phase breakdown", 1600, 800, True),
    (4, "SCE (enclave) phase breakdown", 1600, 800, True),
    (5, "Selected sizes phase breakdown (10K/80K/150K)", 1400, 700, False),
    (6, "Cost by AWS service", 1400, 700, False),
    (7, "Runs", 1600, 2000, True),
]

STYLE = """
:root {
  color-scheme: dark;
  --bg:#0e1013; --panel:#181b1f; --border:#2a2f36;
  --text:#e6e6e6; --muted:#9aa4ad;
}
* { box-sizing: border-box; }
body {
  margin:0; background:var(--bg); color:var(--text);
  font:14px/1.5 system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
}
header { padding:24px 32px; border-bottom:1px solid var(--border); }
h1 { margin:0 0 4px; font-size:22px; font-weight:600; }
.meta { color:var(--muted); font-size:13px; }
.grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(560px, 1fr)); gap:16px; padding:24px 32px; }
.card { background:var(--panel); border:1px solid var(--border); border-radius:8px; padding:14px; }
.wide { grid-column:1 / -1; }
figure { margin:0; }
figcaption { color:var(--muted); font-size:13px; margin-bottom:10px; }
img { width:100%; height:auto; display:block; border-radius:4px; }
"""


def render_url(panel_id: int, width: int, height: int) -> str:
    query = f"orgId=1&panelId={panel_id}&width={width}&height={height}&from=now-24h&to=now&kiosk&theme=dark"
    return f"{BASE_URL}/render/d-solo/{DASHBOARD}?{query}"


def fetch_png(panel_id: int, width: int, height: int) -> bytes:
    url = render_url(panel_id, width, height)
    with urllib.request.urlopen(url, timeout=120) as response:
        if response.status != HTTP_OK:
            msg = f"render failed for panel {panel_id}: HTTP {response.status}"
            raise RuntimeError(msg)
        return response.read()


def card(panel_id: int, caption: str, width: int, height: int, *, wide: bool) -> str:
    encoded = base64.b64encode(fetch_png(panel_id, width, height)).decode()
    css = "card wide" if wide else "card"
    return (
        f'<section class="{css}"><figure>'
        f"<figcaption>{html.escape(caption)}</figcaption>"
        f'<img alt="{html.escape(caption)}" src="data:image/png;base64,{encoded}">'
        f"</figure></section>"
    )


def build() -> str:
    cards = [card(pid, caption, width, height, wide=wide) for pid, caption, width, height, wide in PANELS]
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
<div class="meta">rads vs secure-rads, rendered from Grafana, generated {generated}</div>
</header>
<div class="grid">{"".join(cards)}</div>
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
