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

WRANGLER ?= npx --yes wrangler@4

.PHONY: help seed run export plots report site site-deploy dashboard-up dashboard-load dashboard-down all

help:
	@echo "benchmark targets:"
	@echo "  make seed      # generate dataset, upload algorithms, BatchWrite PDM"
	@echo "  make run       # rebuild + register the algorithm, then size sweep (override REPS= TREES=)"
	@echo "  make export    # results/raw/ -> phase-timings.csv"
	@echo "  make plots     # phase-timings.csv -> results/figures/*.png"
	@echo "  make report    # export + render + deploy the dashboard site"
	@echo "  make site      # render the Grafana dashboard -> results/site/index.html"
	@echo "  make site-deploy # publish results/site to Cloudflare Workers"
	@echo "  make dashboard-up   # start Grafana + Postgres and load phase-timings.csv"
	@echo "  make dashboard-load # reload phase-timings.csv into the running stack"
	@echo "  make dashboard-down # stop and remove the dashboard containers"
	@echo "  make all       # seed + run + report"
	@echo ""
	@echo "examples:"
	@echo "  make seed"
	@echo "  make run REPS=1"
	@echo "  make run TREES=rads REPS=2"
	@echo "  make export && make plots"
	@echo "  make export && make site"
	@echo "  make all REPS=3"

seed:
	uv run python -m execute $(SEED_FLAGS)

run:
	uv run python -m execute $(RUN_FLAGS)

export:
	uv run python -m export

plots:
	uv run python -m plot $(PLOT_FLAGS)

report: export site-deploy

site: dashboard-up
	uv run python -m grafana_site
	@echo "site: results/site/index.html"

site-deploy: site
	$(call env_require,CLOUDFLARE_ACCOUNT_ID)
	@if [ -n "$(CLOUDFLARE_API_KEY)" ]; then \
		env -u CLOUDFLARE_API_TOKEN CLOUDFLARE_EMAIL="$(CLOUDFLARE_EMAIL)" CLOUDFLARE_API_KEY="$(CLOUDFLARE_API_KEY)" \
			CLOUDFLARE_ACCOUNT_ID="$(CLOUDFLARE_ACCOUNT_ID)" $(WRANGLER) deploy --config wrangler.jsonc; \
	else \
		env -u CLOUDFLARE_API_TOKEN CLOUDFLARE_EMAIL="$(CLOUDFLARE_EMAIL)" CLOUDFLARE_API_KEY="$(CLOUDFLARE_API_TOKEN)" \
			CLOUDFLARE_ACCOUNT_ID="$(CLOUDFLARE_ACCOUNT_ID)" $(WRANGLER) deploy --config wrangler.jsonc; \
	fi

dashboard-up:
	docker compose -f $(GRAFANA_COMPOSE) up -d --wait
	$(MAKE) dashboard-load

dashboard-load:
	uv run python -m grafana_load
	@echo "Grafana: http://127.0.0.1:3001/d/bench/sce-benchmark"

dashboard-down:
	docker compose -f $(GRAFANA_COMPOSE) down

# One process for seed and sweep, so both use the same algorithm build.
all:
	uv run python -m execute --reps $(REPS) $(TREE_FLAGS)
	$(MAKE) report
