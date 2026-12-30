# Sprint 11 browser coverage and accessibility handoff

Updated 2026-12-29 against [D13 and NFR-06/07](PRD.md) and the [Sprint 11 backlog](Task.md). WG-S11-04 remains open. This checklist prepares WG-S11-05, which depends on WG-S11-04. No screen-reader or WCAG acceptance is recorded here.

## Browser evidence

The [Playwright matrix](../infra/postgres/verify-s11-matrix.mjs) exercises sign-in, wedding switching during a delayed search, gift retry after a lost response, independent verification, corrections, filtered CSV downloads, draft invitations and staff RSVP. Use the commands and results in WG-S11-04. Email stays disabled and Reporting uses direct outbox replay.

| D13 target | Evidence available | Remaining checks |
| --- | --- | --- |
| Desktop Chrome | Windows 159.0.8154.113 and Chrome for Testing 158.0.8127.107 | Confirm the required majors at review time and rerun on the release candidate |
| Desktop Edge | Windows 159.0.4402.78 and 158.0.4370.61 | Confirm the required majors at review time and rerun on the release candidate |
| Safari on macOS | Windows WebKit 26.0 provides supplementary engine coverage | Run both required Safari majors on macOS |
| iOS Safari | Touch emulation only | Test on iOS, including native selection, keyboard, scrolling and CSV download |
| Android Chrome | Touch emulation only | Test on Android, including guest search, interrupted submission, retry and CSV download |

The 2026-12-24 desktop and phone-width run passed 36/36 checks. A separate portrait tablet run passed 18/18 checks at 768×1024, including touch input on sign-in. Both used Chrome, Edge and WebKit on Windows.

The provisional D13 baseline calls for the latest two major versions of each target. Record actual browser and OS versions at execution. Report results per workflow and configuration. A matching viewport alone cannot establish device compatibility.

On 2026-12-29 Chrome and Edge 158 and 159 each passed all six workflows at 1280×900, 390×844 and 768×1024 on Web build `h2e1FfNPIk-qJ7-UxJ2IS` (18/18 per browser version, 72/72 total). The two smaller viewports used touch emulation on Windows. December 24 results are separate.

## Native browser test procedure

Repeat on each required macOS Safari, iOS Safari and Android Chrome major. Use an approved private test environment with synthetic accounts, two weddings with distinct guests, an open collection session and email disabled. Start each run with no verified USD gifts in wedding A. The local Playwright runner binds to loopback and cannot directly serve a separate phone.

| Step | Action | Expected result |
| --- | --- | --- |
| 1 | As owner, submit an empty sign-in form, then sign in. Delay a guest search response for A, switch to B and open Guests before releasing the response. | Validation is readable. Only B’s guests appear, even briefly after the late response arrives. |
| 2 | As collector in A, save USD 37.25. Use a test fixture to discard the first acknowledgement after the server confirms creation. Choose **Retry same gift**. | The uncertain-save warning gives way to one pending receipt. Confirm the same reference and a single gift record. |
| 3 | As owner, verify that receipt. Wait for reporting to catch up, filter for verified gifts and open the downloaded CSV. | One verified USD cash gift totals 37.25. Pending gifts are excluded. |
| 4 | Request a correction. Try invalid precision first, then submit USD 38.50 with a reason. | Invalid input creates no request. The valid request stays pending, the original amount remains effective and the requester cannot approve it. |
| 5 | As a separate reviewer, approve the request. Refresh reporting and download the filtered CSV again. | One verified USD cash gift totals 38.50. The original amount remains in history. |
| 6 | As owner, create a draft invitation, dismiss its preview, save an attending RSVP with one companion and open response history. | The invitation stays a draft. Two attendees and one response history entry appear. |

Record the build, device, OS, browser version, reviewer and result per step. Check native input, scrolling and downloaded files on the device. Mark a step blocked if the fixture cannot reproduce the delayed response or lost acknowledgement. An ordinary offline submission cannot confirm retry after a committed save. Keep private data and receipt references out of the evidence.

## Accessibility review checklist

Use separate synthetic owner, collector and reviewer accounts and two weddings. First run keyboard-only with Tab, Shift+Tab, Enter, Space and arrow keys. Then repeat with a screen reader, recording the actual browser, operating system, assistive technology and versions. Windows Narrator with Edge is a local candidate. Include device screen readers when the corresponding targets are available.

