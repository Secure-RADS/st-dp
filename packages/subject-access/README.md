# subject-access

The subject-access trail shared by `rads/log-service` and `secure/log-service`: payload parsing, SQS batching, the queued-run marker, and the DynamoDB row writes and reads. Each service keeps its own handlers, and `secure/log-service` checks the attested token before it calls this package.

It is separate from `packages/common` so the AWS SDK clients it needs are not installed in every service. The Go sender is `packages/go-common/subjectaccess`.
