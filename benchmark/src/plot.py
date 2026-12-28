#!/usr/bin/env python3

from __future__ import annotations

from typing import TYPE_CHECKING, NamedTuple

import matplotlib as mpl

mpl.use("Agg")

import matplotlib.pyplot as plt
import pandas as pd
import seaborn as sns
from matplotlib.patches import Patch
from matplotlib.ticker import FuncFormatter

from lib.log import logger
from lib.tree import Tree
from paths import FIG_DIR, PHASE_TIMINGS_CSV, ROOT

if TYPE_CHECKING:
    from matplotlib.axes import Axes
    from matplotlib.figure import Figure

PALETTE: dict[Tree, str] = {Tree.RADS: "#2E6F95", Tree.SECURE_RADS: "#C8542A"}
LABELS: dict[Tree, str] = {Tree.RADS: "CE (baseline)", Tree.SECURE_RADS: "SCE (enclave)"}
SHORT_LABELS: dict[Tree, str] = {Tree.RADS: "CE", Tree.SECURE_RADS: "SCE"}
PHASES: dict[str, str] = {
    "host_provisioning_s": "Host provisioning",
    "algorithm_retrieval_s": "Algorithm retrieval",
    "enclave_boot_s": "Enclave boot",
    "sce_unit_s": "SCE unit",
    "attestation_s": "Attestation",
    "data_retrieval_s": "Data retrieval",
    "algorithm_processing_s": "Algorithm processing",
    "result_delivery_s": "Result delivery",
}
PHASE_COLORS: list[str] = ["#1F4E79", "#4C9BE8", "#C0392B", "#6FBF73", "#F2C14E", "#E8873C", "#8E44AD", "#7F8C8D"]
COST_SERVICES: dict[str, str] = {
    "ec2_cost_usd": "EC2",
    "dynamodb_cost_usd": "DynamoDB",
    "s3_cost_usd": "S3",
    "sqs_cost_usd": "SQS",
    "lambda_cost_usd": "Lambda",
    "apigateway_cost_usd": "API Gateway",
}
COST_COLORS: list[str] = ["#1F4E79", "#4C9BE8", "#C0392B", "#6FBF73", "#F2C14E", "#8E44AD"]
SELECTED_SIZES: tuple[int, ...] = (10_000, 80_000, 150_000)
SIZE_TICKS: tuple[int, ...] = (10_000, 30_000, 50_000, 70_000, 90_000, 110_000, 130_000, 150_000)
DPI = 600
PAD_INCHES = 0.04
BAR_EDGE_WIDTH = 0.5
BAR_LABEL_OFFSET_RATIO = 0.015
SELECTED_YLIM_HEADROOM = 1.09
PHASES_FIG_WIDTH = 7.4
PHASES_ROW_HEIGHT = 0.25
PHASES_BASE_HEIGHT = 0.9
PHASES_MIN_HEIGHT = 4.0
SELECTED_FIG_SIZE = (6.6, 3.5)
LINE_FIG_SIZE = (6.4, 3.5)
COST_SERVICES_FIG_SIZE = (6.4, 2.2)
BAR_WIDTH = 0.78
COST_BAR_WIDTH = 0.56
OVERHEAD_FIG_SIZE = (7.2, 4.3)
OVERHEAD_BAR_WIDTH = 0.68
OVERHEAD_LABEL_GAP_PCT = 1.6
OVERHEAD_LEFT_PAD_PCT = 30.0
OVERHEAD_RIGHT_PAD_PCT = 28.0
OVERHEAD_PCT_ZERO_EPS = 0.05
OVERHEAD_SEC_ZERO_EPS = 0.005
OVERHEAD_SCE_ONLY_COLOR = "#C8542A"
OVERHEAD_SHARED_ADD_COLOR = "#E8873C"
OVERHEAD_SHARED_SAVE_COLOR = "#2E6F95"
OVERHEAD_LEGEND_LABELS: tuple[tuple[str, str], ...] = (
    ("SCE-only overhead", OVERHEAD_SCE_ONLY_COLOR),
    ("Shared overhead (SCE > CE)", OVERHEAD_SHARED_ADD_COLOR),
    ("Shared savings (SCE < CE)", OVERHEAD_SHARED_SAVE_COLOR),
)
OVERHEAD_NOTE_X = 0.44
MINUS_SIGN = "\u2212"

