import Link from "next/link";
import { Button, AlertBanner } from "@wgms/ui";
import { requireServerSession } from "@/lib/auth/bff-session";
import { readAccountData } from "@/lib/account/gateway";
import { auditFilters, auditPath, auditScope, auditQuery, type AuditSearch } from "@/lib/audit";

type Entry = {
  id: string;
  actorId: string | null;
  eventId: string | null;
  occurredAt: string;
  action: string;
  resourceType: string;
  resourceId: string;
  correlationId: string;
};
export async function AuditHistory({ scope, search }: { scope: string; search: AuditSearch }) {
  const platform = scope === "admin";
  const path = platform ? "/admin/audit" : "/events/" + scope + "/audit";
  const { accessToken, platformPermissions, cachePartition } = await requireServerSession(path);
  const unavailable = (
    <AlertBanner tone="error" title="Audit history unavailable">
      Check your permissions and try again.
    </AlertBanner>
  );
  if (
    !auditScope.safeParse(scope).success ||
    (platform && !platformPermissions.includes("audit.read.platform"))
  )
    return unavailable;
  const parsed = auditFilters.safeParse(search);
  if (!parsed.success)
    return (
      <p role="alert">
        Check the actor ID and filters. <Link href={path}>Clear filters</Link>
      </p>
    );
  const query = auditQuery(parsed.data);
  const page = await readAccountData<Entry[]>(accessToken, auditPath(scope) + "?" + query).catch(
    () => null,
  );
  if (!page || page.data.some((row) => row.eventId !== (platform ? null : scope)))
    return unavailable;
  const last = page.data.at(-1);
  const next = new URLSearchParams(query);
  if (last) {
    next.set("cursorOccurredAt", last.occurredAt);
    next.set("cursorId", last.id);
  }
  return (
    <article className="account-page">
      <header>
        {!platform && <Link href={"/events/" + scope}>Back to wedding</Link>}
        <h1>{platform ? "Platform" : "Wedding"} audit history</h1>
        <p>Times are in UTC. Recently recorded activity may take a moment to appear.</p>
      </header>
      <section>
        <h2>Filter activity</h2>
        <form method="get" action={path} className="account-form">
          <label>
            Action
            <input
              name="action"
              maxLength={128}
              placeholder={platform ? "user.created" : "gift.verified"}
              defaultValue={parsed.data.action}
            />
          </label>
          <label>
            Actor ID
            <input name="actorId" maxLength={36} defaultValue={parsed.data.actorId} />
          </label>
          <div className="flex items-center gap-4">
            <Button type="submit">Apply filters</Button>
            <Link href={path}>Clear</Link>
          </div>
        </form>
      </section>
      <section>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2>Activity</h2>
          {last && (
            <form action="/api/bff/audit" method="post">
              <input type="hidden" name="scope" value={scope} />
              <input type="hidden" name="partition" value={cachePartition} />
              <input type="hidden" name="filters" value={query.toString()} />
              <Button type="submit">Download CSV</Button>
            </form>
          )}
        </div>
        <p>
          Downloads recheck access and fetch up to 25 matching records from this position. Private
          change details are excluded.
        </p>
        {!last && <p role="status">No matching activity.</p>}
        {page.data.map((row) => (
          <details className="account-row" key={row.id}>
            <summary>
              {row.action} ·{" "}
              <time dateTime={row.occurredAt}>{new Date(row.occurredAt).toUTCString()}</time>
            </summary>
            <p>Actor ID {row.actorId ?? "unavailable"}</p>
            <p>
              {row.resourceType} · {row.resourceId}
            </p>
            <p>Correlation ID {row.correlationId}</p>
          </details>
        ))}
        {last && page.meta?.nextCursor && <Link href={path + "?" + next}>Older activity</Link>}
      </section>
    </article>
  );
}
