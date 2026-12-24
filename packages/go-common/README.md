# Go common SDK

This module contains shared environment, cost-event, timeline logging, subject-access, and TLS pinning helpers for Go services in this repository. Cost and log reporting are best-effort and use the same JSON contracts and HTTPS endpoints as `packages/common`.

The `env` package reads required environment variables. The `cost` package defines cost phases, AWS services, operations, units, and the `/cost` event client. The `log` package defines build and execution event names and posts timeline events; callers can inject an `http.Client` to retain custom TLS transports. The `subjectaccess` package sends the data subjects of one run to log-service with retries and returns an error unless they were queued; callers can inject an `http.Client` and a bearer token. The `tlspin` package provides the `VerifyPeerCertificate` callback that pins a peer's leaf SPKI SHA-256.

Services depend on the module through a local `replace` directive. Docker builds that use it must use the repository root as their build context so `packages/go-common` is available.
