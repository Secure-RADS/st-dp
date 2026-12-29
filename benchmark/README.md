# Benchmark harness

End-to-end Exp1/Exp2 size sweep: `rads` (baseline) vs `secure-rads` (Nitro enclave) on the trial-eligibility algorithm over a shared e-health dataset.

One algorithm id is reused across sizes. `make seed` generates the dataset, uploads both algorithm images, and BatchWrites the same JSON into both trees. `make run` rebuilds and re-registers both algorithm images, then executes each size with a fetch `size` limit. Sizes come from `TRIAL_SIZES` in `src/lib/config.py` (10k..150k step 10k; not a CLI override). Sizes run in ascending order; for each size both trees launch together, then the next size starts.

Use [Devbox](https://www.jetify.com/docs/devbox/) from the repo root so AWS hits the local `.aws/` credentials and `ap-southeast-2` (`devbox shell` / `devbox run …`).

## Commands

From `benchmark/`:

```sh
make seed      # generate + upload + BatchWrite PDM
make run       # rebuild + register the algorithm, then size sweep (needs a prior seed, or existing PDM rows)
make export    # results/raw/ -> phase-timings.csv + telemetry-events.csv
make plots     # phase-timings.csv -> results/figures/*.png
make report    # export + render + deploy the dashboard site
make all       # seed + run + report
```

From the repo root:

```sh
make benchmark           # make -C benchmark all
make benchmark-seed
make benchmark-run
make benchmark-plots
make benchmark-report
```

| Variable | Default | Applies to | Meaning |
| --- | --- | --- | --- |
| `REPS` | `10` | `run`, `all` | Repetitions per size × tree |
| `TREES` | `rads secure-rads` | `seed`, `run`, `all` | Which trees, run in order |

```sh
make seed
make run REPS=1
make all REPS=3
make run TREES=rads REPS=2
make run REPS=5
```

Typical iteration: `make seed` once, then `make run REPS=1` / `make report` while tuning. Full paper matrix: `make all REPS=10`.

## Prerequisites

- Devbox + repo `.aws/credentials` (not the global AWS root profile)
- Both trees deployed (registry, PDM, execution, log, cost, result-consumer; secure-rads also needs CSAV, verifier, and kms-service)
- CSAV host running (`make up` / `make secure-rads-ready` from the repo root)
- Docker (arm64) for the sample algorithm image, built before every `seed` and `run`
- `uv` (Python); `bun` for `../seeding` generate/seed

Executors run on `c6g.large` on both trees. Secure-rads allocates a 1 vCPU / 2048 MiB enclave, and rads runs its container with `--cpus 1 --memory 2048m` so both trees give the algorithm the same compute.

### Runtime cost

Each `(size, rep, tree)` launches a **fresh EC2 executor**, boots (~70–90s), runs, then terminates. Sizes run one after another with both trees in parallel per size, so wall clock is roughly one executor lifetime per size times reps:

`trees` instances at once (one per tree)

| Matrix | Instances at once | Rough wall clock |
| --- | --- | --- |
| 15 sizes, 2 trees, 1 rep | 2 | ~30–45 min |
| 15 sizes, 2 trees, 3 reps | 2 | ~1.5–2 h |
| 15 sizes, 2 trees, 5 reps | 2 | ~2.5–4 h |

Only one instance per tree runs at a time, so the vCPU quota is not the constraint. PDM reads still share one DynamoDB partition, and the PDM handler retries throttled pages with backoff.

## Shared seed data

`make seed` BatchWrites the same `ehealth.json` (150K records) into both trees (rads plaintext; secure-rads envelope-encrypted under a KMS-wrapped DEK). `make run` passes `size` so each executor reads only the first N rows.

Seed overwrites matching `(AlgorithmId, RecordId)` keys; it does not delete orphan rows from an older larger seed. Use BatchWrite via `seed-rads` / `seed-secure-rads` only — not DynamoDB ImportTable / S3 import.

The sample images are built and registered once per invocation and never reused by a later one. `make all` seeds and sweeps on the same build; `make seed` and `make run` each build their own. For secure-rads this also rebuilds the EIF with the SCE unit from the last deployed registry image; local SCE unit changes need a deploy first. Unchanged layers come from the Docker build cache. Tarballs are written to `benchmark/build/`.

## Run without Make

```sh
cd benchmark
export PYTHONPATH=src
uv run python -m execute --setup-only
uv run python -m execute --skip-generate --skip-seed --reps 1
uv run python -m export
uv run python -m plot
uv run python -m grafana_site
```

| Flag | Meaning |
| --- | --- |
| `--setup-only` | generate + upload + seed; no size sweep |
| `--reps N` | Repetitions per size × tree (default 10) |
| `--trees rads secure-rads` | Which trees, run in order |
| `--skip-generate` | Reuse `seeding/datasets/` |
| `--skip-seed` | Reuse PDM rows already BatchWritten |

Setup resolves the service catalog once (API Gateway URLs; CSAV registry via live EC2 public IP), then generate → parallel uploads → parallel seeds. `make run` walks sizes in order, running both trees together for each size, and rewrites the raw JSON after each completion. Logging is loguru via richuru; execute/export use tqdm.

Each sweep writes `results/raw/sweep-<unix>.json`. Stop with Ctrl-C and terminate leftover `*-execution-service-run` EC2 instances if needed.

## Export and report

```sh
make export    # every results/raw/sweep-*.json + telemetry-service + cost-service -> phase-timings.csv + telemetry-events.csv
make report    # export, then render and deploy the static dashboard site
```

`export` writes two CSVs: `results/phase-timings.csv` (one row per run with per-service and total cost estimates plus phase durations and key timestamps) and `results/telemetry-events.csv` (one row per raw `telemetry-service` event for every run: `dataset_size`, `tree`, `run`, `algorithm_id`, `run_id`, `event`, `timestamp`, `received_at`, `origin`, `detail`).

`export` also reads `GET /cost/{algorithmId}?runId=` and adds per-service (`ec2_cost_usd`, `dynamodb_cost_usd`, `s3_cost_usd`, `sqs_cost_usd`, `lambda_cost_usd`, `apigateway_cost_usd`) and `total_cost_usd` columns. These are list-price estimates, not the bill - see [`../docs/cost-service.md`](../docs/cost-service.md). Cost rows land asynchronously via SQS, so run `export` after the sweep has settled.

To export one sweep only, move other `results/raw/sweep-*.json` files aside first. Drop or re-run failed reps (`error` in raw JSON, or PDM 500s) before treating the CSV as final.

### Static paper figures (matplotlib)

`make plots` reads `results/phase-timings.csv` and writes transparent 600 DPI PNG figures to `results/figures/` without touching Grafana or the Cloudflare site:

- `sweep-phases.png`: stacked phase breakdown across all dataset sizes
- `sweep-selected-phases.png`: stacked phase comparison at 10K, 80K, and 150K records
- `sweep-overhead-breakdown.png`: diverging per-phase share of mean net SCE overhead across all dataset sizes (with Data retrieval split into fetch, decryption, and local write)
- `sweep-scaling.png`: total execution time vs dataset size
- `sweep-cost.png`: total estimated execution cost vs dataset size
- `sweep-cost-services.png`: mean execution cost broken down by AWS service

The root `README.md` uses white-background copies of `sweep-scaling.png` and `sweep-overhead-breakdown.png`, stored as `docs/images/benchmark-scaling.png` and `docs/images/benchmark-overhead-breakdown.png`. Refresh both copies and the numbers in its Results section after a new sweep.

```sh
make plots
```

### Dashboard (Grafana)

`make dashboard-up` starts a local Grafana + Postgres stack with Docker Compose, loads `results/phase-timings.csv`, and provisions the "SCE Benchmark" dashboard at <http://127.0.0.1:3001/d/bench/sce-benchmark>. The panels cover scaling (total time vs size), total cost vs size, the per-tree phase breakdown, the selected-size (10K/80K/150K) phase breakdown, cost by AWS service, and a runs table.

```sh
make report         # refresh phase-timings.csv first
make dashboard-up
make dashboard-load # after another sweep, reload the rows
make dashboard-down # stop and remove the containers
```

The stack binds Grafana to loopback and uses anonymous-admin for local use; do not expose it publicly without authentication in front. It reads only timings and list-price cost estimates, not records or PII. To deploy it, point Grafana at a Postgres populated by `src/grafana_load.py` (or a CloudWatch datasource) and put it behind the usual ALB/CloudFront.

![SCE benchmark dashboard](../docs/images/benchmark-grafana.png)

### Static site (Cloudflare Workers)

`make site` starts the local Grafana stack, renders the whole dashboard to one PNG through the bundled `grafana-image-renderer` (pinned to 3.12.9; v4/v5 crash on this setup), and writes a single self-contained `results/site/index.html` with no server or external assets. `make site-deploy` publishes that directory as a Cloudflare Worker with static assets.

```sh
make report
make site          # render the Grafana dashboard -> results/site/index.html
make site-deploy   # npx wrangler deploy
```

`make report` (and so `make all`) runs `site-deploy` after `export`, so every benchmark run republishes the page. Deploy requires `CLOUDFLARE_ACCOUNT_ID` in the root `.env`; the existing `CLOUDFLARE_API_TOKEN` (global key) is used for auth, or set `CLOUDFLARE_API_KEY`. The Worker name and asset directory live in `wrangler.jsonc`. It is published at <https://benchmark.secure-rads.org> (Worker custom domain, set in `wrangler.jsonc`). Grafana stays local; the static page is the deployed artifact.

### Event boundaries

The event contract follows [RADS](../docs/e2e-rads.txt) and [Secure-RADS](../docs/e2e-secure-rads.txt).

| Phase | rads | secure-rads |
| --- | --- | --- |
| Host provisioning | `executor-launched` → `executor-ready` | `executor-launched` → `executor-ready` |
| Algorithm retrieval | `executor-ready` → `artifact-retrieved` | `executor-ready` → `artifact-retrieved` |
| Enclave boot | — | `artifact-retrieved` → `enclave-started` |
| SCE unit | — | `enclave-started` → `unit-ready` |
| Attestation | — | `unit-ready` → `attested` |
| Data retrieval | `artifact-retrieved` → `records-stored-locally` | `attested` → `records-stored-locally` |
| Algorithm processing | `records-stored-locally` → `compute-completed` | `records-stored-locally` → `dc-app-completed` |
| Result delivery | `compute-completed` → `result-persisted` | `dc-app-completed` → `result-persisted` |
| Total | `run-requested` → `result-persisted` | `run-requested` → `result-persisted` |

`records-fetched` precedes file serialization/writing in both trees. Secure-rads emits `records-decrypted` after decryption and `records-stored-locally` after writing the plaintext file. Its data-retrieval phase includes fetching AWS credentials, fetching records, KMS key unwrapping, record decryption, and writing the file. The CSV includes the individual event timestamps as well as the aggregate phase durations.

`executor-launched` records EC2 launch; secure-rads' `enclave-launched` records a successful `nitro-cli run-enclave`. Host and enclave run concurrently, so `enclave-started` can arrive before the host emits `enclave-launched`; enclave boot therefore ends at `enclave-started`.

Result delivery starts when the DC app finishes in both trees, so secure-rads includes the vsock stream to the parent (`dc-app-completed` → `output-sent`). The phases do not cover `run-requested` → `executor-launched` (the `RunInstances` call), so they sum to roughly 1 s less than `total`.

## Layout

| Path | Role |
| --- | --- |
| `Makefile` | `seed` / `run` / `export` / `plots` / `report` / `site` / `site-deploy` / `all` |
| `src/execute.py` | Setup and size sweep (`--setup-only`, `--skip-*`) |
| `src/export.py` | Raw JSON + telemetry-service → `phase-timings.csv` and `telemetry-events.csv` |
| `src/plot.py` | `phase-timings.csv` → static paper PNG figures |
| `src/lib/catalog.py` | `ApiGatewayService` / `Ec2HttpService` catalog |
| `src/lib/config.py` | Trial constants + `resolve()` |
| `src/lib/tree.py` | `Tree` StrEnum |
| `src/lib/phases.py` | Phase boundaries shared by `export.py` and `plot.py` |
| `src/lib/trees/` | `TreeHarness` ABC + rads / secure-rads |
| `src/lib/http.py` | httpx helpers (sync + async) |
| `src/lib/log.py` | loguru + richuru |
| `src/paths.py` | Package / results / repo roots |
| `results/` | Raw JSON, `phase-timings.csv`, `telemetry-events.csv`, `figures/` (tracked) |
| `../seeding/` | Shared generate + BatchWrite seeders |
