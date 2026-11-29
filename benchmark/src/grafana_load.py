#!/usr/bin/env python3

from __future__ import annotations

import csv
import sys

from paths import PHASE_TIMINGS_CSV

INTEGER_COLUMNS = frozenset({"dataset_size", "run"})
TEXT_COLUMNS = frozenset({"tree", "status"})


def column_type(name: str) -> str:
    if name in INTEGER_COLUMNS:
        return "integer"
    if name in TEXT_COLUMNS or name.endswith("_ts"):
        return "text"
    return "double precision"


def literal(name: str, value: str) -> str:
    if not value:
        return "NULL"
    if name in INTEGER_COLUMNS:
        return str(int(float(value)))
    if name in TEXT_COLUMNS or name.endswith("_ts"):
        return "'" + value.replace("'", "''") + "'"
    return value


def main() -> int:
    if not PHASE_TIMINGS_CSV.is_file():
        print(f"missing {PHASE_TIMINGS_CSV}; run `make report` first", file=sys.stderr)
        return 1

    with PHASE_TIMINGS_CSV.open(newline="") as handle:
        reader = csv.DictReader(handle)
        fields = reader.fieldnames or []
        rows = list(reader)

    if not fields or not rows:
        print(f"{PHASE_TIMINGS_CSV} has no rows; run `make report` first", file=sys.stderr)
        return 1

    columns = ",\n  ".join(f'"{name}" {column_type(name)}' for name in fields)
    values = ",\n".join("(" + ", ".join(literal(name, row[name]) for name in fields) + ")" for row in rows)
    sql = f"DROP TABLE IF EXISTS runs;\nCREATE TABLE runs (\n  {columns}\n);\n\nINSERT INTO runs VALUES\n{values};\n"
    sys.stdout.write(sql)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
