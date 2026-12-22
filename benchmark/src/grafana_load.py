#!/usr/bin/env python3

from __future__ import annotations

import csv
import os
import sys

import psycopg
from psycopg import sql

from paths import PHASE_TIMINGS_CSV

DB_PORT = os.environ.get("BENCH_DB_PORT", "5432")
DSN = os.environ.get("BENCH_DB_DSN", f"postgresql://bench:bench@127.0.0.1:{DB_PORT}/bench")
INTEGER_COLUMNS = frozenset({"dataset_size", "run", "subject_access_failed"})
TEXT_COLUMNS = frozenset({"tree", "status"})


def column_type(name: str) -> str:
    if name in INTEGER_COLUMNS:
        return "integer"
    if name in TEXT_COLUMNS or name.endswith("_ts"):
        return "text"
    return "double precision"


def value(name: str, raw: str) -> object:
    if not raw:
        return None
    if name in TEXT_COLUMNS or name.endswith("_ts"):
        return raw
    try:
        return int(float(raw)) if name in INTEGER_COLUMNS else float(raw)
    except ValueError as err:
        msg = f"{name}={raw!r} is not numeric"
        raise ValueError(msg) from err


def load_rows() -> tuple[list[str], list[list[object]]]:
    if not PHASE_TIMINGS_CSV.is_file():
        msg = f"missing {PHASE_TIMINGS_CSV}; run `make report` first"
        raise FileNotFoundError(msg)
    with PHASE_TIMINGS_CSV.open(newline="") as handle:
        reader = csv.DictReader(handle)
        fields = reader.fieldnames or []
        rows = [[value(name, row[name]) for name in fields] for row in reader]
    if not fields or not rows:
        msg = f"{PHASE_TIMINGS_CSV} has no rows; run `make report` first"
        raise ValueError(msg)
    return fields, rows


def write(fields: list[str], rows: list[list[object]]) -> None:
    columns = sql.SQL(", ").join(
        sql.SQL("{} {}").format(sql.Identifier(name), sql.SQL(column_type(name))) for name in fields
    )
    placeholders = sql.SQL(", ").join(sql.Placeholder() for _ in fields)
    with psycopg.connect(DSN) as conn, conn.cursor() as cur:
        cur.execute("DROP TABLE IF EXISTS runs")
        cur.execute(sql.SQL("CREATE TABLE runs ({})").format(columns))
        cur.executemany(sql.SQL("INSERT INTO runs VALUES ({})").format(placeholders), rows)


def main() -> int:
    try:
        fields, rows = load_rows()
        write(fields, rows)
    except (FileNotFoundError, ValueError) as err:
        print(err, file=sys.stderr)
        return 1
    except psycopg.Error as err:
        print(f"database load failed ({DSN}): {err}", file=sys.stderr)
        return 1
    print(f"loaded {len(rows)} rows into {DSN}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
