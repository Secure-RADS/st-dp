#!/usr/bin/env python3

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

import matplotlib as mpl

mpl.use("Agg")

import matplotlib.pyplot as plt
import pandas as pd
import seaborn as sns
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
FIG_FORMATS: tuple[str, ...] = ("png", "pdf", "svg")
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
    "pdf.fonttype": 42,
    "ps.fonttype": 42,
    "svg.hashsalt": "st-dp",
}


def configure_style() -> None:
    logging.getLogger("fontTools").setLevel(logging.WARNING)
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


def _save(fig: Figure, stem: str) -> None:
    for ext in FIG_FORMATS:
        out = FIG_DIR / f"{stem}.{ext}"
        kwargs: dict[str, object] = {"bbox_inches": "tight", "pad_inches": PAD_INCHES, "transparent": True}
        if ext == "png":
            kwargs["dpi"] = DPI
        elif ext == "pdf":
            kwargs["metadata"] = {"CreationDate": None}
        elif ext == "svg":
            kwargs["metadata"] = {"Date": None}
        fig.savefig(out, **kwargs)
        if ext == "svg":
            # Matplotlib emits trailing spaces on SVG path lines; strip them so pre-commit stays clean.
            out.write_text("\n".join(line.rstrip() for line in out.read_text().splitlines()) + "\n")
        logger.info("wrote {}", out.relative_to(ROOT))
    plt.close(fig)


def _format_size_axis(ax: Axes) -> None:
    ax.set_xticks(list(SIZE_TICKS))
    ax.set_xticklabels([f"{size // 1000}K" for size in SIZE_TICKS])


def _format_usd(value: float, _pos: float) -> str:
    return f"${value:.3f}"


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
    _save(fig, "sweep-phases")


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
    _save(fig, "sweep-selected-phases")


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
    ax.legend(title=None, frameon=False, loc="upper left")
    ax.set_xlabel("Dataset size (records)")
    ax.set_ylabel("Total execution time (s)")
    _format_size_axis(ax)
    _save(fig, "sweep-scaling")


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
    _save(fig, "sweep-cost")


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
    _save(fig, "sweep-cost-services")


def main() -> int:
    configure_style()
    FIG_DIR.mkdir(parents=True, exist_ok=True)
    df = load()
    logger.info("loaded {} runs across {} sizes", len(df), df["dataset_size"].nunique())
    phases_figure(df)
    phases_figure_selected(df)
    scaling_figure(df)
    if "total_cost_usd" in df.columns:
        cost_size_figure(df)
        cost_services_figure(df)
    else:
        logger.warning("no cost columns in {}; skipping cost figures", PHASE_TIMINGS_CSV)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
