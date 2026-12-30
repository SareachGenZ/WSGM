"use client";
import Image from "next/image";
import { StatValue } from "./stat-value";
import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useEventContext } from "@/components/events/query-boundary";
import { DateField } from "@/components/date-field";
import { dashboardQuery, read, eventKey, ReadError } from "@/lib/events/queries";
import { labels } from "@/lib/events/model";
import {
  series,
  collectionDates,
  dashboardLink,
  type CollectionDates,
  type Unit,
  type Gifts,
  type WeddingChoice,
} from "@/lib/events/dashboard";

function Failure({ error, retry }: { error: unknown; retry: () => void }) {
  const denied = error instanceof ReadError && [403, 404].includes(error.status);
  return (
    <div className="dash-alert" role="alert">
      <p>
        {denied
          ? "You don’t have dashboard access for this wedding."
          : "Dashboard data is unavailable."}
      </p>
      <button type="button" onClick={retry}>
        Retry
      </button>
    </div>
  );
}

export function Dashboard() {
  const { scope } = useEventContext();
  const [selected, select] = useState("");
  const weddings = useQuery({
    queryKey: eventKey(scope, "overview"),
    gcTime: 0,
    queryFn: ({ signal }) => read<WeddingChoice[]>(scope.partition, "overview", signal),
  });
  const items = weddings.data ?? [];
  const current = selected ? items.find((w) => w.id === selected) : items[0];
  const upcomingCount = items.filter((w) => w.status === "UPCOMING").length;

  return (
    <div className="dash wgms-anim-rise">
      {/* DropX-inspired PageHeader */}
      <header className="dash-page-header">
        <div>
          <h1>Dashboard</h1>
          {weddings.isSuccess ? (
            <p className="dash-subtitle">
              <Link href="/events">
                {items.length} wedding{items.length === 1 ? "" : "s"}
              </Link>{" "}
              · <Link href="/events?status=UPCOMING">{upcomingCount} upcoming</Link>
            </p>
          ) : (
            <p className="dash-subtitle">Private wedding gift overview and verified totals</p>
          )}
        </div>
        {weddings.isSuccess && items.length > 0 && (
          <label className="dash-select-label">
            <span>Wedding overview</span>
            <select value={current?.id ?? ""} onChange={(e) => select(e.target.value)}>
              {!current && (
                <option value="" disabled>
                  Choose a wedding
                </option>
              )}
              {items.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.title} · {labels[w.status]}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>

      {weddings.isPending ? (
        <div className="dash-panel dash-skeleton" role="status">
          Loading weddings…
        </div>
      ) : weddings.isError ? (
        <Failure error={weddings.error} retry={() => weddings.refetch()} />
      ) : !items.length ? (
        <WeddingBanner />
      ) : current ? (
        <Overview key={current.id} wedding={current} />
      ) : (
        <div className="dash-panel dash-empty" role="status">
          <p>Choose another wedding.</p>
          <Link className="dash-link-btn" href="/events">
            View events
          </Link>
        </div>
      )}
    </div>
  );
}

function statusTone(status: string): string {
  const s = status.toUpperCase();
  if (s === "VERIFIED") return "is-success";
  if (s === "REJECTED") return "is-danger";
  if (s === "REQUIRES_CORRECTION" || s === "PENDING") return "is-warning";
  return "is-neutral";
}

const hearts = [
  { left: "15%", size: 19, duration: 6.4, delay: -1.4 },
  { left: "72%", size: 14, duration: 5.7, delay: -3.6 },
  { left: "44%", size: 29, duration: 7.6, delay: -4 },
  { left: "86%", size: 22, duration: 7, delay: -1 },
  { left: "24%", size: 13, duration: 5.8, delay: -4.8 },
  { left: "58%", size: 17, duration: 6.8, delay: -6.2 },
] as const;

interface HeartBurst {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly dx: string;
  readonly dy: string;
  readonly rot: string;
  readonly size: number;
  readonly color: string;
}

const burstOffsets = [
  { dx: "-44px", dy: "-64px", rot: "-22deg", size: 16, color: "#ed397c" },
  { dx: "-22px", dy: "-86px", rot: "-10deg", size: 14, color: "#ff92b9" },
  { dx: "0px", dy: "-96px", rot: "8deg", size: 19, color: "#fde047" },
  { dx: "24px", dy: "-82px", rot: "16deg", size: 15, color: "#ffffff" },
  { dx: "44px", dy: "-60px", rot: "24deg", size: 17, color: "#f43f5e" },
  { dx: "-34px", dy: "-42px", rot: "-26deg", size: 12, color: "#fce7f3" },
  { dx: "32px", dy: "-44px", rot: "26deg", size: 13, color: "#fb7185" },
] as const;

function BannerHearts() {
  const [bursts, setBursts] = useState<ReadonlyArray<HeartBurst>>([]);
  const burstSeq = useRef(0);

  function spawnBurst(clientX: number, clientY: number, container: HTMLElement) {
    const rect = container.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const batch = ++burstSeq.current;
    const next = burstOffsets.map((item, idx) => ({
      ...item,
      id: batch * 100 + idx,
      x,
      y,
    }));
    setBursts((prev) => [...prev.slice(-21), ...next]);
    window.setTimeout(() => {
      setBursts((prev) => prev.filter((item) => Math.floor(item.id / 100) !== batch));
    }, 950);
  }

  return (
    <div className="banner-hearts">
      <div className="heart-trail">
        {hearts.map(({ left, size, duration, delay }) => (
          <span
            key={left}
            style={{ left, animationDuration: duration + "s", animationDelay: delay + "s" }}
          >
            <button
              type="button"
              className="heart-btn"
              aria-label="Pop wedding heart"
              onClick={(e) => {
                const trail = e.currentTarget.closest(".banner-hearts");
                if (trail instanceof HTMLElement) {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const cx = e.clientX || rect.left + rect.width / 2;
                  const cy = e.clientY || rect.top + rect.height / 2;
                  spawnBurst(cx, cy, trail);
                }
              }}
            >
              <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
                <path
                  d="M16 29C13 26 2 19 2 11a8 8 0 0 1 14-5 8 8 0 0 1 14 5c0 8-11 15-14 18Z"
                  fill="currentColor"
                  stroke="white"
                  strokeWidth="1.4"
                />
                <path
                  d="M6 11q0-4 4-4"
                  fill="none"
                  stroke="white"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </span>
        ))}
      </div>
      <div className="heart-burst-layer" aria-hidden="true">
        {bursts.map((h) => (
          <svg
            key={h.id}
            width={h.size}
            height={h.size}
            viewBox="0 0 24 24"
            fill={h.color}
            className="wgms-heart-float"
            style={{
              left: h.x + "px",
              top: h.y + "px",
              ["--wgms-dx" as string]: h.dx,
              ["--wgms-dy" as string]: h.dy,
              ["--wgms-rot" as string]: h.rot,
            }}
          >
            <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
          </svg>
        ))}
      </div>
    </div>
  );
}

function WeddingBanner({
  wedding,
  timezone,
}: {
  wedding?: WeddingChoice;
  timezone?: string | undefined;
}) {
  const start = wedding && timezone ? new Date(wedding.startsAt) : null;
  const date = start?.toLocaleDateString("en-GB", { timeZone: timezone, dateStyle: "long" });
  const weekday = start?.toLocaleDateString("en-GB", { timeZone: timezone, weekday: "long" });
  const time = start?.toLocaleTimeString("en-US", {
    timeZone: timezone,
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "shortOffset",
  });
  return (
    <section className="wedding-banner" aria-labelledby="wedding-banner-title">
      <div className="banner-photo">
        <Image
          src="/images/pink-wedding-couple.png"
          alt=""
          fill
          sizes="(max-width: 1023px) 100vw, calc(100vw - 300px)"
          loading="eager"
        />
        <BannerHearts />
      </div>
      <div className="banner-content">
        <div className="banner-meta">
          <span className="banner-status">
            {wedding ? labels[wedding.status] : "Wedding workspace"}
          </span>
          {wedding && (
            <span className="banner-name" title={wedding.title}>
              {wedding.title}
            </span>
          )}
        </div>
        <h2 id="wedding-banner-title">
          {wedding ? (date ?? "Wedding overview") : "Welcome to Wedding Gift Hub"}
        </h2>
        {wedding && date ? (
          <time dateTime={wedding.startsAt}>
            <svg
              aria-hidden="true"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 2" />
            </svg>
            {weekday} &middot; {time}
          </time>
        ) : (
          <p role="status">{wedding ? "Loading wedding overview…" : "No weddings available."}</p>
        )}
        <Link href={wedding ? "/events/" + wedding.id : "/events"}>
          {wedding ? "View wedding" : "View events"}
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M2 8h12m-5-5 5 5-5 5" />
          </svg>
        </Link>
      </div>
    </section>
  );
}

function Overview({ wedding }: { wedding: WeddingChoice }) {
  const { id } = wedding;
  const { scope } = useEventContext();
  const [dates, setDates] = useState<CollectionDates>({});
  const query = useQuery(dashboardQuery({ ...scope, eventId: id }, dates));
  if (query.isError) return <Failure error={query.error} retry={() => query.refetch()} />;
  if (query.isPending) {
    return <WeddingBanner wedding={wedding} />;
  }
  const { guests, gifts, timezone, checkedAt } = query.data;
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    dateStyle: "medium",
    timeStyle: "short",
  });
  const time = (iso: string) => formatter.format(new Date(iso));

  const confirmPct =
    guests && guests.registered > 0
      ? Math.min(100, Math.round((guests.confirmed / guests.registered) * 100))
      : 0;
  const otherGifts = gifts ? Math.max(0, gifts.records - gifts.cash - gifts.physical) : 0;
  const cashPct = gifts && gifts.records > 0 ? Math.round((gifts.cash / gifts.records) * 100) : 0;
  const physicalPct =
    gifts && gifts.records > 0 ? Math.round((gifts.physical / gifts.records) * 100) : 0;

  return (
    <>
      <WeddingBanner wedding={wedding} timezone={timezone} />
      {/* Freshness + Refresh toolbar */}
      <div className="dash-toolbar">
        <div className="dash-meta">
          <span className="dash-dot" aria-hidden="true" />
          <span>
            Checked {time(checkedAt)} · {timezone.replaceAll("_", " ")}
          </span>
        </div>
        {gifts && <GiftDates dates={dates} onApply={setDates} />}
        <button type="button" disabled={query.isFetching} onClick={() => query.refetch()}>
          <svg
            aria-hidden="true"
            width="14"
            height="14"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
          >
            <path
              d="M16.5 10a6.5 6.5 0 1 1-1.9-4.6M16.5 3.5v3.5H13"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {query.isFetching ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {!guests && !gifts && (
        <div className="dash-panel">
          <p>No dashboard metrics are available for your role.</p>
        </div>
      )}

      {/* DropX-inspired Gradient KPI Cards */}
      {gifts && (
        <>
          <dl className="dash-stats" aria-label="Gift totals" aria-busy={query.isFetching}>
            {gifts.verifiedCash && (
              <>
                <GradientStat
                  name="Verified USD"
                  href={dashboardLink(id, dates, "USD")}
                  value={gifts.verifiedCash.USD}
                  variant="rose"
                  note="Effective verified cash"
                  icon={
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path
                        d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"
                        strokeLinecap="round"
                      />
                    </svg>
                  }
                />
                <GradientStat
                  name="Verified KHR"
                  href={dashboardLink(id, dates, "KHR")}
                  value={gifts.verifiedCash.KHR}
                  variant="plum"
                  note="Native Cambodian Riel"
                  icon={
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="2" y="6" width="20" height="12" rx="2.5" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  }
                />
              </>
            )}
            <GradientStat
              name="Awaiting verification"
              href={dashboardLink(id, dates, "pending")}
              value={gifts.awaitingVerification}
              variant="coral"
              note="Pending independent review"
              icon={
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v5l3 2" strokeLinecap="round" />
                </svg>
              }
            />
            <GradientStat
              name="All gifts"
              href={dashboardLink(id, dates, "records")}
              value={gifts.records}
              variant="berry"
              note="Cash, physical & other"
              icon={
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="3" y="8" width="18" height="4" rx="1" />
                  <path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
                </svg>
              }
            />
          </dl>

          <p className="dash-note">
            <span>
              Gift data may be delayed.{" "}
              {gifts.freshness.lastGiftAppliedAt
                ? "Last update " + time(gifts.freshness.lastGiftAppliedAt) + "."
                : gifts.records
                  ? "Last update unknown."
                  : dates.from || dates.to
                    ? "No gifts reported for these dates."
                    : "No gifts reported for this wedding."}
            </span>
            {gifts.verifiedCash && (
              <Link className="dash-report-link" href={dashboardLink(id, dates, "report")}>
                Check report totals →
              </Link>
            )}
          </p>
        </>
      )}

      {/* Analytics Grid */}
      <div className="dash-grid">
        {gifts && <Trend gifts={gifts} />}
        <div className="dash-stack">
          {guests && (
            <section className="dash-panel">
              <div className="dash-panel-head">
                <h2>Guests</h2>
                <span className="dash-pill">{confirmPct}% confirmed</span>
              </div>
              <div className="dash-progress-track" aria-hidden="true">
                <span className="dash-progress-fill is-rose" style={{ width: confirmPct + "%" }} />
              </div>
              <dl className="dash-kv">
                <RowStat name="Registered" value={guests.registered} />
                <RowStat name="Confirmed" value={guests.confirmed} />
                <RowStat name="Pending RSVP" value={guests.pendingRsvps} />
              </dl>
              <p className="dash-footnote">Based on expected attendance in the guest register.</p>
            </section>
          )}
          {gifts && (
            <section className="dash-panel">
              <div className="dash-panel-head">
                <h2>Gift records</h2>
                <span className="dash-pill is-emerald">{gifts.verified} verified</span>
              </div>
              <div className="dash-progress-track dash-progress-split" aria-hidden="true">
                <span className="dash-progress-fill is-rose" style={{ width: cashPct + "%" }} />
                <span className="dash-progress-fill is-plum" style={{ width: physicalPct + "%" }} />
              </div>
              <dl className="dash-kv">
                <RowStat name="Cash" value={gifts.cash} />
                <RowStat name="Physical" value={gifts.physical} />
                <RowStat name="Other" value={otherGifts} />
                <RowStat name="Verified across all types" value={gifts.verified} />
              </dl>
            </section>
          )}
        </div>
      </div>

      {/* Bottom 2-Column Activity Cards */}
      {gifts && (
        <div className="dash-lists">
          <section className="dash-panel">
            <div className="dash-panel-head">
              <h2>Recent collections</h2>
              <span className="dash-count">{gifts.recentCollections.length}</span>
            </div>
            {!gifts.recentCollections.length ? (
              <p className="dash-muted-empty">No collections yet.</p>
            ) : (
              <ul className="dash-activity-list">
                {gifts.recentCollections.map((g) => (
                  <li key={g.giftId}>
                    <div className="dash-activity-main">
                      <span className="dash-activity-title">{title(g.type)}</span>
                      <span className={`dash-badge ${statusTone(g.status)}`}>
                        {title(g.status)}
                      </span>
                    </div>
                    <time dateTime={g.collectedAt}>{time(g.collectedAt)}</time>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="dash-panel">
            <div className="dash-panel-head">
              <h2>Recent activity</h2>
              <span className="dash-count">{gifts.recentActivity.length}</span>
            </div>
            {!gifts.recentActivity.length ? (
              <p className="dash-muted-empty">No updates yet.</p>
            ) : (
              <ul className="dash-activity-list">
                {gifts.recentActivity.map((g) => (
                  <li key={g.giftId}>
                    <div className="dash-activity-main">
                      <span className="dash-code">Gift {g.giftId.slice(0, 8)}</span>
                      <span className={`dash-badge ${statusTone(g.status)}`}>
                        {title(g.status)}
                      </span>
                    </div>
                    <time dateTime={g.appliedAt}>{time(g.appliedAt)}</time>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </>
  );
}

function title(text: string) {
  return text[0] + text.slice(1).toLowerCase().replaceAll("_", " ");
}

function GiftDates({
  dates,
  onApply,
}: {
  dates: CollectionDates;
  onApply: (dates: CollectionDates) => void;
}) {
  const [invalid, setInvalid] = useState(false);
  const active = !!(dates.from || dates.to);
  return (
    <details className="gift-dates">
      <summary>
        {active
          ? dates.from && dates.to
            ? dates.from + " to " + dates.to
            : dates.from
              ? "From " + dates.from
              : "Through " + dates.to
          : "All collection dates"}
      </summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const values = Object.fromEntries(
            Array.from(new FormData(e.currentTarget), ([k, v]) => [k, String(v)] as const).filter(
              ([, v]) => v,
            ),
          );
          if (!collectionDates.safeParse(values).success) {
            setInvalid(true);
            return;
          }
          e.currentTarget.closest("details")?.removeAttribute("open");
          setInvalid(false);
          onApply(values);
        }}
      >
        <DateField type="date" name="from" label="Collected from" defaultValue={dates.from} />
        <DateField type="date" name="to" label="Collected through" defaultValue={dates.to} />
        {invalid && <p role="alert">Choose an end date on or after the start date.</p>}
        <div className="dash-toolbar">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.closest("details")?.removeAttribute("open");
              e.currentTarget.form?.reset();
              setInvalid(false);
              onApply({});
            }}
          >
            All dates
          </button>
          <button type="submit">Apply dates</button>
        </div>
      </form>
    </details>
  );
}
function GradientStat({
  href,
  name,
  value,
  note,
  variant,
  icon,
}: {
  href: string;
  name: string;
  value: string | number;
  note: string;
  variant: "rose" | "plum" | "coral" | "berry";
  icon: ReactNode;
}) {
  return (
    <div className={`dash-grad-card is-${variant}`}>
      <span className="dash-grad-orb-1" aria-hidden="true" />
      <span className="dash-grad-orb-2" aria-hidden="true" />
      <div className="dash-grad-inner">
        <div className="dash-grad-top">
          <dt>
            <Link href={href} prefetch={false} title={"View gifts: " + name}>
              {name}
            </Link>
          </dt>
          <span className="dash-grad-icon" aria-hidden="true">
            {icon}
          </span>
        </div>
        <StatValue value={value} />
        <p className="dash-grad-note">{note}</p>
      </div>
    </div>
  );
}

function RowStat({ name, value }: { name: string; value: string | number }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function Trend({ gifts }: { gifts: Gifts }) {
  const [unit, setUnit] = useState<Unit>("records");
  const rows = series(gifts, unit);
  const label = unit === "records" ? "Gift count" : "Verified " + unit;
  return (
    <section className="dash-panel">
      <div className="dash-panel-head">
        <div>
          <h2>Collection trend</h2>
          <p className="dash-footnote">{label} by collection day · Newest first</p>
        </div>
        {gifts.verifiedCash && (
          <select
            className="dash-compact-select"
            aria-label="Trend metric"
            value={unit}
            onChange={(e) => setUnit(e.target.value as Unit)}
          >
            <option value="records">Gift count</option>
            <option value="USD">Verified USD</option>
            <option value="KHR">Verified KHR</option>
          </select>
        )}
      </div>
      {!rows.length ? (
        <p className="dash-muted-empty">No gifts recorded yet.</p>
      ) : (
        <div className="dash-chart" tabIndex={0} role="region" aria-label="Daily collections">
          <table>
            <caption className="sr-only">{label} by collection day · Newest first</caption>
            <tbody>
              {rows.reverse().map((r) => (
                <tr key={r.date}>
                  <th scope="row">{r.date}</th>
                  <td>
                    <span className="dash-bar-track" aria-hidden="true">
                      <i style={{ width: Math.max(2, r.width) + "%" }} />
                    </span>
                    <strong>{r.value}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
