include ../mk/env.mk

REGION := $(AWS_REGION)
$(call env_require,AWS_REGION)
export AWS_DEFAULT_REGION ?= $(REGION)
export PYTHONPATH := src

REPS ?= 10
TREES ?= rads secure-rads

TREE_FLAGS := --trees $(TREES)
RUN_FLAGS := --reps $(REPS) $(TREE_FLAGS) --skip-generate --skip-seed
SEED_FLAGS := $(TREE_FLAGS) --setup-only

.PHONY: help seed run export plots report all

help:
	@echo "benchmark targets:"
	@echo "  make seed      # generate dataset, upload algorithms, BatchWrite PDM"
	@echo "  make run       # rebuild + register the algorithm, then size sweep (override REPS= TREES=)"
	@echo "  make export    # results/raw/ -> phase-timings.csv + telemetry-events.csv"
	@echo "  make plots     # phase-timings.csv -> results/figures/*.png"
	@echo "  make report    # export + plots"
	@echo "  make all       # seed + run + report"
	@echo ""
	@echo "examples:"
	@echo "  make seed"
	@echo "  make run REPS=1"
	@echo "  make run TREES=rads REPS=2"
	@echo "  make export && make plots"
	@echo "  make all REPS=3"

include ../mk/preflight.mk

seed: require-docker-arm64
	uv run python -m execute $(SEED_FLAGS)

run: require-docker-arm64
	uv run python -m execute $(RUN_FLAGS)

export:
	uv run python -m export

plots:
	uv run python -m plot

report: export plots

all: require-docker-arm64
	uv run python -m execute --reps $(REPS) $(TREE_FLAGS)
	$(MAKE) report