Window = tuple[str, str]


class OverheadComponent(NamedTuple):
    label: str
    rads_window: Window | None
    sce_window: Window
    sce_only: bool = False


OVERHEAD_COMPONENTS: tuple[OverheadComponent, ...] = (
    OverheadComponent(
        "Run launch", ("run-requested_ts", "executor-launched_ts"), ("run-requested_ts", "executor-launched_ts")
    ),
    OverheadComponent(
        "Host provisioning",
        ("executor-launched_ts", "executor-ready_ts"),
        ("executor-launched_ts", "executor-ready_ts"),
    ),
    OverheadComponent(
        "Algorithm retrieval",
        ("executor-ready_ts", "artifact-retrieved_ts"),
        ("executor-ready_ts", "artifact-retrieved_ts"),
    ),
    OverheadComponent("Enclave boot", None, ("artifact-retrieved_ts", "enclave-started_ts"), sce_only=True),
    OverheadComponent("SCE unit", None, ("enclave-started_ts", "unit-ready_ts"), sce_only=True),
    OverheadComponent("Attestation", None, ("unit-ready_ts", "attested_ts"), sce_only=True),
    OverheadComponent(
        "Data fetch", ("artifact-retrieved_ts", "records-fetched_ts"), ("attested_ts", "records-fetched_ts")
    ),
    OverheadComponent("Data decryption", None, ("records-fetched_ts", "records-decrypted_ts"), sce_only=True),
    OverheadComponent(
        "Local write",
        ("records-fetched_ts", "records-stored-locally_ts"),
        ("records-decrypted_ts", "records-stored-locally_ts"),
    ),
    OverheadComponent(
        "Algorithm processing",
        ("records-stored-locally_ts", "compute-completed_ts"),
        ("records-stored-locally_ts", "dc-app-completed_ts"),
    ),
    OverheadComponent(
        "Result delivery",
        ("compute-completed_ts", "result-persisted_ts"),
        ("dc-app-completed_ts", "result-persisted_ts"),
    ),
)
TOTAL_WINDOW: Window = ("run-requested_ts", "result-persisted_ts")


class OverheadSummary(NamedTuple):
    rows: pd.DataFrame
    net_diff_s: float
    added_s: float
    saved_s: float
    mean_overhead_pct: float
    min_overhead_pct: float
    max_overhead_pct: float
    min_size_k: int
    max_size_k: int


NOTE = (
    "Host provisioning = per-run instance boot + tooling install (size-independent).\n"
    "Data retrieval = fetch through records.json write (SCE includes decrypt); CE has no enclave."
)
SERIF_STACK: list[str] = ["Times New Roman", "Liberation Serif", "Nimbus Roman", "STIXGeneral", "DejaVu Serif"]
PAPER_RC: dict[str, object] = {
    "font.family": "serif",
    "font.serif": SERIF_STACK,
    "mathtext.fontset": "stix",
    "font.size": 10.0,
    "axes.labelsize": 10.5,
    "axes.titlesize": 11.0,
    "xtick.labelsize": 9.5,
    "ytick.labelsize": 9.5,
    "legend.fontsize": 9.0,
    "axes.edgecolor": "#444444",
    "axes.linewidth": 0.8,
    "axes.spines.top": False,
    "axes.spines.right": False,
    "axes.axisbelow": True,
    "axes.grid": True,
    "grid.color": "#D9DDE3",
    "grid.linewidth": 0.6,
    "grid.alpha": 0.85,
    "text.color": "#111111",
    "axes.labelcolor": "#111111",
    "xtick.color": "#222222",
    "ytick.color": "#222222",
    "figure.facecolor": "none",
    "axes.facecolor": "none",
}


def configure_style() -> None:
    plt.rcParams.update(PAPER_RC)


