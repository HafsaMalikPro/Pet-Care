# Cloudflare R2: safe test-bucket setup

Status (2026-11-25): **the live R2 test has not been run.** No credentials were provided, by design: production credentials must
never be used for testing. This guide sets up a dedicated, test-only bucket with a token that can touch nothing else.

## 1. Create a test-only bucket
1. Cloudflare dashboard → **R2** → **Create bucket**.
2. Name it clearly, for example `petcare-r2-test`. Never reuse a staging or production bucket.
3. Location: the same jurisdiction you will use in production.
4. Leave **Public access disabled** (the default). PetCare never needs public buckets: every read and write goes through a
   short-lived presigned URL.

## 2. Create a token scoped to that bucket only
1. R2 → **Manage R2 API tokens** → **Create API token**.
2. Permissions: **Object Read & Write**.
3. **Specify bucket(s): `petcare-r2-test` only.** Do not choose "Apply to all buckets".
4. TTL: as short as practical (for example 7 days); revoke it after the test.
5. Optional: restrict **Client IP addresses** to the machine that runs the test.
6. Copy the **Access Key ID** and **Secret Access Key** once. Keep them in your shell or a password manager, never in the
   repository, `.env.example`, chat, CI logs or screenshots.

## 3. Bucket CORS (browser uploads and downloads)
R2 → bucket → **Settings** → **CORS policy**:
```json
[{ "AllowedOrigins": ["http://localhost:3000"], "AllowedMethods": ["GET", "PUT"], "AllowedHeaders": ["content-type"], "ExposeHeaders": ["etag"], "MaxAgeSeconds": 600 }]
```
`ExposeHeaders: etag` lets the browser read each part's ETag for multipart uploads. For staging and production, replace the origin
with `https://app.<domain>` only. Never `*`.

## 4. Lifecycle rule for upload quarantine (required since 2026-11-25)
Uploads land under `quarantine/` and are copied to an immutable key after verification (SEC-01); anything left in
`quarantine/` is an abandoned or re-sent upload. R2 → bucket → **Settings** → **Object lifecycle rules** → add:
- Prefix: `quarantine/`
- Action: **Delete objects** after **1 day**.
- Also add **Abort incomplete multipart uploads** after **1 day** (bucket-wide).

## 5. Run the live test
```bash
cd ~/Projects/PetCare/backend
R2_TEST_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com \
R2_TEST_BUCKET=petcare-r2-test \
R2_TEST_ACCESS_KEY_ID=… R2_TEST_SECRET_ACCESS_KEY=… \
pnpm test:r2
```
Prefix the command with a space if your shell skips history for such lines, or `export` the variables in a session you close
afterwards. The test (`test/live/r2.live-spec.ts`) writes only under `r2-live-test/<random>/` and deletes what it created. It proves:
1. A browser-style presigned PUT works with checksum mode `WHEN_REQUIRED` (R-1), and HEAD/checksum match.
2. Presigned GET returns the requested disposition and type.
3. Tampered or expired URLs are refused, and the bucket is not publicly readable.
4. Multipart upload through presigned part URLs completes.
5. **Server-side copy and streamed read-back** (the SEC-01 snapshot and PERF-07 streaming used by document processing).
6. Deletion.

Record the result (date, pass/fail per case, R2 location) in `docs/API_TEST_RESULTS.md` and `IMPLEMENTATION_STATUS.md`.
Then **revoke the token** (R2 → Manage R2 API tokens → Delete).

## 6. Production configuration (later, separate credentials)
`STORAGE_DRIVER=s3`, `S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com`, `S3_REGION=auto`, `S3_BUCKET=<prod bucket>`,
`S3_FORCE_PATH_STYLE=true`, `S3_CHECKSUM_MODE=WHEN_REQUIRED`, and a production token scoped to the production bucket only,
stored in the VPS secret store, never on Vercel. Enable ClamAV (`MALWARE_SCANNER=clamav`) and the lifecycle rule above.
