# WG-S10-07 local acceptance checks

Run from the repository root with the generated Prisma clients, project dependencies, a local Docker engine, the cached PostgreSQL 16 Alpine image used by [the fixture](../infra/postgres/disposable-postgres.mjs) and Chrome. The checks use synthetic accounts and separate disposable databases. They do not require production credentials. The Web build must be complete before Chrome starts.

```powershell
pnpm build
node apps/web/node_modules/jest/bin/jest.js --config jest.config.cjs --silent --no-color
$env:WGMS_TEST_CHROME = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
node infra/postgres/verify-s10-07.mjs
```

The [runner](../infra/postgres/verify-s10-07.mjs) reports a result per group, continues after failures and returns a nonzero exit code if any group fails. The storage preflight tests inject synthetic responses. They never invoke the live verification procedure.

## Local communications

After building, run `node --test infra/dev/services.test.mjs` to check the development launcher configuration against the Gateway, Invitation and Notification parsers. The launcher supplies private routes and local RabbitMQ access. It excludes live provider credentials. Run `node infra/postgres/verify-s10-04.mjs --communications` for the signed-in flow and `node infra/postgres/verify-s10-04.mjs --guest-mail` for isolated simulated delivery and signed callbacks. The acceptance runner includes all three checks.

## Demonstration map

Numbers refer to the FR and AC-M families in Task.md. These are representative flows. Individual scenario sign-off remains in the backlog.

| Modules | Local demonstration | Evidence source |
| --- | --- | --- |
| 01, 02, 21, 23 | Sign in, create accounts with defaults, assign event roles, deny another wedding and reject stale sessions | [Signed-in fixture](../infra/postgres/verify-s4-07.mjs), [settings checks](../infra/postgres/settings-fixture.mjs) |
| 03, 16, 22 | Dashboard calculations, scoped reports and private CSV, XLSX and PDF downloads | [Dashboard tests](../apps/web/src/lib/events/dashboard.spec.ts), [reports](../infra/postgres/verify-s8-04.mjs), [exports](../infra/postgres/verify-s10-03.mjs) |
| 04, 05, 19 | Wedding creation, cover versions, currency selection, account defaults and authorization | [Settings screens](../infra/postgres/verify-s10-05-browser.mjs), [gallery](../infra/postgres/verify-s10-03-photos.mjs) |
| 06, 07 | Guest categories, groups, filtered lists and cross-wedding isolation | [Guest checks](../infra/postgres/verify-s4-07.mjs) |
| 08, 09, 17 | Invitation delivery state, staff RSVP, inbox controls and synthetic email failures | [Communication checks](../infra/postgres/verify-s9-07.mjs), [mail](../infra/postgres/verify-s9-05.mjs) |
| 10, 11, 12, 13 | Gift submission, cash and physical gift validation, attachments and collection access | [Gift Web](../infra/postgres/verify-s5-06.mjs), [collection](../infra/postgres/verify-s6-05.mjs), [photos](../infra/postgres/verify-s10-03-photos.mjs) |
| 14, 15 | Verification permissions, decisions and gift history | [Verification](../infra/postgres/verify-s6-06.mjs), [history](../infra/postgres/verify-s7-06.mjs) |
| 18, 24 | Audit isolation, CSV receipts, sanitized failures, private counters, dependency timeout and recovery | [Audit checks](../infra/postgres/verify-s10-06.mjs), [health tests](../apps/audit-service/src/health/health.controller.spec.ts) |
| 20 | Invalid uploads leave no new records or objects. Expired links and revoked grants fail | [Upload checks](../infra/postgres/verify-s10-01.mjs), [lifecycle](../infra/postgres/verify-s10-02.mjs) |

## Event, Guest and settings audit delivery and recovery

After the workspace build, run `node infra/postgres/verify-s10-04.mjs --relays` separately. The [broker fixture](../infra/postgres/verify-event-guest-relays.mjs) requires the local Docker images `public.ecr.aws/docker/library/rabbitmq:3-alpine` and `public.ecr.aws/docker/library/postgres:16-alpine`. It uses disposable loopback containers and a unique queue. It never stops an existing broker.

The test checks automatic publication of wedding and guest creation, then stops RabbitMQ in its own container. Gateway accepts a currency change, a second guest, platform defaults, personal preferences and notification preferences. Repeating the notification request with the same key must leave one outbox event. All five writes must remain pending with retry evidence while Audit reports unavailable.

After broker recovery the test verifies publisher confirmation, Audit readiness, actor, resource, correlation and scope. It also checks the versions of the three settings changes outside wedding scope. Replaying all five messages must leave one Audit entry per source event. Platform administrators can see the three unscoped changes. Wedding owners cannot access platform logs or see those records in the wedding log. Another wedding's owner cannot read the first wedding's log.

## Review scope after the 2026-12-21 local run

All seven acceptance groups and the separate relay exercise passed. The [task ledger](Task.md) records the commands and build under WG-S10-07. The launcher check uses service configuration parsers. Browser flows use isolated services and synthetic users.

