import { after } from "next/server";
import { headers } from "next/headers";
import { trackSection } from "@/lib/telemetry";
import type { ReactNode } from "react";
import { EventQueryBoundary } from "@/components/events/query-boundary";
import { AppShell } from "@/components/shell/app-shell";
import { filterVisibleNavItems } from "@/components/shell/nav-config";
import { requireProtectedSession } from "@/lib/auth/bff-session";

export const dynamic = "force-dynamic";

export default async function ProtectedLayout({ children }: Readonly<{ children: ReactNode }>) {
  const { user, platformPermissions, cachePartition } = await requireProtectedSession();
  const navItems = filterVisibleNavItems(platformPermissions);
  if (process.env.WGMS_UMAMI_ENABLED === "true") {
    const request = await headers();
    const path = request.get("x-wgms-pathname");
    if (
      path &&
      !request.has("next-router-prefetch") &&
      request.get("dnt") !== "1" &&
      request.get("sec-gpc") !== "1"
    )
      after(async () => {
        await trackSection(path);
      });
  }

  return (
    <div className="workspace" data-theme={user.theme}>
      <EventQueryBoundary partition={cachePartition}>
        <AppShell
          user={{ id: user.id, displayName: user.displayName, theme: user.theme }}
          navItems={navItems}
        >
          {children}
        </AppShell>
      </EventQueryBoundary>
    </div>
  );
}
