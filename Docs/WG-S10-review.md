# feat(WG-S10-03–WG-S10-07) Integrate private files, settings, audit delivery and monitoring

**Merged implementation · 2026-12-22 · Conditional G4 approved for Sprint 11 testing only**

[PR #7](https://github.com/SareachGenZ/WSGM/pull/7) merged into `main` at [1a33ac8](https://github.com/SareachGenZ/WSGM/commit/1a33ac82f904ad768fff0a58ca65c7ccfb72d9ed). The merge tree matches the tested head `0423775`. Both [PR checks](https://github.com/SareachGenZ/WSGM/actions/runs/50952860285) and [main checks](https://github.com/SareachGenZ/WSGM/actions/runs/50956188580) passed. See the [G4 decision record](WG-S10-07-integration.md#decision-fields-for-wg-s10-08).

## Review scope

| Area | Changes and review focus |
| --- | --- |
| WG-S10-03 | Wedding images, gift attachments and private report exports. Verify event and owner binding, fresh permissions, expiration, cleanup and failed uploads. |
| WG-S10-04 and WG-S10-05 | Platform defaults, wedding currency controls, personal and notification preferences, and role-aware Web screens. Review version conflicts, policy limits and service enforcement. |
| WG-S10-06 | Scoped audit CSV, access receipts, private metrics, backup status adapter, alert rules and disabled Web telemetry. Check redaction and monitor credentials. |
| WG-S10-07 | Event and Guest relays, local communications configuration, opt-in guest email and acceptance fixtures. Check actor revocation, retry leases, replay and cancellation. D11 keeps RSVP staff-managed. |

The merge includes source files, migrations, tests, monitoring rules, the root Jest configuration and documentation. The optional editor watch settings in `.vscode/settings.json` remain local. The lockfile adds only existing workspace Observability links for Event and Guest.

## Merged changes

`feat: integrate private files, settings and audit delivery (WG-S10-03 through WG-S10-07)`

The initial commit `b23a138` changed 140 files. Follow-up `0423775` updated the evidence and allowed 30 seconds for the real Argon2 rotation and rehash test. The merged diff from `f997244` covers 141 files, including five migrations.

## Dependency review · 2026-12-21

The [moderate glob advisory](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) concerns absolute ignore patterns when a working directory or root contains braces. The affected range includes the locked `glob@7.2.3`. The advisory identifies 14.0.6 as the fix and reports testing on 14.0.4. Reproduction on 7.2.3 is unconfirmed.

The lockfile paths lead through Jest 29.7.0 reporters, configuration, runtime and coverage tooling (`test-exclude@6.0.0`). The production dependency tree contains no glob path. No direct import was found in application, package or infrastructure sources. The current checkout path contains no braces. Keep test workspaces free of braces and avoid relying on test ignore patterns to protect private files. Track a compatible tooling upgrade with the technical reviewer. Forcing a major-version override across these consumers needs compatibility testing. The advisory remains open for development dependencies.

## Database and rollout

Apply each migration with its own migrator before deploying dependent code. All five histories applied in disposable PostgreSQL 16 and matched their Prisma models. Review SQL constraints and grants separately because Prisma comparisons do not cover all database policies.

| Service | Migration | Reviewer check |
| --- | --- | --- |
| File | `20261220010000_generated_reports` | Existing rows default to ordinary files. The replacement media constraint restricts generated formats to expiring report objects. |
| Reporting | `20261220010000_private_exports` | Nullable file reference preserves earlier jobs. Linked jobs require an expiry and permitted state. |
| User | `20261221010000_platform_settings` | Singleton defaults and column-level updates for the runtime role. |
| Notification | `20261221010000_preference_outbox` | Unique event IDs and indexed pending delivery. |
| Invitation | `20261221020000_guest_email_dispatch` | Legacy attempts have no dispatch deadline. Review lease and retry bounds. |

Before deployment, verify backups, review table locks on representative data and confirm migration compatibility. Start Audit and other consumers before publishers. Check unpublished rows before enabling relays. Keep guest delivery, telemetry and provider-backed paths disabled until approved. For rollback, pause affected producers and workers, retain outbox and audit history, and revert only compatible application versions. Preserve access to existing file-backed exports or use a forward fix. Avoid destructive schema rollback.

## Evidence and open decisions

- [Task ledger](Task.md) records the build, workspace tests, five migrations and [local acceptance runs](WG-S10-07-integration.md). Nine groups passed, plus the separate five-message RabbitMQ outage and replay scenario.
- Review the [storage procedure](WG-S10-03-storage-verification.md) and [monitoring plan](Design.md#133-monitoring-and-recovery). Live bucket, scanner and email checks remain deferred. Operations still needs to validate backup status input, alert routing, staging broker recovery and telemetry privacy.
- Workspace type checking, lint and tests passed. Gitleaks reported no leaks in the combined changed-file contents or the 46 commits reachable from HEAD.
- The local high-severity dependency check passed with one moderate [glob advisory](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g). Track remediation through the packages that depend on it. No package overrides were applied.
- Windows checkout formatting passed with automatic line-ending detection. Linux CI passed the standard format check, frozen install and history scan.
- Product and QA approved Sprint 11 testing only. Deferred checks remain mandatory before G5. Deployment remains unauthorized.