| Review area | Local evidence | Remaining review |
| --- | --- | --- |
| AC-M19 | Role checks, invalid settings, scoped changes and audit records | Product and QA review of settings workflows |
| AC-M20, AT-12, AT-13, AT-20 | Rejected uploads, link expiry, cross-wedding denial and export revocation with simulated storage | Private bucket and scanner verification when resumed |
| AC-M24, AT-21 | Audit export and metric redaction, readiness failures, broker outage and recovery | Staging alerts, recovery and external telemetry privacy |
| AC-M08, AC-M17 | Simulated provider outage, retry, duplicate signed callback, cancellation and recipient isolation | Owner-deferred sender, quota and approved delivery verification |

## G4 review record · 2026-12-21

**2026-12-22 update — conditional G4 approved for Sprint 11 testing only.** [PR #7 and both successful CI runs](WG-S10-review.md) establish the merged baseline at `1a33ac8`. Approval was given directly in the project conversation. GitHub listed zero submitted PR reviews. The five migrations were tested on disposable databases.

| Task | Finding | Evidence still needed |
| --- | --- | --- |
| WG-S10-03 | Local file lifecycle, negative upload cases and revoked export access passed. | Owner to resume isolated storage and scanner verification. QA to review AT-12, AT-13 and AT-20 with provider evidence. |
| WG-S10-04 | Local RabbitMQ recovery and Audit ingestion passed for event currency, platform defaults, personal preferences and notification preferences. | QA to review settings permissions and the delivery evidence. |
| WG-S10-05 | Browser tests exercise settings and role restrictions. | Product and QA to review the workflows against AC-M19. |
| WG-S10-06 | Four [Audit rules](../infra/monitoring/audit-alerts.yml) and five [operations rules](../infra/monitoring/operations-alerts.yml) are checked in. | Operations to verify the trusted backup feed, staging alerts, recovery and telemetry privacy. |
| WG-S10-07 | Nine local groups and separate five-message broker recovery passed. Representative flows cover 24 module families. | QA to reconcile the demonstration map with outstanding external checks and review the merged scope. |

### Monitoring findings

**Follow-up on WG-S10-06.** The findings below describe the initial review. [Design §13.3](Design.md#133-monitoring-and-recovery) now covers private reconciliation counters, a backup status adapter, five proposed alert rules and disabled Web telemetry. The acceptance runner adds two groups for Reporting metrics and backup status. The Web payload tests use mocked transports. Real backup feed wiring, alert evaluation, telemetry delivery and privacy verification remain open.

- FR-24-02 requires monitoring report freshness and backup status alongside queue, database and availability checks. The checked-in Audit rules do not cover those signals. Operations should identify any separately managed monitors and supply evidence of their behavior or arrange implementation.
- FR-24-03 and AT-21 require privacy controls for Sentry and Umami. A source search of `apps`, `packages` and `infra` found no matching integration. Confirm any externally managed configuration before adding dependencies. Local Audit CSV and metrics checks cover only those outputs. Verify synthetic private markers are absent from outbound error and analytics payloads as well as the receiving systems.

### Decision fields for WG-S10-08

On 2026-12-22 Dim Sareach, acting as Product Owner and QA reviewer, approved the proposed testing exception for `1a33ac8` with the instruction “Approve conditional G4 for Sprint 11 testing only”. WG-S10-07 evidence is accepted for entry to testing. Outstanding checks retain their existing completion criteria.

| Decision | State |
| --- | --- |
| Product scope and conditional decisions | Approved for testing. D11 retains staff-only RSVP. AT-11 remains deferred. |
| QA acceptance of candidate and residual risks | Conditional on the outstanding evidence below being reviewed before G5. |
| G4 and Sprint 11 entry | Sprint 11 testing may proceed. No authorization for later sprints or release. |

### Approved exception for testing only

Use isolated fixtures in Sprint 11. Keep live integrations disabled. The following evidence is required before WG-S12-08 (G5).

| Outstanding evidence | Risk while deferred | Owner |
| --- | --- | --- |
| Private storage and scanner, AC-M20 and AT-12/13/20 | Simulated storage cannot establish real object privacy, expiry or quarantine. | Product owner to arrange an isolated environment, QA to verify |
| Sender domain, quota and signed delivery, AC-M08/17 | Provider acceptance and delivery to an approved test mailbox remain unconfirmed. | Product owner and QA |
| Broker recovery, alerts, backup feed and telemetry, AC-M24 and AT-21 | Staging may miss failures or expose private fields in external telemetry. | Operations and QA |

Record blocked cases separately from passing tests. This decision authorizes no deployment, purchase, live mail or provider activation.

## External checks due before G5

- Follow [storage verification](WG-S10-03-storage-verification.md) when the owner resumes bucket and scanner setup. Confirm expiry, quarantine, private access and revocation using the isolated provider configuration.
- Repeat the local delivery and recovery checks in an approved staging environment with the deployment's broker permissions and monitoring. Use an isolated broker for outage exercises.
- Operations must review alert thresholds, routing and ownership in Design §13.3. Verify alert firing and recovery in staging and check analytics and error telemetry for synthetic private markers. Local counters do not establish external delivery or redaction.
- Product and QA review the deferred evidence before G5. No live credentials or private payloads belong in the evidence.
