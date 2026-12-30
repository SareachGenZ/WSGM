# WGMS Incident, Recovery & Migration Runbook

**Status:** Operational baseline ready for staging rehearsal (`WG-S12-04`–`WG-S12-07`, `WG-S13-03`, `WG-S13-06`)
**Owner:** Dim Sareach (Operations Owner — `WG-S0-02`)
**Scope:** Incident playbooks, manual wedding-day paper contingency, coordinated PostgreSQL restore (`AT-17`), and schema migration/rollback procedures.

---

## 1. Severity Levels & Escalation

| Severity | Definition | Response target | Escalation / Action |
| --- | --- | --- | --- |
| **SEV-1 (Critical)** | Active wedding-day outage, unauthorized cross-event access, credential/signing-key compromise, or financial total discrepancy. | Immediate (< 15m) | Activate relevant playbook below; freeze non-essential writes; preserve audit/DB evidence. |
| **SEV-2 (High)** | Elevated 5xx/latency above `NFR-03`, RabbitMQ/outbox lag alert, Resend delivery failure spike, or private GCS upload/download outage. | < 1h | Investigate readiness/metrics; pause affected async workers if needed; keep Gift authority healthy. |
| **SEV-3 (Medium)** | Single export failure, non-critical UI defect, or dev dependency advisory. | Next business day | Triage into backlog with regression test. |

---

## 2. Playbook 1 — Venue or Service Outage & Manual Paper-Receipt Contingency (`WG-S12-06`)

WGMS is an online recording system with **no offline synchronization** (`AGENT.md` §1, §18). When venue internet or WGMS is unavailable during a live wedding:

1. **Confirm outage:** Check `/health/ready` on Gateway and Web. Do not ask staff to repeatedly retry ambiguous submissions with new keys.
2. **Switch to uniquely numbered paper receipt books:**
   - Pre-numbered sequential receipts (e.g., `PAPER-YYYY-0001`, `PAPER-YYYY-0002`).
   - Record guest name, gift type (`CASH` or `PHYSICAL`), native currency (`KHR` or `USD`) and exact amount (or physical description + optional estimate), collector name, timestamp, and receipt number.
3. **Post-restoration controlled re-entry:**
   - Verify Gateway and all backend services report `200` on `/health/ready`.
   - Re-enter each paper receipt under the active authorized collection session using a deterministic `Idempotency-Key` derived from `(eventId, receiptNumber)` and include the paper receipt number in `notes`.
   - Duplicate re-entry with the same key & payload returns the original gift ID without creating a duplicate; accidental transcription changes return `409` conflict for manual review.
4. **Independent review & reconciliation:**
   - A separate authorized reviewer verifies every re-entered gift (`BR-06`, `D08`).
   - Reconcile verified `KHR` and `USD` totals separately (`BR-04`) against physical cash envelopes and paper receipt stubs before archiving the wedding.
5. **Local verification script:** `node infra/recovery/verify-s12-outage.mjs`.

---

## 3. Playbook 2 — Financial or Reporting Projection Mismatch

Gift service (`wgms_gift_db`) is the **sole financial authority** (`AGENT.md` §12). Never alter Gift records to match Reporting.

1. Check `reporting-service` readiness, private metrics (`REPORTING_MONITOR_TOKEN`), and RabbitMQ dead-letter queues.
2. Confirm whether the discrepancy is projection lag (`STALE` / `UNCONFIRMED` summary state) or missed events.
3. Execute the controlled projection rebuild procedure in [WG-S8-01-rebuild.md](../WG-S8-01-rebuild.md).
4. Re-export a reconciled report snapshot (`RECONCILED` status) and confirm exact `KHR` and `USD` verified totals match `GiftRevision` effective rows in `wgms_gift_db`.

---

## 4. Playbook 3 — Unauthorized Access or Suspected IDOR

1. Capture the correlation ID (`x-correlation-id`), actor ID, route, and Audit service logs (do not expose raw tokens or guest PII in tickets).
2. Immediately revoke the affected user's event assignment or deactivate the account in `user-service` / `auth-service` (`0s` sensitive-action revocation per `D04`, `ADR-002`).
3. Inspect `audit-service` export history and `file-service` download receipts for scope of exposure.
4. Patch the authorization defect with a negative cross-event regression test before re-enabling access.

