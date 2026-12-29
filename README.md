<h1 align="center">ST-DP</h1>

<p align="center">
  Secure and Transparent Data Processing for the GDPR, on AWS Nitro Enclaves
</p>

<p align="center">
  <a href="https://secure-rads.org"><img alt="Project site" src="https://img.shields.io/badge/Project_site-secure--rads.org-4c1d95?style=flat-square"></a>
  <a href="https://benchmark.secure-rads.org"><img alt="Benchmark report" src="https://img.shields.io/badge/Benchmark-report-0b6b3a?style=flat-square"></a>
  <a href="docs/getting-started.md"><img alt="Getting started" src="https://img.shields.io/badge/Docs-getting_started-1f2937?style=flat-square"></a>
  <a href="#citation"><img alt="Citation" src="https://img.shields.io/badge/Cite-ACSW_2025-f97316?style=flat-square"></a>
  <a href="LICENSE"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/License-Apache_2.0-b0402f?style=flat-square"></a>
</p>

![ST-DP architecture](docs/images/st-dp-architecture.svg)

People whose records an organisation processes often have no way to find out which algorithm used them,
or when. ST-DP (Secure and Transparent Data Processing) is a research architecture that addresses this
for consent-based processing under the GDPR, in support of the transparency principle (Art. 5(1)) and
the right of access (Art. 15).

This repository is a proof of concept of its core component, the Secure Computing Environment (SCE),
on AWS Nitro Enclaves. Record contents are stored encrypted and decrypted only inside a remotely
attested enclave, for a registered algorithm. After the algorithm succeeds, the enclave logs the Data
Subjects whose records it was given, and they can query that log. The organisation, called the Data
Controller, receives the algorithm's signed output, not direct access to the records.

**The SCE adds 6-8% to end-to-end execution time** over the same algorithm in a plain Docker
container, measured on 10,000 to 150,000 synthetic health records with a new EC2 instance for every
run.

