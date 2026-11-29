#!/usr/bin/env python3

from __future__ import annotations

import base64
import csv
import html
import sys
from datetime import UTC, datetime

from paths import FIG_DIR, PHASE_TIMINGS_CSV, RESULTS_DIR

OUT_DIR = RESULTS_DIR / "site"
OUT_FILE = OUT_DIR / "index.html"

FIGURES = [
    ("sweep-scaling.png", "Scaling: total execution time by dataset size", False),
    ("sweep-phases.png", "Phase breakdown per size and tree", True),
    ("sweep-selected-phases.png", "Phase breakdown at 10K / 80K / 150K", False),
    ("sweep-cost.png", "Execution cost by dataset size", False),
    ("sweep-cost-services.png", "Mean cost by AWS service", False),
]

TABLE_COLUMNS = [
    ("dataset_size", "size", "{}"),
    ("tree", "tree", "{}"),
    ("run", "run", "{}"),
    ("total_s", "total_s", "{:.2f}"),
    ("host_provisioning_s", "host_s", "{:.2f}"),
    ("data_retrieval_s", "data_s", "{:.2f}"),
    ("algorithm_processing_s", "compute_s", "{:.2f}"),
    ("result_delivery_s", "delivery_s", "{:.2f}"),
    ("total_cost_usd", "cost_usd", "{:.6f}"),
    ("status", "status", "{}"),
]

STYLE = """
:root {
  color-scheme: dark;
  --bg:#0e1013; --panel:#181b1f; --border:#2a2f36;
  --text:#e6e6e6; --muted:#9aa4ad; --accent:#3ea6ff;
}
* { box-sizing: border-box; }
body {
  margin:0; background:var(--bg); color:var(--text);
  font:14px/1.5 system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
}
header { padding:24px 32px; border-bottom:1px solid var(--border); }
h1 { margin:0 0 4px; font-size:22px; font-weight:600; }
.meta { color:var(--muted); font-size:13px; }
.grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(520px, 1fr)); gap:16px; padding:24px 32px; }
.card { background:var(--panel); border:1px solid var(--border); border-radius:8px; padding:14px; }
.wide { grid-column:1 / -1; }
figure { margin:0; }
figcaption { color:var(--muted); font-size:13px; margin-bottom:10px; }
img { width:100%; height:auto; display:block; background:#fff; border-radius:4px; }
.section { padding:0 32px 32px; }
h2 { font-size:16px; font-weight:600; margin:8px 0 12px; }
.table-wrap { overflow:auto; border:1px solid var(--border); border-radius:8px; }
table { border-collapse:collapse; width:100%; font-size:13px; }
th, td { padding:8px 12px; text-align:right; border-bottom:1px solid var(--border); white-space:nowrap; }
th { position:sticky; top:0; background:#20242a; color:var(--muted); font-weight:600; }
th:first-child, td:first-child, th:nth-child(2), td:nth-child(2), td:last-child { text-align:left; }
tbody tr:hover { background:#1f242b; }
td.num { font-variant-numeric:tabular-nums; }
a { color:var(--accent); }
"""


def figure_card(name: str, caption: str, *, wide: bool) -> str | None:
    path = FIG_DIR / name
    if not path.is_file():
        print(f"skipping missing figure {path}", file=sys.stderr)
        return None
    encoded = base64.b64encode(path.read_bytes()).decode()
    css = "card wide" if wide else "card"
    return (
        f'<section class="{css}"><figure>'
        f"<figcaption>{html.escape(caption)}</figcaption>"
        f'<img alt="{html.escape(caption)}" src="data:image/png;base64,{encoded}">'
        f"</figure></section>"
    )


def cell(value: str, fmt: str) -> str:
    if not value:
        return "<td></td>"
    try:
        text = fmt.format(float(value)) if "{" in fmt and ":" in fmt else fmt.format(value)
    except ValueError:
        text = value
    css = ' class="num"' if text != value or fmt != "{}" else ""
    return f"<td{css}>{html.escape(text)}</td>"


def table_section() -> str:
    with PHASE_TIMINGS_CSV.open(newline="") as handle:
        reader = csv.DictReader(handle)
        rows = list(reader)
    if not rows:
        return '<section class="section"><p class="meta">No runs in phase-timings.csv.</p></section>'

    head = "".join(f"<th>{html.escape(label)}</th>" for _, label, _ in TABLE_COLUMNS)
    body = "".join(
        "<tr>" + "".join(cell(row.get(name, ""), fmt) for name, _, fmt in TABLE_COLUMNS) + "</tr>" for row in rows
    )
    return (
        '<section class="section"><h2>Runs</h2>'
        f'<div class="table-wrap"><table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table></div></section>'
    )


def build() -> str:
    if not PHASE_TIMINGS_CSV.is_file():
        msg = f"missing {PHASE_TIMINGS_CSV}; run `make report` first"
        raise FileNotFoundError(msg)

    cards = [card for name, caption, wide in FIGURES if (card := figure_card(name, caption, wide=wide))]
    generated = datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC")
    with PHASE_TIMINGS_CSV.open(newline="") as handle:
        count = sum(1 for _ in handle) - 1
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
<div class="meta">{count} runs, rads vs secure-rads, generated {generated}</div>
</header>
<div class="grid">{"".join(cards)}</div>
{table_section()}
</body>
</html>
"""


def main() -> int:
    try:
        document = build()
    except FileNotFoundError as err:
        print(err, file=sys.stderr)
        return 1
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    OUT_FILE.write_text(document)
    print(f"wrote {OUT_FILE}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
