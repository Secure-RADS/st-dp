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

GRAFANA_COMPOSE := grafana/docker-compose.yml

.PHONY: help seed run export plot graph report dashboard-up dashboard-load dashboard-down all

help:
	@echo "benchmark targets:"
	@echo "  make seed      # generate dataset, upload algorithms, BatchWrite PDM"
	@echo "  make run       # size sweep only (override REPS= TREES=)"
	@echo "  make export    # results/raw/ -> phase-timings.csv"
	@echo "  make plot      # phase-timings.csv -> figures/ (alias: graph)"
	@echo "  make report    # export + plot"
	@echo "  make dashboard-up   # start Grafana + Postgres and load phase-timings.csv"
	@echo "  make dashboard-load # reload phase-timings.csv into the running stack"
	@echo "  make dashboard-down # stop and remove the dashboard containers"
	@echo "  make all       # seed + run + report"
	@echo ""
	@echo "examples:"
	@echo "  make seed"
	@echo "  make run REPS=1"
	@echo "  make run TREES=rads REPS=2"
	@echo "  make export && make plot"
	@echo "  make all REPS=3"

seed:
	uv run python -m execute $(SEED_FLAGS)

run:
	uv run python -m execute $(RUN_FLAGS)

export:
	uv run python -m export

plot:
	uv run python -m plot

graph: plot

report: export plot
	@echo "wrote results/phase-timings.csv and results/figures/"

dashboard-up:
	docker compose -f $(GRAFANA_COMPOSE) up -d --wait
	$(MAKE) dashboard-load

dashboard-load:
	bash -c 'set -o pipefail; uv run python -m grafana_load | docker compose -f $(GRAFANA_COMPOSE) exec -T db psql -U bench -d bench -v ON_ERROR_STOP=1 -q'
	@echo "Grafana: http://127.0.0.1:3001/d/bench/sce-benchmark"

dashboard-down:
	docker compose -f $(GRAFANA_COMPOSE) down

all: seed run report
