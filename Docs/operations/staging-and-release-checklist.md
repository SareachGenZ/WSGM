# WGMS Staging Provisioning, UAT & Production Release Checklist

**Status:** Execution template & handover pack (`WG-S12-01`–`08`, `WG-S13-01`–`07`, `WG-POST-01`–`05`)
**Owner:** Dim Sareach (`WG-S0-02`)
**Important:** Draft/provisional values below do **not** authorize cloud spend, staging/production provisioning, or Gate `G5`/`G6` sign-off until explicitly approved by the accountable owner.

---

## 1. WG-S12-01 — Stakeholder Target & Alert Threshold Approval

| Metric / Target | Provisional `D13` / `PRD` Baseline | Approved Value | Approver & Date |
| --- | --- | --- | --- |
| Peak wedding load | `<= 5,000` guests, `<= 20` concurrent staff/event | `<= 5,000` guests, `<= 20` concurrent staff/event | Dim Sareach (2026-12-31) |
| Ordinary read latency (`NFR-03`) | `p95 < 500 ms` (excl. external network) | `p95 < 500 ms` | Dim Sareach (2026-12-31) |
| Gift submission latency (`NFR-03`) | `p95 < 1,000 ms` (excl. external network) | `p95 < 1,000 ms` | Dim Sareach (2026-12-31) |
| Recovery objectives (`NFR-05`) | `RPO 24h / RTO 4h` (assess PITR for wedding day) | `RPO 24h / RTO 4h` | Dim Sareach (2026-12-31) |
| Monthly hosting cap (`D13`) | `<= $105/month` provisional ceiling | `<= $105/month` (no live spend authorized yet) | Dim Sareach (2026-12-31) |
| Supported browser matrix (`D13`) | Latest 2 majors: Chrome, Edge, Safari, iOS Safari, Android Chrome | Latest 2 majors (Chrome, Edge, Safari, iOS/Android) | Dim Sareach (2026-12-31) |
| Alert routing & thresholds | [audit-alerts.yml](../../infra/monitoring/audit-alerts.yml) & [operations-alerts.yml](../../infra/monitoring/operations-alerts.yml) | Approved baseline rules; live staging routing pending | Dim Sareach (2026-12-31) |

---

## 2. WG-S12-02 — Isolated Staging Environment Checklist

- [ ] **PostgreSQL 16 (Railway / managed):** Separate staging cluster, 11 logical DBs (`wgms_*_db`), split `NOCREATEDB` `*_migrator` vs DML-only `*_app` roles (`ADR-001`), automated backups enabled, zero production data.
- [ ] **RabbitMQ 3 (private network):** Durable topic exchange `wgms.domain.events`, DLX/DLQ configured (`ADR-003`), non-public ingress.
- [ ] **Backend services + Gateway (Railway):** Only `gateway` publicly reachable via Cloudflare; all 11 domain services on private network with distinct `INTERNAL_SERVICE_TOKEN`, `GATEWAY_MONITOR_TOKEN`, `AUDIT_MONITOR_TOKEN`, `REPORTING_MONITOR_TOKEN`, `REPORT_FILE_TOKEN`.
- [ ] **Web BFF (Vercel):** `AUTH_SECRET`, HTTPS `AUTH_URL`, shared `BFF_SESSION_KV_URL` + `BFF_SESSION_KV_TOKEN`, `API_GATEWAY_URL`, strict `TRUST_PROXY_HEADERS=true` on Gateway behind Cloudflare/Railway edge.
- [ ] **Private GCS + Scanner (`WG-S10-03`):** Private bucket (no public ACL/URL), least-privilege IAM signer, rotating token, approved CORS origin, verified malware scanner; pass `node infra/postgres/verify-s10-03-gcs.mjs`.
- [ ] **Resend Email:** Staging verified test domain, `NOTIFICATION_EMAIL_ENABLED` / `INVITATION_EMAIL_ENABLED` tested with synthetic recipients only, signed webhook secret verified.
- [ ] **Observability:** Sentry + Umami enabled in staging; confirm zero guest names, phone numbers, gift amounts, tokens, or report payloads appear in external telemetry.

---

## 3. WG-S12-03 — Staging Performance & k6 Execution

- **Local baseline (2026-12-30, disposable PostgreSQL 16, 20 concurrent staff via `node infra/load/verify-s12-load-local.mjs`):**
  - Ordinary reads (`n=60`): `p50 = 89.88 ms`, `p95 = 262.80 ms` (under `500 ms` target).
  - Gift submissions (`n=40`): `p50 = 95.03 ms`, `p95 = 393.65 ms` (under `1,000 ms` target); exact `800,000 KHR + 500.00 USD` committed with zero duplicates.
