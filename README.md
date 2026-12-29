# ST-DP

Research proof of concept of the Secure Computing Environment (SCE) in the Secure and Transparent Data
Processing (ST-DP) architecture on AWS Nitro Enclaves, designed to support the GDPR principle of
transparency (Art. 5(1)) and right of access (Art. 15) in consent-centric workflows. Personal data
stays encrypted outside the enclave and is decrypted and processed only inside a remotely attested
enclave running an approved algorithm, so an untrusted Data Controller never sees raw personal
records. The enclave writes processing records to the Log Service to provide auditable ex-post
transparency for Data Subjects.

This repository pairs the Nitro Enclave SCE (`secure/`, Secure-RADS) with a trusted Docker baseline
Computing Environment (`rads/`, RADS) configured with matching per-run compute limits for performance
and overhead comparison.

This is not production software. It accompanies an accepted conference paper (camera-ready in
progress) so the design and measurements can be inspected and reproduced. There is no support
commitment and no security guarantee. Licensed under the Apache License 2.0; see [License](#license).

## Architecture

![ST-DP architecture](docs/images/st-dp-architecture.png)

ST-DP separates the Data Controller that decides why personal data is processed from the services
that store, process, and audit it. Green lines are data flows, purple lines are algorithm flows, and
orange lines are remote attestation.

Execution runs in two phases: a build phase packages a Data Controller's image into a registered
artifact, and an execution phase runs that artifact over personal data and delivers results to a
per-run webhook. Both implementations deploy side by side in the same AWS account and region.

| Aspect | SCE (`secure/`, Secure-RADS) | CE baseline (`rads/`, RADS) |
| --- | --- | --- |
| Isolation | AWS Nitro Enclave with `nsjail` sandbox | Plain EC2 Docker container |
| Attestation and keys | Verifier PCR check and KMS-backed key unwrap | None |
| Data at rest | Envelope-encrypted records in PDM | Plaintext records in PDM |
| Result delivery | Enclave-signed async webhook (`result-consumer` verifies) | Unsigned async webhook (`result-consumer` stores) |
| AWS resource prefix | `secure-rads-` | `rads-` |

This PoC focuses on implementing and evaluating the SCE, with the Algorithm Registry, Verifier, KMS,
PDM, and Log Service implemented as supporting services. Consent capture, algorithm vetting, and
consent-to-algorithm validation are out of scope; the Supervisory Authority role is served by the
transparency portal's read-only authority view.

See [`docs/architecture.md`](docs/architecture.md) for component responsibilities, build and execution
mechanics, and observability.

## Results

The benchmark runs the same clinical-trial eligibility algorithm in the SCE and the CE baseline over
10,000 to 150,000 synthetic e-health records, with 10 runs per size on each side (300 runs in total).

- **The SCE adds 6-8% to end-to-end execution time**, 6.8% (7.3 s) on average.
- Execution time grows linearly with dataset size in both environments, by about 2.5 s (CE) and 2.6 s
  (SCE) per 10,000 records.
- Enclave boot takes 5.6 s, equal to 77% of the net overhead. Decryption adds 0.9 s and remote
  attestation 0.5 s.

| Records | CE baseline | SCE | Overhead |
| --- | --- | --- | --- |
| 10,000 | 90.2 s | 96.9 s | +7.5% |
| 80,000 | 106.9 s | 115.5 s | +8.0% |
| 150,000 | 125.0 s | 133.8 s | +7.0% |

![Execution time against dataset size for the SCE and the CE baseline](docs/images/benchmark-scaling.png)

![Share of the mean net SCE overhead by execution phase](docs/images/benchmark-overhead-breakdown.png)

Every run launches a new EC2 instance, and that cold start accounts for 71-74% of the mean execution
time. The overhead percentages include it, so they would differ on pre-provisioned hosts.

See [`benchmark/`](benchmark/README.md) for the method, raw data, and remaining figures.

## Quick start

Commands run through [Devbox](https://www.jetify.com/docs/devbox/) with a running Docker daemon and
AWS credentials in the ignored `.aws/credentials` file. For a new AWS account, start with
[`docs/getting-started.md`](docs/getting-started.md).

```sh
devbox shell
make up                            # start the CSAV EC2 host and wait for registry-service
make secure-rads WEBHOOK_URL=...   # build, seed, and run all five samples
make down                          # stop the CSAV EC2 host when finished
```

Set `WEBHOOK_URL` to `result-consumer`'s `ResultWebhookUrl` to store results and poll
`GET /run/{runId}?algorithmId={algorithmId}`, or to a Data Controller webhook URL. See
[`docs/running.md`](docs/running.md) for the full target list, baseline `make rads` commands, and CSV
exports.

Everything here creates billable AWS resources: the CSAV host stays up until `make down`, and every
run launches a per-run EC2 instance. Use a dedicated research account.

## Repository overview

| Path | Contents |
| --- | --- |
| [`secure/`](secure/) and [`rads/`](rads/) | Nitro Enclave SCE (`secure-rads-`) and trusted Docker CE baseline (`rads-`) |
| [`secure/samples/`](secure/samples/README.md) and [`rads/samples/`](rads/samples/README.md) | Five sample Data Controller apps across Python, Go, Node, and Rust |
| [`seeding/`](seeding/README.md) | Synthetic dataset generator and DynamoDB seeders for both trees |
| [`secure/transparency-portal/`](secure/transparency-portal/README.md) and [`rads/transparency-portal/`](rads/transparency-portal/README.md) | Data Subject access lookup and Supervisory Authority read-only dashboard |
| [`benchmark/`](benchmark/README.md) | SCE vs CE size sweeps (10k to 150k synthetic e-health records), paper figures, local Grafana stack, and [live report](https://benchmark.secure-rads.org) |

## Documentation

| Document | Scope |
| --- | --- |
| [`docs/architecture.md`](docs/architecture.md) | Component responsibilities, RADS baseline, build and execution phases, and observability |
| [`docs/getting-started.md`](docs/getting-started.md) | Local prerequisites, AWS credentials, worktree setup, and deployment in a new account and region |
| [`docs/running.md`](docs/running.md) | Operating requirements, cost safety, make targets, and CSV exports |
| [`docs/deploy.md`](docs/deploy.md) | Single deploy script (`scripts/deploy.sh`) and manual CI workflow |
| [`docs/cost-service.md`](docs/cost-service.md) | Per-run AWS cost metering design, pricing, and excluded costs |
| [`docs/limitations.md`](docs/limitations.md) | Accepted PoC scope limitations and security caveats |
| [`docs/e2e-secure-rads.txt`](docs/e2e-secure-rads.txt) | Event-by-event build and execution trace for Secure-RADS |
| [`docs/e2e-rads.txt`](docs/e2e-rads.txt) | Event-by-event build and execution trace for RADS |

## Known limitations

Several PoC shortcuts make this deployment unsafe outside an isolated research account: the registry,
execution, telemetry, and cost endpoints are unauthenticated, subject-access read routes and the
authority portal view are public, TLS pins are trust-on-first-use per deploy, and executor and
enclave hosts have no maximum lifetime. See [`docs/limitations.md`](docs/limitations.md) for the full
list of accepted limitations.

## Ongoing work

This PoC is under active development until the paper is camera ready. Outstanding work identified
during the PoC is tracked on the repository's
[issue tracker](https://github.com/Secure-RADS/st-dp/issues). Contributions that address those issues
are welcome.

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for the dev environment, required checks, and pull request
expectations. Participation is covered by [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).

Report vulnerabilities privately as described in [`SECURITY.md`](SECURITY.md). Do not open a public
issue for them.

## License

Licensed under the Apache License, Version 2.0. See [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE).
See [`CONTRIBUTING.md`](CONTRIBUTING.md#licensing-of-contributions) for how that affects
contributions.

## Citation

The accepted conference paper this work supports is not published yet. Citation details, and a
`CITATION.cff`, will be added when it is.
