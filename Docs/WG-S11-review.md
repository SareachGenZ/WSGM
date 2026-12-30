# WG-S11-07 — Sprint 11 Release Candidate, Test Register & Security Review

**Date:** 2026-12-30
**Base commit:** `main` at `1a33ac8` ([PR #7](https://github.com/SareachGenZ/WSGM/pull/7))
**Working branch:** `feature/WG-S11-01-keyboard-corrections` (uncommitted working tree; immutable release-candidate SHA and CI build artifact IDs remain **TBD** until clean branch commit and hosted CI run)
**Gate posture:** Sprint 11 testing authorized under conditional `G4` (`WG-S10-08`, 2026-12-22). Full `G4` and `G5` remain **OPEN**. No staging deployment, provider spend, or production activation is authorized by this document.
**Schema & dependency impact:** Zero database migrations and zero package/lockfile dependency changes added in Sprint 11.

---

## 1. Sprint 11 Task & Verification Summary

| Task | Scope | Verified local evidence (2026-12-22 – 2026-12-30) | Open items before Done / G5 |
| --- | --- | --- | --- |
| **WG-S11-01** | `AC-M01–24`, `AT-01–22` | Local passes on disposable PostgreSQL 16 across `verify-s11-01.mjs` default batches, `--sessions`, `--keyboard` (Chrome & Edge), `--account` (Chrome & Edge, including invitation `Dismiss` focus fix), `--archive`, `--reports`, `--csv`, `--revocation`, `--privacy`, and `verify-s10-03.mjs`. `AT-11` excluded by `D11` (staff-only RSVP); `AT-17` belongs to `WG-S12-04`. | Production archive readiness & downstream Audit delivery (`AT-14`), live storage/scanner/email/telemetry checks, and Product/QA sign-off. |
| **WG-S11-02** | Real PostgreSQL concurrency, rollback & replay | `verify-s11-01.mjs --concurrency` exited `0` on disposable PostgreSQL 16 + local RabbitMQ 3 (forced outbox failure rollback, concurrent matching/conflicting idempotency retries, competing reviews, self-review denial, correction rollback, projection failure rollback & out-of-order version guard). | Staging broker recovery under `S12` and QA review. |
| **WG-S11-03** | Security tests, rate limits, OWASP ZAP, scans | Added perimeter sliding-window auth rate limiting in `apps/gateway` (`FR-01-15`, `FR-23-01`; 25/25 Gateway Jest tests + `verify-s11-01.mjs --rate-limit` 6/6 live Postgres checks). Ran OWASP ZAP baseline (`ghcr.io/zaproxy/zaproxy:stable`, `sha256:d0fa70b1d435b883ed66ab97f8b50a5406dc75e9fbaeef80a8884293c8f9437c`) against unauthenticated Web, authenticated Web, and Gateway; fixed missing headers (`next.config.ts`, `gateway.ts`). Post-hardening ZAP: **0 High** across all targets; Gateway **0 High / 0 Medium / 0 Low** (`PASS: 67`). `pnpm audit --audit-level high` exited `0`. | Staging ZAP scan, multi-replica rate-limit policy sign-off, nonce-based CSP evaluation (`10055`), and Security reviewer sign-off. |
| **WG-S11-04** | Playwright desktop/tablet/mobile matrix | 72/72 checks passed on Windows Chrome 158/159 and Edge 158/159 at `1280×900`, `768×1024`, and `390×844` (emulated touch), plus supplementary Windows WebKit 26.0 coverage on 2026-12-24. See [WG-S11-browser-accessibility.md](WG-S11-browser-accessibility.md). | Native macOS Safari, iOS Safari, Android Chrome runs on physical/remote devices (`D13`), and QA review. |
| **WG-S11-05** | WCAG 2.2 AA contrast, focus, keyboard & screen reader | Added `verify-s11-01.mjs --a11y`. Fixed 105 contrast failures (4 theme tokens) and 36 sub-24px links. Strict rerun (`WGMS_A11Y_STRICT=1`) exited `0` across 44 checks (11 routes × Light/Dark × 1280/390px): `landmarks=0 headingSkips=0 missingNames=0 contrastFailures=0 smallTargets=0 overflows=0`. Measured ratios (`5.18:1`–`14.84:1`) recorded in [WG-S11-browser-accessibility.md](WG-S11-browser-accessibility.md#automated-wcag-22-aa-audit--2026-12-30). | Manual screen-reader review (Windows Narrator + Edge), 200% zoom check, `WG-S11-04` native device dependency, and QA review. |
| **WG-S11-06** | Defect triage & full regression reruns | Fixed 4 defects (invitation `Dismiss` focus, Gateway auth rate limiting, ZAP security headers, WCAG contrast/target sizes). Full workspace `typecheck` (19 workspaces), `lint` (0 errors; 1 pre-existing Audit `no-console` warning), root Jest (**77/77 suites, 426/426 tests**), `--rate-limit`, `--sessions`, `--keyboard`, `--account`, `--privacy`, and strict `--a11y` all exited `0`. | Clean branch separation/commit decision and final QA regression sign-off. |
| **WG-S11-07** | Release candidate & security review | Consolidated test register, 12-row threat-model review, dependency/secret scan evidence, and working-tree hygiene breakdown in this document. | Commit & CI build to produce immutable SHA / Docker artifact IDs, and formal Technical/Security review sign-off. |

---

## 2. Acceptance (`AT-01`–`AT-22`) & NFR (`NFR-01`–`NFR-12`) Rollup

- **Accepted locally (6):** `AT-02`, `AT-03`, `AT-07`, `AT-08`, `AT-09`, `AT-18`.
- **Local pass, QA review or live-provider confirmation pending (14):** `AT-01`, `AT-04`, `AT-05`, `AT-06`, `AT-10`, `AT-12` (live GCS), `AT-13` (live GCS), `AT-14` (production closure & Audit relay), `AT-15`, `AT-16`, `AT-19` (manual Narrator + native devices), `AT-20` (live GCS/scanner), `AT-21` (live external telemetry), `AT-22`.
- **Not applicable by approved decision (1):** `AT-11` (external self-service RSVP deferred under `D11`; staff boundary verified).
- **Scheduled in Sprint 12 (1):** `AT-17` (coordinated backup/restore & measured RPO/RTO under `WG-S12-04`).
- **NFR posture:** Local evidence exists for `NFR-01` (isolation/RBAC/rate-limit/ZAP), `NFR-02` (exact decimal ledger & concurrency), `NFR-06` (WCAG 2.2 AA automated + keyboard; screen reader pending), `NFR-07` (Windows Chrome/Edge 158–159; native Safari/mobile pending), `NFR-08` (strict TS, lint, 426 Jest tests), and `NFR-10` (local redaction/privacy; external providers pending). Staging/production assessment under `S12` is required for `NFR-03` (k6 latency), `NFR-04` (resilience/outage drill), `NFR-05` (RPO/RTO backup restore), `NFR-09` (scalability), `NFR-11` (live alerts/telemetry), and `NFR-12` (staging/prod deployment safety).

---

## 3. Threat Model Review (`Design.md` §11)

| # | Threat (`Design.md` §11) | Implemented Controls | Sprint 11 Verification Evidence | Residual Risk / Follow-up |
| --- | --- | --- | --- | --- |
| 1 | **Cross-event IDOR** | Route-derived event scope, fail-closed `@wgms/authz`, composite event-scoped queries/keys, concealed `404`/`403` on foreign UUIDs. | `AT-01` across Gateway, Web, Guest, Gift, File, Reporting, Audit (`verify-s5-06`, `verify-s4-07`, `verify-s10-03`, `verify-s10-06`, `authz.spec.ts`). | Re-verify in staging smoke checks (`S12`). |
| 2 | **Privilege escalation** | Current permission checks per request (`0s` revocation via `D04`), delegation bounds, role-filtered UI backed by server enforcement. | `rbac.service.spec.ts`, `gateway-proxy.spec.ts`, `verify-s11-revocation.mjs` (18/18 denials after role revocation), `verify-s10-05-browser.mjs`. | Independent second security reviewer recommended before `G6` (`Plan.md` §3 governance note). |
| 3 | **Session / token theft** | Opaque `HttpOnly` `SameSite=Lax` BFF cookie (`ADR-002`), server-only token store, EdDSA JWKS, atomic refresh rotation with family revocation, strict same-origin CSRF checks. | `token-session.service.spec.ts`, `bff-auth.spec.ts`, `verify-s11-sessions.mjs` (`AT-15` immediate 401/307 after account deactivation). | Confirm HTTPS `__Secure-` cookie & shared Redis KV in staging (`S12`). |
| 4 | **Credential attacks** | Argon2id (`64 MiB`, `t=3`, `p=1`), single-use hashed action tokens, generic enumeration-safe responses, admin/invite-only registration (`D03`), Gateway sliding-window rate limiter (`10/acct`, `30/IP`, `60/session` per `60s`, `TRUST_PROXY_HEADERS=false`). | `credential.service.spec.ts`, `account-lifecycle.service.spec.ts`, `auth-rate-limiter.spec.ts`, `verify-s11-01.mjs --rate-limit` (6/6 live Postgres checks including `X-Forwarded-For` anti-spoofing and Web BFF fail-closed 429). | Confirm multi-replica rate-limit coordination (Cloudflare WAF / Redis) and final thresholds in `S12`. |
| 5 | **Injection / XSS** | Strict Zod DTO allowlists, parameterized Prisma queries, React escaping, global Web CSP + `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, COOP/CORP/COEP, Gateway `x-powered-by` disabled. | `validation.spec.ts`, `gateway.spec.ts`, post-hardening OWASP ZAP baseline (**0 High** across all targets; Gateway **0 High / 0 Medium / 0 Low**). | ZAP `10055` (`script-src/style-src unsafe-inline`) tracked for nonce-based CSP evaluation in `S12`; ZAP `10202` verified false positive (Next.js Server Actions + `assertSameOriginMutation()`). |
| 6 | **Duplicate or altered gifts** | Gift-owned transactional idempotency keys + canonical payload hash, `expectedVersion` optimistic concurrency, immutable `GiftRevision` history, independent review (`D08`), reconciled snapshots. | `verify-s11-01.mjs --concurrency`, `verify-s5-08.mjs`, `verify-s5-04.mjs`, `verify-s11-reports.mjs`, Playwright retry & correction checks. | Re-test under staging k6 contention in `S12`. |
| 7 | **Malicious upload** | Private GCS object keys, `10 MB` cap, `JPEG/PNG/WEBP/PDF` allowlist (`D12`), content/size/generation verification, quarantine before release. | `storage.spec.ts`, `lifecycle.spec.ts`, `verify-s10-01.mjs`, `verify-s10-03-browser.mjs` (`AT-20`), `verify-s10-03-gcs.test.mjs`. | **Blocked before G5:** live private GCS bucket, IAM signer, CORS, and malware scanner verification (deferred by owner in `WG-S10-03`). |
| 8 | **Export leakage** | Fresh authorization on every download, short-lived tickets, `7-day` artifact expiry (`D12`), `no-store` headers, spreadsheet formula neutralization (`=`, `+`, `-`, `@`). | `verify-s11-csv.mjs` (`AT-10`), `verify-s11-revocation.mjs` (`AT-13`), `verify-s10-02.mjs` (`AT-12`), `export-formats.spec.ts`. | Live private GCS export round-trip required before `G5`. |
| 9 | **Sensitive telemetry** | Log/error redaction, scrubbed Sentry/Umami adapters disabled by default, zero guest names/amounts/tokens in errors or metrics. | `verify-s11-privacy.mjs` (`AT-21` across 9 process streams), `telemetry.spec.ts`, `observability.spec.ts`, `report-metrics.spec.ts`. | Live Sentry & Umami payload redaction verification required in staging before `G5`. |
| 10 | **Service impersonation** | `INTERNAL_SERVICE_TOKEN` bearer checks on internal routes, stripped spoofed `x-actor-*` headers at Gateway, internal paths blocked at Gateway perimeter (`404`). | `gateway-proxy.spec.ts`, `verify-s4-07.mjs`, `verify-s10-01.mjs`. | Confirm Railway private networking & non-public internal origins in staging (`S12`). |
| 11 | **Dependency compromise** | Frozen lockfile, zero Sprint 11 dependency additions, vulnerability & secret scans. | `pnpm.cmd audit --audit-level high` exited `0` (0 high/critical; 1 moderate dev-only `glob` advisory `GHSA-c6wh-w8c3-cv3g`, absent from prod tree). Offline secret scan verified on Sprint 11 diff. | Track Jest/coverage upstream upgrade for dev `glob`; run full CI frozen install + Gitleaks on final commit. |
| 12 | **Resource exhaustion** | Bounded pagination, `2mb` JSON body limit, upstream fetch timeouts, bounded Gateway auth rate-limit buckets (`maxBuckets=10000`), bounded retry/outbox leases. | `auth-rate-limiter.spec.ts`, `verify-s11-rate-limit.mjs`, `delivery.spec.ts`. | Load/backpressure verification under k6 target workload (`<= 5,000` guests, `<= 20` concurrent staff per `D13`) in `S12`. |

---

## 4. Working Tree Hygiene & Commit Readiness

Before committing to produce an immutable release-candidate SHA for CI:

1. **Group A — Scoped Sprint 11 work (ready to commit):** `.env.example`, `Docs/{Plan,Task,WG-S10-*,WG-S11-*}.md`, `apps/gateway/src/{config/env.ts,gateway.ts,gateway.spec.ts,proxy/auth-rate-limiter*,proxy/gateway-proxy.service.ts}`, `apps/web/next.config.ts`, `apps/web/src/lib/telemetry.spec.ts`, `infra/postgres/*`, and targeted focus/contrast/target fixes in `invitations.tsx`, `globals.css`, `dashboard.css`, `login-form.tsx`, `recovery-form.tsx`.
2. **Group B — Unrecorded UI redesign (owner decision needed):** Dashboard, app-shell, login visual redesign, `packages/ui` additions, and `apps/gift-service` dashboard-link updates. Passes `typecheck`, `lint`, Jest, and strict WCAG audit, but lacks a task ID / review record in `Docs/Task.md`.
3. **Group C — Excluded local/third-party artifacts (do NOT commit):** `dropx-admin-v1.0.0/` (unapproved third-party admin template) and `.vscode/`.

---

## 5. Mandatory Blockers Remaining Before Gate G5

1. **Deferred conditional G4 checks (`WG-S10-08`):** Live private GCS bucket/IAM/CORS/scanner verification (`WG-S10-03`), live Resend verified sender/delivery checks, staging RabbitMQ outage/replay verification, alert routing & firing/recovery tests, trusted backup status feed, and live Sentry/Umami telemetry redaction verification.
2. **Sprint 11 open items:** Native macOS Safari / iOS Safari / Android Chrome runs (`WG-S11-04`), manual Windows Narrator + Edge screen-reader & 200% zoom verification (`WG-S11-05`), clean commit + hosted CI run for immutable release-candidate artifact IDs (`WG-S11-07`), and QA/Security sign-off.
3. **Sprint 12 prerequisites:** Staging provisioning (`WG-S12-01`), k6 workload/latency profiling (`WG-S12-03`), coordinated backup/restore drill against `RPO 24h / RTO 4h` (`WG-S12-04`), venue-outage manual reconciliation rehearsal (`WG-S12-05`), and migration rollback/forward-recovery rehearsal (`WG-S12-06`).
