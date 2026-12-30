import http from "k6/http";
import { check, sleep } from "k6";
import { Trend, Rate } from "k6/metrics";

/**
 * WGMS Staging k6 Workload (WG-S12-03, D13 provisional baseline: <= 5,000 guests, <= 20 concurrent staff).
 *
 * SAFETY: Never run against production without explicit change approval (AGENT.md §16).
 * Required environment variables (synthetic staging accounts only):
 *   WGMS_LOAD_TARGET     Base Gateway URL, e.g. https://staging-api.example.test
 *   WGMS_EVENT_ID        Synthetic staging wedding UUID
 *   WGMS_SESSION_ID      Open collection session UUID
 *   WGMS_GUEST_ID        Synthetic guest UUID in WGMS_EVENT_ID
 *   WGMS_ACCESS_TOKEN    Short-lived Bearer access token for a synthetic collector/staff account
 */
const TARGET = __ENV.WGMS_LOAD_TARGET;
const EVENT_ID = __ENV.WGMS_EVENT_ID;
const SESSION_ID = __ENV.WGMS_SESSION_ID;
const GUEST_ID = __ENV.WGMS_GUEST_ID;
const ACCESS_TOKEN = __ENV.WGMS_ACCESS_TOKEN;

if (!TARGET || !EVENT_ID || !SESSION_ID || !GUEST_ID || !ACCESS_TOKEN) {
  throw new Error(
    "Missing required staging env vars: WGMS_LOAD_TARGET, WGMS_EVENT_ID, WGMS_SESSION_ID, WGMS_GUEST_ID, WGMS_ACCESS_TOKEN",
  );
}

const ordinaryReadDuration = new Trend("wgms_ordinary_read_ms", true);
const giftSubmissionDuration = new Trend("wgms_gift_submission_ms", true);
const workflowFailureRate = new Rate("wgms_workflow_failures");

export const options = {
  scenarios: {
    staff_reads: {
      executor: "ramping-vus",
      exec: "ordinaryReads",
      startVUs: 2,
      stages: [
        { duration: "30s", target: 12 },
        { duration: "2m", target: 12 },
        { duration: "30s", target: 0 },
      ],
    },
    staff_collection: {
      executor: "ramping-vus",
      exec: "giftSubmissions",
      startVUs: 1,
      stages: [
        { duration: "30s", target: 8 },
        { duration: "2m", target: 8 },
        { duration: "30s", target: 0 },
      ],
    },
  },
  thresholds: {
    // Proposed NFR-03 targets (formal stakeholder sign-off tracked in WG-S12-01)
    wgms_ordinary_read_ms: ["p(95)<500"],
    wgms_gift_submission_ms: ["p(95)<1000"],
    wgms_workflow_failures: ["rate<0.01"],
  },
};

function authHeaders(extra = {}) {
  return {
    authorization: `Bearer ${ACCESS_TOKEN}`,
    accept: "application/json",
    ...extra,
  };
}

function deterministicUuid(vu, iter) {
  const a = String(vu).padStart(8, "0").slice(-8);
  const b = String(iter).padStart(12, "0").slice(-12);
  return `${a}-5120-4000-8000-${b}`;
}

export function ordinaryReads() {
  const guestRes = http.get(`${TARGET}/api/v1/events/${EVENT_ID}/guests?limit=25`, {
    headers: authHeaders(),
    tags: { endpoint: "guests_list" },
  });
  ordinaryReadDuration.add(guestRes.timings.duration);
  const guestOk = check(guestRes, { "guests list 200": (r) => r.status === 200 });

  const giftsRes = http.get(`${TARGET}/api/v1/events/${EVENT_ID}/gifts?limit=25`, {
    headers: authHeaders(),
    tags: { endpoint: "gifts_list" },
  });
  ordinaryReadDuration.add(giftsRes.timings.duration);
  const giftsOk = check(giftsRes, { "gifts list 200": (r) => r.status === 200 });

  workflowFailureRate.add(!(guestOk && giftsOk));
  sleep(1);
}

export function giftSubmissions() {
  const key = deterministicUuid(__VU, __ITER);
  const isKhr = __ITER % 2 === 0;
  const payload = JSON.stringify(
    isKhr
      ? {
          guestId: GUEST_ID,
          sessionId: SESSION_ID,
          type: "CASH",
          currency: "KHR",
          amount: "40000",
          collectedAt: new Date().toISOString(),
        }
      : {
          guestId: GUEST_ID,
          sessionId: SESSION_ID,
          type: "CASH",
          currency: "USD",
          amount: "25.00",
          collectedAt: new Date().toISOString(),
        },
  );

  const res = http.post(`${TARGET}/api/v1/events/${EVENT_ID}/gifts`, payload, {
    headers: authHeaders({
      "content-type": "application/json",
      "idempotency-key": key,
    }),
    tags: { endpoint: "gift_submit" },
  });
  giftSubmissionDuration.add(res.timings.duration);
  const ok = check(res, {
    "gift submit 201 or idempotent 200": (r) => r.status === 201 || r.status === 200,
  });
  workflowFailureRate.add(!ok);
  sleep(1.5);
}