This is research code, not production software. Use synthetic data and an isolated AWS account; see
[Known limitations](#known-limitations).

## Results

The benchmark runs the same clinical-trial eligibility algorithm in the SCE and in a baseline Computing
Environment (CE), a plain Docker container on a host that is assumed to be trusted, with matching
compute limits. It covers 15 dataset sizes from 10,000 to 150,000 synthetic health records, with 10
runs per size on each side (300 runs in total).

- The SCE adds 6.1-8.0% to end-to-end execution time depending on dataset size, 6.8% (7.3 s) on
  average.
- Execution time grows approximately linearly over the measured range, by about 2.5 s (CE) and 2.6 s
  (SCE) per 10,000 records.
- Enclave boot takes 5.6 s, equal to 77% of the net overhead. Decryption, including the key unwrap,
  adds 0.9 s and remote attestation 0.5 s. Host provisioning takes 2.0 s longer, offset by 1.7 s saved
  in algorithm retrieval and processing.

Every run launches a new EC2 instance, and that cold start accounts for 71-74% of the mean execution
time. The percentages above include it. Without it, the relative overhead would be higher if the other
phases stayed the same. Hosts that are already running were not measured.

<table>
  <tr>
    <th width="1%" align="left">Records</th>
    <th width="33%" align="left">CE baseline</th>
    <th width="33%" align="left">SCE</th>
    <th width="33%" align="left">Overhead</th>
  </tr>
  <tr>
    <td>10,000</td>
    <td>90.2 s</td>
    <td>96.9 s</td>
    <td>+7.5%</td>
  </tr>
  <tr>
    <td>80,000</td>
    <td>106.9 s</td>
    <td>115.5 s</td>
    <td>+8.0%</td>
  </tr>
  <tr>
    <td>150,000</td>
    <td>125.0 s</td>
    <td>133.8 s</td>
    <td>+7.0%</td>
  </tr>
</table>

<img alt="Execution time against dataset size for the SCE and the CE baseline" src="docs/images/benchmark-scaling.svg" width="100%">

<img alt="Share of the mean net SCE overhead by execution phase" src="docs/images/benchmark-overhead-breakdown.svg" width="100%">

See [`benchmark/`](benchmark/README.md) for the method and remaining figures, and
[`phase-timings.csv`](benchmark/results/phase-timings.csv) for the per-run measurements.

## Architecture

As the diagram at the top shows, ST-DP separates the Data Controller that decides why personal data is
processed from the services that store, process, and audit it. The threat model treats the Data
Controller and the enclave's parent host as untrusted. It trusts the enclave hardware, Algorithm
Registry, Verifier, KMS, and Log Service, and assumes the Personal Data Management service (PDM) is
available. Side-channel attacks and metadata leakage through the parent host are out of scope.

Execution runs in two phases: a build phase packages a Data Controller's image into a registered
artifact, and an execution phase runs that artifact over personal data and delivers results to a
per-run webhook. Both implementations deploy side by side in the same AWS account and region.

| Aspect | SCE (`secure/`, Secure-RADS) | CE baseline (`rads/`, RADS) |
| --- | --- | --- |
| Isolation | AWS Nitro Enclave with `nsjail` sandbox | Plain EC2 Docker container |
| Attestation and keys | Verifier PCR check and KMS-backed key unwrap | None |
| Data at rest | Envelope-encrypted record contents in the PDM | Plaintext records in the PDM |
| Result delivery | Enclave-signed async webhook (`result-consumer` verifies) | Unsigned async webhook (`result-consumer` stores) |
| AWS resource prefix | `secure-rads-` | `rads-` |

The Algorithm Registry, Verifier, KMS, PDM, and Log Service are implemented as supporting services.
Consent capture, algorithm vetting, and consent-to-algorithm validation are out of scope. The
transparency portal's read-only authority view serves the Supervisory Authority role.

See [`docs/architecture.md`](docs/architecture.md) for component responsibilities, build and execution
mechanics, and observability.

## Known limitations

These shortcuts are accepted for a proof of concept. They make the deployment unsafe outside an
isolated research account or with real personal data:

- The registry, execution, telemetry, and cost endpoints are unauthenticated.
- Subject-access read routes and the portal's authority view are public.
- Algorithms are not vetted. A registered algorithm can return the records it reads in its output.
- Access is logged only after the algorithm succeeds. An algorithm that receives decrypted records and
  then fails leaves no entry for the Data Subjects.
- Only record contents are encrypted for the enclave. Record and Data Subject identifiers are readable
  by the service that stores them.
- The enclave reads its webhook URL from the untrusted parent host, which can redirect or withhold a
  signed result but not forge one.
- TLS pins are trusted on first use at each deploy, and executor and enclave hosts have no maximum
  lifetime.

See [`docs/limitations.md`](docs/limitations.md) for the accepted limitations in detail.

## Quick start

There is no local simulation mode. Running the system creates billable AWS resources: a build host
that stays up until it is stopped, and one EC2 instance per run.

Before the first run:

- Install [Devbox](https://www.jetify.com/docs/devbox/) and start a Docker daemon that can build
  `linux/arm64` images.
- Follow [`docs/getting-started.md`](docs/getting-started.md) to set up AWS credentials, `.env`,
  certificates, DNS, and the build host's SSH key at `.ssh/csav-key.pem`.
- Deploy both trees with [`docs/deploy.md`](docs/deploy.md).

With the services deployed:

```sh
devbox shell
make secure-rads WEBHOOK_URL=...   # start the build host, then build, seed, and run all five samples
make rads WEBHOOK_URL=...          # the same samples on the Docker baseline
make down                          # stop the build host
```

Deployed stacks and stored data remain after `make down` and can still incur charges.

Set `WEBHOOK_URL` to the `ResultWebhookUrl` output of the matching tree's `result-consumer` stack to
store results, or to a separate webhook receiver. See [`docs/running.md`](docs/running.md) for polling
results, single-sample runs, and CSV exports.

### Reproduce the benchmark

A full sweep needs the setup above and launches 300 billable EC2 instances.

The export step combines every `benchmark/results/raw/sweep-*.json`, including the committed sweep. Move
the existing files out of that directory first, and export only after the cost records have arrived
([details](benchmark/README.md#export-and-report)).

```sh
make up                        # start the build host
make benchmark-seed            # generate the dataset, upload both algorithms, and seed both trees
make benchmark-run             # 15 sizes, 10 runs per size, both trees
make -C benchmark export       # write the CSV files from the raw results
make benchmark-plots           # draw the figures in benchmark/results/figures/
make down
```

`make benchmark` also publishes the report site to Cloudflare, so use the separate targets above for
reproduction. To redraw those figures from the committed measurements without calling AWS, run only
`make benchmark-plots`. It still needs a `.env`, and it does not update the charts in this README.

## Repository guide

| Path | Contents |
| --- | --- |
| [`secure/`](secure/) | SCE implementation on Nitro Enclaves, with [sample algorithms](secure/samples/README.md) and the [transparency portal](secure/transparency-portal/README.md) |
| [`rads/`](rads/) | Docker baseline, with matching [sample algorithms](rads/samples/README.md) and [portal](rads/transparency-portal/README.md) |
| [`seeding/`](seeding/README.md) | Synthetic dataset generator and database seeders |
| [`benchmark/`](benchmark/README.md) | Size sweeps, raw measurements, figures, and local Grafana stack |
| [`docs/architecture.md`](docs/architecture.md) | Component responsibilities, build and execution phases, and observability |
| [`docs/getting-started.md`](docs/getting-started.md) | Prerequisites, credentials, and deployment in a new AWS account |
| [`docs/running.md`](docs/running.md) | Operating requirements, cost safety, make targets, and CSV exports |
| [`docs/deploy.md`](docs/deploy.md) | Deploy script and manual CI workflow |
| [`docs/cost-service.md`](docs/cost-service.md) | Per-run AWS cost metering and excluded costs |
| [`docs/e2e-secure-rads.txt`](docs/e2e-secure-rads.txt) and [`docs/e2e-rads.txt`](docs/e2e-rads.txt) | Build and execution flows in pseudocode |

## Citation

The conference paper describing this implementation is accepted and not yet published. Its citation
will replace the one below when it is.

Until then, cite the earlier conceptual design of the architecture,
[Technical Framework to Ensure Data Subject's Rights in GDPR: A Conceptual Design](https://doi.org/10.1145/3727166.3727190)
(ACSW 2025). It covers the design, not this implementation or its measurements.

```bibtex
@inproceedings{najdi2025technical,
  author    = {Najdi, Arwa and Athauda, Rukshan and Bandara, Herath Mudiyanselage Nelanga Dilum and Luo, Suhuai},
  title     = {Technical Framework to Ensure Data Subject's Rights in {GDPR}: A Conceptual Design},
  booktitle = {Proceedings of the 2025 Australasian Computer Science Week},
  series    = {ACSW 2025},
  pages     = {40--47},
  year      = {2025},
  publisher = {ACM},
  doi       = {10.1145/3727166.3727190}
}
```

ST-DP is developed by the [Secure-RADS team](https://secure-rads.org/team/).

## Contributing

Open work is tracked on the [issue tracker](https://github.com/Secure-RADS/st-dp/issues), and
contributions that address those issues are welcome. See [`CONTRIBUTING.md`](CONTRIBUTING.md) for the
dev environment, required checks, and pull request expectations. Participation is covered by
[`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).

Report vulnerabilities privately as described in [`SECURITY.md`](SECURITY.md). Do not open a public
issue for them.

## License

Licensed under the Apache License, Version 2.0. See [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE).