| Workflow | What the reviewer should verify |
| --- | --- |
| Sign-in and settings | Submit empty fields. Check that the error is announced and the affected fields are identifiable. Check the password visibility control and saved preference feedback. |
| Wedding switch and directory | Start a search, switch weddings and open Guests. Check the new wedding name, focus order, results and absence of previous-wedding guest announcements. |
| Gift entry and retry | Check guest, session, amount and currency labels. Confirm the uncertain-save warning identifies the retry action. Verify the successful receipt is announced once. |
| Verification and correction | Find a pending gift by reference. Distinguish original and proposed amounts without color. Check that invalid precision is announced, the reason is readable and the independent review result is discoverable. |
| Reports | Navigate filters, table headers, rows and currency totals. Check the stale warning, unavailable export state, refresh and download feedback. |
| Invitations and RSVP | Create a draft. Locate the reference and text alternative to the QR code, dismiss it and check focus continuity. Confirm the response, companions, attendee count and history are announced. |

For every workflow check visible, unobscured focus in both directions, keyboard traps, text and control contrast in both themes, zoom and reflow, and error recovery without relying on color. Record tested foreground/background pairs, measured ratios and the applicable WCAG 2.2 AA criterion. The [keyboard helper](../infra/postgres/keyboard-fixture.mjs) checks selected labels and focus styling. It cannot confirm audible output, actual contrast or whether a focused control is obscured.

Record each observation with the build, role, browser/device, viewport and zoom, input method, expected and observed behavior, result, reviewer and defect or retest reference. Use synthetic evidence and omit credentials, invitation references, private URLs and personal data.

## Automated WCAG 2.2 AA audit — 2026-12-30

Executed [`node infra/postgres/verify-s11-01.mjs --a11y`](../infra/postgres/verify-s11-a11y.mjs) with `WGMS_A11Y_STRICT=1` on Windows Chrome against disposable PostgreSQL 16 and the local production Web build across 11 routes (`/login`, `/forgot-password`, `/dashboard`, `/events`, `/events/[id]`, `/events/[id]/guests`, `/events/[id]/invitations`, `/events/[id]/collection`, `/events/[id]/verification`, `/events/[id]/reports`, `/settings`) in both Light and Dark themes at 1280×900 desktop and 390×844 mobile (44 checks total).

Initial audit caught 105 contrast failures (traced to light `--wgms-primary`, light/dark `--wgms-primary-start`, light `.dash-pill.is-emerald`, and `#dc2626` required markers) and 36 interactive links below 24×24 CSS px. After updating theme tokens in [globals.css](../apps/web/src/app/globals.css), [dashboard.css](../apps/web/src/app/(protected)/dashboard/dashboard.css), [login-form.tsx](../apps/web/src/components/auth/login-form.tsx), and [recovery-form.tsx](../apps/web/src/components/auth/recovery-form.tsx), the strict rerun passed all 44 checks (`landmarks=0 headingSkips=0 missingNames=0 contrastFailures=0 smallTargets=0 overflows=0`, exit 0).

| Theme | Foreground | Background | Measured ratio | WCAG 2.2 AA criterion | Sample context |
| --- | --- | --- | --- | --- | --- |
| Light | `#46172d` | `#fcebf2` | `12.88:1` | 1.4.3 Contrast (Minimum) | Surface body text (`/login`, cards) |
| Light | `#46172d` | `#f8dde9` | `11.62:1` | 1.4.3 Contrast (Minimum) | Canvas headings (`/forgot-password`) |
| Light | `#80405e` | `#fcebf2` | `6.51:1` | 1.4.3 Contrast (Minimum) | Muted helper copy on surface |
| Light | `#9d1f55` | `#fcebf2` | `6.63:1` | 1.4.3 Contrast (Minimum) | Primary links (`Forgot your password?`) |
| Light | `#9d1f55` | `#f6c9dc` | `5.18:1` | 1.4.3 Contrast (Minimum) | Active navigation item / pills |
| Light | `#ffffff` | `#a6225c` | `6.99:1` | 1.4.3 Contrast (Minimum) | Primary action buttons |
| Light | `#b91c1c` | `#fcebf2` | `5.64:1` | 1.4.3 Contrast (Minimum) | Required field indicators / alerts |
| Dark | `#ffe8f3` | `#2b1322` | `14.84:1` | 1.4.3 Contrast (Minimum) | Canvas text |
| Dark | `#ffe8f3` | `#3a1a2f` | `13.22:1` | 1.4.3 Contrast (Minimum) | Surface text |
| Dark | `#eeb6d2` | `#2b1322` | `10.06:1` | 1.4.3 Contrast (Minimum) | Muted copy on canvas |
| Dark | `#eeb6d2` | `#3a1a2f` | `8.96:1` | 1.4.3 Contrast (Minimum) | Muted copy on surface |
| Dark | `#ffffff` | `#b42364` | `6.24:1` | 1.4.3 Contrast (Minimum) | Primary action buttons |

Automated checks do not establish audible screen-reader announcements, gradient/image text contrast, or 200% zoom legibility. Manual Windows Narrator + Edge review and QA sign-off remain required before marking WG-S11-05 Done.