---

## 5. Playbook 4 — Credential, Signing Key, or Session Compromise

1. **User session / token compromise:** Revoke active sessions in `auth-service` (`DELETE /api/v1/auth/sessions/:id` or disable account); refresh token reuse automatically revokes the entire session family (`ADR-002`).
2. **Ed25519 JWT signing key compromise:**
   - Generate a new Ed25519 key pair in provider secret storage; publish overlap JWKS during planned rotation, or immediately replace `JWT_SIGNING_PRIVATE_KEY_PEM` and flush Gateway/BFF token store during active compromise.
   - Rotate `AUTH_SECRET` on Web BFF and clear server-side `BFF_SESSION_KV` entries to force re-authentication.
3. **Internal service or provider credential leak (`INTERNAL_SERVICE_TOKEN`, DB roles, GCS signer, Resend key):**
   - Stop propagation immediately, rotate credentials at the provider/database, redeploy dependent services, and audit access logs. Deleting a line from Git is never sufficient (`AGENT.md` §15).

---

## 6. Playbook 5 — RabbitMQ / Outbox Backlog & Dead-Letter Replay

1. Check RabbitMQ health, queue depth, `*.dlq` message counts, and `OutboxEvent` rows with `publishedAt IS NULL` across producers.
2. Restore RabbitMQ connectivity; services automatically retry unpublished outbox leases without restarts (verified in `verify-s10-04.mjs --relays`).
3. For dead-lettered Audit events, follow [WG-S7-05-recovery.md](../WG-S7-05-recovery.md).
4. **Email safety:** Never blindly replay notification/invitation email queues without verifying deduplication keys and `INVITATION_EMAIL_ENABLED` / `NOTIFICATION_EMAIL_ENABLED` flags.

---

## 7. Playbook 6 — Coordinated Database Backup, Restore (`AT-17`) & Migration Rollback (`WG-S12-05`)

### 7.1 Coordinated Backup & Restore Procedure
1. **Backups:** Automated daily backups (provisional `RPO 24h / RTO 4h` per `D13`; assess tighter point-in-time recovery before wedding days) covering all 11 logical service databases (`wgms_*_db`) with split `*_migrator` / `*_app` roles (`ADR-001`).
2. **Restore sequence:**
   - Pause traffic at Cloudflare/Gateway and stop background outbox/worker relays.
   - Provision clean PostgreSQL 16 cluster, recreate least-privilege `*_migrator` and `*_app` roles and logical databases.
   - Restore each service database dump (`psql -v ON_ERROR_STOP=1` or managed PITR snapshot).
   - Boot core identity/authority services first (`user-service`, `auth-service`, `event-service`, `guest-service`, `collection-service`, `gift-service`), then downstream consumers (`audit-service`, `reporting-service`, `notification-service`, `invitation-service`, `file-service`), then `gateway` and `web`.
   - Reconcile `reporting-service` against `gift-service` authority and confirm exact `KHR`/`USD` verified totals and preserved idempotency keys.
   - Re-enable traffic and record measured RPO/RTO.
3. **Local drill script:** `node infra/recovery/verify-s12-restore.mjs`.

### 7.2 Schema Evolution, Rollback Triggers & Forward Recovery (`WG-S12-05`)
- **Mandatory pattern:** `expand -> migrate/backfill -> compatible deploy -> contract` (`AGENT.md` §10).
- **Never** run destructive `prisma migrate reset`, blanket `db push`, or edit already-applied migration SQL in shared/staging/production environments.
- **Migration job:** Run one controlled `prisma migrate deploy` per owning service using its dedicated `*_migrator` credential **before** starting new application replicas.
- **Rollback triggers:** Failing `/health/ready`, elevated 5xx (> 1%), authorization/isolation failure, or financial reconciliation mismatch after deploy.
- **Rollback vs Forward Recovery:**
  - If the deployed schema change is strictly additive/backward-compatible (expand phase), roll back only the application container/deployment to the previous immutable SHA while retaining all committed financial and audit rows.
  - If a schema or data transition is non-reversible, **do not drop tables/columns**; pause writers, retain all `Gift`, `GiftRevision`, `OutboxEvent`, and `Audit` history, and deploy a reviewed forward-fix migration.