def load() -> pd.DataFrame:
    if not PHASE_TIMINGS_CSV.exists():
        logger.error("no phase timings CSV at {}; run `make export` first", PHASE_TIMINGS_CSV)
        raise SystemExit(1)
    df = pd.read_csv(PHASE_TIMINGS_CSV)
    timing_cols = [*PHASES, "total_s"]
    df[timing_cols] = df[timing_cols].apply(pd.to_numeric, errors="coerce")
    cost_cols = [c for c in [*COST_SERVICES, "total_cost_usd"] if c in df.columns]
    if cost_cols:
        df[cost_cols] = df[cost_cols].apply(pd.to_numeric, errors="coerce")
    df["dataset_size"] = df["dataset_size"].astype(int)
    df["label"] = df["tree"].map(LABELS)
    return df


def _save(fig: Figure, name: str) -> None:
    out = FIG_DIR / name
    fig.savefig(out, bbox_inches="tight", pad_inches=PAD_INCHES, dpi=DPI, transparent=True)
    plt.close(fig)
    logger.info("wrote {}", out.relative_to(ROOT))


def _format_size_axis(ax: Axes) -> None:
    ax.set_xticks(list(SIZE_TICKS))
    ax.set_xticklabels([f"{size // 1000}K" for size in SIZE_TICKS])


def _format_usd(value: float, _pos: float) -> str:
    return f"${value:.3f}"


def _format_pct_tick(value: float, _pos: float) -> str:
    if value == 0:
        return "0%"
    sign = MINUS_SIGN if value < 0 else ""
    return f"{sign}{abs(value):.0f}%"


def _format_signed_pct(value: float) -> str:
    if abs(value) < OVERHEAD_PCT_ZERO_EPS:
        return "0.0%"
    sign = "+" if value > 0 else MINUS_SIGN
    return f"{sign}{abs(value):.1f}%"


def _format_signed_seconds(value: float) -> str:
    if abs(value) < OVERHEAD_SEC_ZERO_EPS:
        return "0.00s"
    sign = "+" if value > 0 else MINUS_SIGN
    return f"{sign}{abs(value):.2f}s"


def _required_overhead_columns() -> set[str]:
    cols: set[str] = set(TOTAL_WINDOW)
    for comp in OVERHEAD_COMPONENTS:
        cols.update(comp.sce_window)
        if comp.rads_window is not None:
            cols.update(comp.rads_window)
    return cols


def _window_seconds(timestamps: dict[str, pd.Series], window: Window | None, index: pd.Index) -> pd.Series:
    if window is None:
        return pd.Series(0.0, index=index)
    start_col, end_col = window
    return (timestamps[end_col] - timestamps[start_col]).dt.total_seconds()


