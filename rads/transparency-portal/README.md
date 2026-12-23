# rads-transparency-portal

Vite + React + TypeScript + Tailwind + shadcn/ui SPA that gives the service authority (`/authority`) visibility into the rads workflow: per-algorithm run timelines, failed runs, aggregate stats, and CSV/JSON export.

rads does not record subject access, so this portal has no data-subject lookup or access events. Those views exist only in the [secure-rads portal](../../secure/transparency-portal).

## Data flow

The portal reads run timelines from `telemetry.r.secure-rads.org` (`/logs`), which sends permissive CORS headers (`httpApi.cors: true` in its `serverless.yml`).

## Configuration

Build-time Vite variables, defaulting to the deployed domains if unset:

| Variable | Default |
| --- | --- |
| `VITE_TELEMETRY_SERVICE_URL` | `https://telemetry.r.secure-rads.org` |

## Develop

```sh
bun install
bun run dev
```

## Deploy

Hosted on S3 + CloudFront behind `transparency.r.secure-rads.org`, with a dedicated us-east-1 ACM certificate (see `CERT_ARN` in the `Makefile`).

```sh
make -C rads/transparency-portal deploy-infra   # one-time: S3 + CloudFront + DNS target
make -C rads/transparency-portal deploy         # build, upload, invalidate
```

Or from the repo root: `make rads-portal-deploy`.

After `deploy-infra`, create a DNS-only Cloudflare CNAME from `transparency.r.secure-rads.org` to the `DistributionDomainName` output.
