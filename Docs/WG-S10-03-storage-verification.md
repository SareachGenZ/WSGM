# WG-S10-03 private storage verification

Owner Dim Sareach · 2026-12-21 · Live verification pending

Use an isolated, approved test bucket with synthetic data only. The runner does not create a project, bucket, scanner, service account or IAM binding. It does not use the application databases. See [Design sections 6.12–6.15 and 8.4](Design.md) and [task evidence](Task.md).

## Before live verification

1. Confirm the test project, bucket, region, costs and approved Web origin with the owner. Enforce public access prevention and uniform bucket-level access. Keep production resources separate.
2. Review effective IAM. The File runtime needs bucket metadata, read access to uploads and verdicts, generation-specific deletion under `uploads/`, and permission to call [signBlob](https://cloud.google.com/iam/docs/reference/credentials/rest/v1/projects.serviceAccounts/signBlob) on the dedicated signer. Limit that signer to creating objects under `uploads/`. Neither identity should be able to write verdicts.
3. Configure [bucket CORS](https://docs.cloud.google.com/storage/docs/cross-origin) for the exact approved Web origin, PUT, Content-Type and x-goog-if-generation-match. Keep the origin allowlist narrow.
4. Arrange independent scanning of finalized `uploads/{fileId}` objects. The scanner alone writes `verdicts/{fileId}/{generation}.json` with the generation string, sha256, mimeType and boolean clean. Confirm the scanner handles images and generated CSV, XLSX and PDF files. Verify isolation and scanner failure handling separately. Do not mark objects clean manually.
5. Set GCS_BUCKET, GCS_SIGNER_EMAIL, GCS_TOKEN_FILE and WGMS_TEST_WEB_ORIGIN in the local environment. GCS_TOKEN_FILE is an absolute path outside the repository to an externally refreshed short-lived OAuth access token. Never put a token in chat, source control or a command argument. The origin includes the scheme and optional port, with no trailing slash. Keep application cleanup disabled during the probe.

## Local checks

From the repository root, build File and Reporting after Prisma client generation. Run the following commands in PowerShell. The first uses simulated responses. The second checks configuration without contacting the provider.

```powershell
node --test --test-isolation=none infra/postgres/verify-s10-03-gcs.test.mjs
node --env-file=.env infra/postgres/verify-s10-03-gcs.mjs
```

## Live run

After confirming the target and permissions, replace the placeholder below with the exact approved test bucket name. The command requires a match with GCS_BUCKET.

```powershell
node --env-file=.env infra/postgres/verify-s10-03-gcs.mjs --live <approved-test-bucket>
```

The runner uses File's storage adapter to check bucket protections, sign short-lived uploads, check permitted and foreign CORS preflights, and upload a synthetic PNG and three empty reports. It waits for scanner verdicts, verifies generation-bound bytes and checks denial of an expired PNG upload. It waits for upload URL expiry before deleting only known test generations and checks that they are no longer readable. Provider soft deletion may retain bytes. Verdict cleanup remains with the scanner.

On failure, check the reported stage. If a response was lost or cleanup could not be verified, reconcile the reported synthetic object ID and generation with provider logs. Never remove a whole prefix. Record only sanitized results and timestamps. Under the [conditional G4 decision](WG-S10-07-integration.md#approved-exception-for-testing-only), review effective IAM, token rotation, scanner isolation and browser behavior against the approved staging origin before G5. A passing synthetic run alone does not approve deployment.