def _overhead_breakdown_summary(df: pd.DataFrame) -> OverheadSummary | None:
    missing = sorted(_required_overhead_columns() - set(df.columns))
    if missing:
        logger.warning("missing timestamp columns {} in {}; skipping overhead breakdown", missing, PHASE_TIMINGS_CSV)
        return None
    trees = set(df["tree"].unique())
    if {Tree.RADS.value, Tree.SECURE_RADS.value} - trees:
        logger.warning("overhead breakdown requires both rads and secure-rads runs; skipping")
        return None

    timestamps = {
        col: pd.to_datetime(df[col], format="ISO8601", errors="coerce") for col in _required_overhead_columns()
    }
    durations = pd.DataFrame({"dataset_size": df["dataset_size"], "tree": df["tree"]}, index=df.index)
    is_rads = df["tree"] == Tree.RADS.value

    for comp in OVERHEAD_COMPONENTS:
        rads_s = _window_seconds(timestamps, comp.rads_window, df.index)
        sce_s = _window_seconds(timestamps, comp.sce_window, df.index)
        durations[comp.label] = rads_s.where(is_rads, sce_s)
    durations["total"] = _window_seconds(timestamps, TOTAL_WINDOW, df.index)

    component_labels = [comp.label for comp in OVERHEAD_COMPONENTS]
    per_size = durations.pivot_table(
        index="dataset_size",
        columns="tree",
        values=[*component_labels, "total"],
        aggfunc="mean",
    )
    diffs = pd.DataFrame(
        {
            col: per_size[(col, Tree.SECURE_RADS.value)] - per_size[(col, Tree.RADS.value)]
            for col in [*component_labels, "total"]
        },
        index=per_size.index,
    )
    mean_diffs = diffs.mean()
    net_diff_s = float(mean_diffs["total"])
    if net_diff_s == 0.0:
        logger.warning("zero mean net diff between SCE and CE; skipping overhead breakdown")
        return None

    pct_overheads = diffs["total"] / per_size[("total", Tree.RADS.value)] * 100.0
    rows = pd.DataFrame(
        [
            {
                "label": comp.label,
                "diff_s": float(mean_diffs[comp.label]),
                "pct_of_net": float(mean_diffs[comp.label]) / net_diff_s * 100.0,
                "sce_only": comp.sce_only,
            }
            for comp in OVERHEAD_COMPONENTS
        ]
    ).sort_values("pct_of_net", ascending=False, ignore_index=True)

    return OverheadSummary(
        rows=rows,
        net_diff_s=net_diff_s,
        added_s=float(rows.loc[rows["diff_s"] > 0, "diff_s"].sum()),
        saved_s=float(-rows.loc[rows["diff_s"] < 0, "diff_s"].sum()),
        mean_overhead_pct=float(pct_overheads.mean()),
        min_overhead_pct=float(pct_overheads.min()),
        max_overhead_pct=float(pct_overheads.max()),
        min_size_k=int(per_size.index.min()) // 1000,
        max_size_k=int(per_size.index.max()) // 1000,
    )


def _overhead_bar_color(diff_s: float, *, sce_only: bool) -> str:
    if sce_only:
        return OVERHEAD_SCE_ONLY_COLOR
    if diff_s >= 0:
        return OVERHEAD_SHARED_ADD_COLOR
    return OVERHEAD_SHARED_SAVE_COLOR


def overhead_breakdown_figure(df: pd.DataFrame) -> None:
    summary = _overhead_breakdown_summary(df)
    if summary is None:
        return

    rows = summary.rows
    colors = [_overhead_bar_color(r.diff_s, sce_only=r.sce_only) for r in rows.itertuples(index=False)]

    fig, ax = plt.subplots(figsize=OVERHEAD_FIG_SIZE)
    y_positions = list(range(len(rows)))
    ax.barh(
        y_positions,
        rows["pct_of_net"],
        height=OVERHEAD_BAR_WIDTH,
        color=colors,
        edgecolor="none",
        zorder=2,
    )
    ax.axvline(0.0, color="#444444", linewidth=0.9, zorder=3)
    ax.invert_yaxis()
    ax.set_yticks(y_positions)
    ax.set_yticklabels(rows["label"])
    ax.tick_params(axis="y", length=0, pad=5)
    ax.grid(axis="y", visible=False)
    ax.xaxis.set_major_formatter(FuncFormatter(_format_pct_tick))
    ax.set_xlabel("Share of mean net SCE overhead (%)")

    min_pct = min(0.0, float(rows["pct_of_net"].min()))
    max_pct = max(0.0, float(rows["pct_of_net"].max()))
    ax.set_xlim(min_pct - OVERHEAD_LEFT_PAD_PCT, max_pct + OVERHEAD_RIGHT_PAD_PCT)

    for idx, row in enumerate(rows.itertuples(index=False)):
        text = f"{_format_signed_pct(row.pct_of_net)} ({_format_signed_seconds(row.diff_s)})"
        if row.pct_of_net > -OVERHEAD_PCT_ZERO_EPS:
            ax.text(max(0.0, row.pct_of_net) + OVERHEAD_LABEL_GAP_PCT, idx, text, ha="left", va="center", fontsize=8.5)
        else:
            ax.text(row.pct_of_net - OVERHEAD_LABEL_GAP_PCT, idx, text, ha="right", va="center", fontsize=8.5)

    handles = [Patch(facecolor=color, edgecolor="none", label=label) for label, color in OVERHEAD_LEGEND_LABELS]
    ax.legend(
        handles=handles,
        loc="lower center",
        bbox_to_anchor=(0.5, 1.02),
        ncol=len(OVERHEAD_LEGEND_LABELS),
        frameon=False,
        columnspacing=1.1,
        handlelength=1.2,
    )
    note = (
        f"Mean across {summary.min_size_k}K\u2013{summary.max_size_k}K records: "
        f"net +{summary.net_diff_s:.2f}s (+{summary.mean_overhead_pct:.1f}%, "
        f"range {summary.min_overhead_pct:.1f}%\u2013{summary.max_overhead_pct:.1f}%). "
        f"Bars sum to +100% (+{summary.added_s:.2f}s added, {MINUS_SIGN}{summary.saved_s:.2f}s saved)."
    )
    ax.annotate(
        note,
        xy=(OVERHEAD_NOTE_X, 0.0),
        xycoords="axes fraction",
        xytext=(0, -34),
        textcoords="offset points",
        ha="center",
        va="top",
        fontsize=8.0,
        color="#555555",
    )
    _save(fig, "sweep-overhead-breakdown.png")


