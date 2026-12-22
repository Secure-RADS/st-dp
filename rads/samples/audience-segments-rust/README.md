# audience-segments-rust

Sample rads Data Controller app (Rust, serde_json only). Reads the social-media records file
the runner downloaded at `RECORDS_PATH` and writes an ad-audience segmentation to
`RESULT_PATH`: top 10 interests by user count with mean weekly active minutes, engagement
tiers by mean weekly minutes (low < 30, medium 30-120, high > 120), and mean connection
count. PII fields are ignored. Same file contract as secure-rads (`RECORDS_PATH` /
`RESULT_PATH`); the runner fetches plaintext from PDM instead of sce-unit decrypting inside
the enclave. Progress lines go to stderr so the result holds exactly one JSON object.

```json
{"algorithmId": "a1", "userCount": 1, "segments": [{"interest": "music", "users": 1, "avgWeeklyMinutes": 45.5}], "engagementTiers": {"low": 0, "medium": 1, "high": 0}, "avgConnections": 2.0}
```

Build and run (writing the same `{"algorithmId", "records"}` file the runner produces):

```sh
docker build -t audience-segments-rust .
docker run --rm -v /tmp/rads-run:/data \
                 -e RECORDS_PATH=/data/records.json \
                 -e RESULT_PATH=/data/result.json \
                 audience-segments-rust
```