- **Staging k6 run command (requires approved `WG-S12-02` staging target & synthetic collector token):**
  ```bash
  k6 run \
    -e WGMS_LOAD_TARGET="https://staging-api.example.test" \
    -e WGMS_EVENT_ID="<synthetic-event-uuid>" \
    -e WGMS_SESSION_ID="<open-session-uuid>" \
    -e WGMS_GUEST_ID="<synthetic-guest-uuid>" \
    -e WGMS_ACCESS_TOKEN="<short-lived-synthetic-token>" \
    infra/load/k6-workload.js
  ```

---

## 4. WG-S13-01 — Role-Based UAT Script (Synthetic / Approved Test Data Only)

| Role | Scenarios to Validate | Acceptance Evidence |
| --- | --- | --- |
| **Platform Admin** | Create/disable user, manage platform settings, view platform audit logs; confirm **zero access** to private wedding gifts (`D03`). | Recorded pass + screenshot/log (no PII). |
| **Wedding Owner** | Create wedding, configure currencies/cover photo, import guests (CSV preview + `PARTIAL_SUCCESS`), assign Collector/Reviewer/Viewer, open/close collection session, verify gifts, approve correction, export CSV/XLSX/PDF, archive & reopen with reason. | Exact KHR/USD totals match; audit trail complete. |
| **Event Admin** | Manage assigned wedding guests, invitations/staff RSVP, approve correction requested by another reviewer; confirm cross-event access denied. | `403`/`404` on foreign event UUIDs. |
| **Collector** | Fast mobile/desktop guest lookup, submit cash (`KHR` & `USD`) and physical gift (with & without estimate), retry interrupted submission with same key; confirm self-verification denied (`D08`). | Single pending receipt; self-review `403`. |
| **Viewer** | View authorized dashboard, guests, reports; confirm all write/export/admin controls are hidden in UI and denied (`403`) by server. | Read-only enforcement verified. |

---

## 5. WG-S13-04 — Dependency-Ordered Production Deployment Sequence

1. **Pre-flight:** Confirm Gate `G5` approved, production backup taken and verified, immutable release SHA and Docker digests recorded, and rollback owner on standby.
2. **Migrations (expand-only, one job per service using `*_migrator`):**
   `user` -> `auth` -> `event` -> `guest` -> `collection` -> `gift` -> `invitation` -> `notification` -> `file` -> `reporting` -> `audit`.
3. **Deploy consumers before producers (`AGENT.md` §17):**
   - Step A: `audit-service`, `reporting-service`, `notification-service`, `file-service` -> verify `/health/ready == 200`.
   - Step B: `user-service`, `auth-service` -> verify `/health/ready == 200` & JWKS reachable.
   - Step C: `event-service`, `guest-service`, `invitation-service`, `collection-service`, `gift-service` -> verify `/health/ready == 200`.
   - Step D: `gateway` -> verify `/health/ready == 200` and private `/metrics` returns `404` without `GATEWAY_MONITOR_TOKEN`.
   - Step E: `web` (Vercel) -> verify `/api/health/ready == 200` and security headers (CSP, `nosniff`, `DENY`).
4. **Stop immediately on any failed migration or health check.**

---

## 6. WG-S13-05 — Controlled Production Smoke & Financial Reconciliation

Using one controlled synthetic smoke wedding (never real guests):
- [ ] Sign in as Owner & Collector; confirm `HttpOnly` `__Secure-` cookie and zero tokens in browser storage.
- [ ] Create wedding, guest, open session; submit 1 `KHR` cash gift, 1 `USD` cash gift, and 1 physical gift.
- [ ] Confirm Collector self-verify is denied (`403`); Owner verifies gifts independently.
- [ ] Download CSV/XLSX/PDF report; confirm `RECONCILED` status, exact `KHR`/`USD` separation, zero pending/physical values in cash totals.
- [ ] Verify private file upload/signed download expiry & Resend test delivery (if enabled).
- [ ] Confirm Sentry/Umami/logs contain zero private names, amounts, or tokens; archive smoke wedding.

---

## 7. WG-S13-06 & WG-POST-01–05 — Support Handover & Maintenance Cadence

- **Daily:** Automated DB backup check + `backup-metrics.mjs` freshness verification; monitor alert channels.
- **Weekly:** Review RabbitMQ dead letters, outbox age, failed notification deliveries, and audit anomalies.
- **Monthly (`WG-POST-02`/`03`):** Run `pnpm audit`, review dependency updates (including dev `glob` tracking), review active platform/event role assignments, and check hosting spend against budget cap.
- **Quarterly / Pre-Major Wedding (`WG-POST-04`):** Repeat backup restore drill (`verify-s12-restore.mjs` / staging PITR), Ed25519 key rotation rehearsal, and paper-receipt contingency briefing.