def phases_figure(df: pd.DataFrame) -> None:
    means = (
        df.groupby(["dataset_size", "tree", "label"], as_index=False)[[*PHASES, "total_s"]]
        .mean()
        .sort_values(["dataset_size", "tree"])
    )
    means["row"] = means.apply(
        lambda r: f"{r.dataset_size // 1000}K  {r.label}  ({r.total_s:.0f}s)",
        axis=1,
    )
    plot_df = means.set_index("row")[list(PHASES)].rename(columns=PHASES)

    height = max(PHASES_MIN_HEIGHT, PHASES_ROW_HEIGHT * len(plot_df) + PHASES_BASE_HEIGHT)
    fig, ax = plt.subplots(figsize=(PHASES_FIG_WIDTH, height))
    plot_df.plot.barh(
        stacked=True,
        color=PHASE_COLORS,
        width=BAR_WIDTH,
        edgecolor="white",
        linewidth=BAR_EDGE_WIDTH,
        ax=ax,
        legend=False,
    )
    ax.invert_yaxis()
    ax.grid(axis="y", visible=False)
    ax.set_xlabel("Mean execution time (s)")
    ax.set_ylabel("")
    ax.tick_params(axis="y", length=0, pad=4)
    ax.legend(
        list(PHASES.values()),
        loc="lower center",
        bbox_to_anchor=(0.5, 1.01),
        ncol=4,
        frameon=False,
        columnspacing=1.2,
        handlelength=1.4,
    )
    ax.annotate(
        NOTE,
        xy=(0.44, 0.0),
        xycoords="axes fraction",
        xytext=(0, -34),
        textcoords="offset points",
        ha="center",
        va="top",
        fontsize=8.0,
        color="#555555",
    )
    _save(fig, "sweep-phases.png")


def phases_figure_selected(df: pd.DataFrame) -> None:
    means = (
        df[df["dataset_size"].isin(SELECTED_SIZES)]
        .groupby(["dataset_size", "tree"], as_index=False)[[*PHASES, "total_s"]]
        .mean()
        .sort_values(["dataset_size", "tree"])
    )
    means["col"] = means.apply(
        lambda r: f"{SHORT_LABELS[Tree(r.tree)]}\n{r.dataset_size // 1000}K",
        axis=1,
    )
    plot_df = means.set_index("col")[list(PHASES)].rename(columns=PHASES)
    bar_tops = plot_df.fillna(0.0).sum(axis=1)

    fig, ax = plt.subplots(figsize=SELECTED_FIG_SIZE)
    plot_df.plot.bar(
        stacked=True,
        color=PHASE_COLORS,
        width=BAR_WIDTH,
        edgecolor="white",
        linewidth=BAR_EDGE_WIDTH,
        ax=ax,
        legend=False,
        rot=0,
    )

    offset = float(bar_tops.max()) * BAR_LABEL_OFFSET_RATIO
    for idx, (top, total) in enumerate(zip(bar_tops, means["total_s"], strict=True)):
        ax.text(idx, top + offset, f"{total:.0f}s", ha="center", va="bottom", fontsize=9.0)

    ax.grid(axis="x", visible=False)
    ax.set_ylabel("Mean execution time (s)")
    ax.set_xlabel("")
    ax.set_ylim(0, float(bar_tops.max()) * SELECTED_YLIM_HEADROOM)
    ax.legend(
        list(PHASES.values()),
        loc="lower center",
        bbox_to_anchor=(0.5, 1.02),
        ncol=4,
        frameon=False,
        columnspacing=1.2,
        handlelength=1.4,
    )
    _save(fig, "sweep-selected-phases.png")


def scaling_figure(df: pd.DataFrame) -> None:
    fig, ax = plt.subplots(figsize=LINE_FIG_SIZE)
    sns.lineplot(
        data=df,
        x="dataset_size",
        y="total_s",
        hue="label",
        hue_order=[LABELS[t] for t in Tree],
        palette={LABELS[t]: c for t, c in PALETTE.items()},
        marker="o",
        markersize=4.5,
        linewidth=1.8,
        errorbar=("ci", 95),
        ax=ax,
    )
    ax.set_ylim(bottom=0)
    ax.legend(title=None, frameon=False, loc="upper left")
    ax.set_xlabel("Dataset size (records)")
    ax.set_ylabel("Total execution time (s)")
    _format_size_axis(ax)
    _save(fig, "sweep-scaling.png")


def cost_size_figure(df: pd.DataFrame) -> None:
    fig, ax = plt.subplots(figsize=LINE_FIG_SIZE)
    sns.lineplot(
        data=df,
        x="dataset_size",
        y="total_cost_usd",
        hue="label",
        hue_order=[LABELS[t] for t in Tree],
        palette={LABELS[t]: c for t, c in PALETTE.items()},
        marker="o",
        markersize=4.5,
        linewidth=1.8,
        errorbar=("ci", 95),
        ax=ax,
    )
    ax.set_xlabel("Dataset size (records)")
    ax.set_ylabel("Execution cost (USD)")
    ax.yaxis.set_major_formatter(FuncFormatter(_format_usd))
    ax.legend(title=None, frameon=False, loc="upper left")
    _format_size_axis(ax)
    _save(fig, "sweep-cost.png")


def cost_services_figure(df: pd.DataFrame) -> None:
    present_cols = [col for col in COST_SERVICES if col in df.columns]
    order = [LABELS[t] for t in Tree]
    by_service = (
        df.groupby("label", as_index=False)[present_cols]
        .mean()
        .set_index("label")
        .reindex(order)
        .rename(columns=COST_SERVICES)
    )
    fig, ax = plt.subplots(figsize=COST_SERVICES_FIG_SIZE)
    by_service.plot.barh(
        stacked=True,
        color=COST_COLORS[: len(present_cols)],
        width=COST_BAR_WIDTH,
        edgecolor="white",
        linewidth=BAR_EDGE_WIDTH,
        ax=ax,
        legend=False,
    )
    ax.invert_yaxis()
    ax.grid(axis="y", visible=False)
    ax.tick_params(axis="y", length=0, pad=4)
    ax.xaxis.set_major_formatter(FuncFormatter(_format_usd))
    ax.set_xlabel("Mean execution cost (USD)")
    ax.set_ylabel("")
    ax.legend(
        list(by_service.columns),
        loc="lower center",
        bbox_to_anchor=(0.5, 1.04),
        ncol=len(by_service.columns),
        frameon=False,
        columnspacing=1.0,
        handlelength=1.2,
    )
    _save(fig, "sweep-cost-services.png")


def main() -> int:
    configure_style()
    FIG_DIR.mkdir(parents=True, exist_ok=True)
    df = load()
    logger.info("loaded {} runs across {} sizes", len(df), df["dataset_size"].nunique())
    phases_figure(df)
    phases_figure_selected(df)
    overhead_breakdown_figure(df)
    scaling_figure(df)
    if "total_cost_usd" in df.columns:
        cost_size_figure(df)
        cost_services_figure(df)
    else:
        logger.warning("no cost columns in {}; skipping cost figures", PHASE_TIMINGS_CSV)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
