"use client";

import { useEventContext } from "@/components/events/query-boundary";
import { PageSearch } from "./page-search";
import { EventSelector } from "@/components/events/selector";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "@wgms/ui";
import type { ShellNavItem } from "@/components/shell/nav-config";
import { ThemeToggle, type ThemeSetting } from "@/components/shell/theme-toggle";

export interface AppShellUser {
  readonly id: string;
  readonly displayName: string;
  readonly theme?: ThemeSetting;
}

export interface AppShellProps {
  readonly user: AppShellUser;
  readonly navItems: readonly ShellNavItem[];
  readonly children: ReactNode;
}

const SECTION_TITLES: Readonly<Record<ShellNavItem["section"], string>> = {
  workspace: "Main",
  admin: "Administration",
  account: "Account",
};

const SIDEBAR_STORAGE_KEY = "wgms-sidebar-collapsed";
const SIDEBAR_CHANGE_EVENT = "wgms-sidebar-collapsed-change";
let memorySidebarCollapsed: boolean | null = null;

function subscribeSidebarCollapsed(onStoreChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SIDEBAR_STORAGE_KEY) {
      memorySidebarCollapsed = null;
      onStoreChange();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(SIDEBAR_CHANGE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(SIDEBAR_CHANGE_EVENT, onStoreChange);
  };
}

function getSidebarCollapsedSnapshot(): boolean {
  try {
    const stored = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (stored === "1") return true;
    if (stored === "0") return false;
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
  return memorySidebarCollapsed ?? false;
}

function setSidebarCollapsed(next: boolean) {
  memorySidebarCollapsed = next;
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
  } catch {
    // Keep in-memory UI state across route remounts.
  }
  window.dispatchEvent(new Event(SIDEBAR_CHANGE_EVENT));
}

function BrandLogoMark() {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-[#d91e70] to-[#ab104d] font-semibold text-white"
    >
      <svg
        className="size-4.5"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="3" y="8" width="18" height="4" rx="1" />
        <path d="M12 8v13" />
        <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
        <path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5" />
      </svg>
    </span>
  );
}

function NavIcon({
  id,
  className = "size-4 shrink-0",
}: {
  readonly id: string;
  readonly className?: string;
}) {
  switch (id) {
    case "dashboard":
      return (
        <svg
          className={className}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          aria-hidden="true"
        >
          <rect x="2.5" y="2.5" width="6" height="6" rx="1.5" />
          <rect x="11.5" y="2.5" width="6" height="6" rx="1.5" />
          <rect x="2.5" y="11.5" width="6" height="6" rx="1.5" />
          <rect x="11.5" y="11.5" width="6" height="6" rx="1.5" />
        </svg>
      );
    case "events":
      return (
        <svg
          className={className}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          aria-hidden="true"
        >
          <rect x="2.5" y="4" width="15" height="13" rx="2.5" />
          <path d="M6.5 2.5v3M13.5 2.5v3M2.5 8h15" strokeLinecap="round" />
        </svg>
      );
    case "notifications":
      return (
        <svg
          className={className}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          aria-hidden="true"
        >
          <path
            d="M10 3a4.5 4.5 0 0 0-4.5 4.5v3l-1.5 2.5h12L14.5 10.5v-3A4.5 4.5 0 0 0 10 3Z"
            strokeLinejoin="round"
          />
          <path d="M8.5 15.5a1.5 1.5 0 0 0 3 0" strokeLinecap="round" />
        </svg>
      );
    case "admin-users":
      return (
        <svg
          className={className}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          aria-hidden="true"
        >
          <circle cx="8" cy="7" r="2.75" />
          <path d="M3 16c0-2.5 2.2-4 5-4s5 1.5 5 4" strokeLinecap="round" />
          <path
            d="M14.5 6.5a2.25 2.25 0 0 1 0 4.5M17 16c0-1.9-1.2-3.2-3-3.7"
            strokeLinecap="round"
          />
        </svg>
      );
    case "admin-roles":
      return (
        <svg
          className={className}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          aria-hidden="true"
        >
          <path
            d="M10 2.5 16 5v4.8c0 3.7-2.5 6.6-6 7.7-3.5-1.1-6-4-6-7.7V5l6-2.5Z"
            strokeLinejoin="round"
          />
          <path d="m7.5 10 1.7 1.7 3.3-3.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "admin-audit":
      return (
        <svg
          className={className}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          aria-hidden="true"
        >
          <path
            d="M5 3.5h7l3 3V16a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 4 16V5a1.5 1.5 0 0 1 1-1.5Z"
            strokeLinejoin="round"
          />
          <path d="M7.5 10h5M7.5 13h3.5" strokeLinecap="round" />
        </svg>
      );
    case "admin-settings":
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4 7h10M18 7h2" />
          <circle cx="16" cy="7" r="2" />
          <path d="M4 12h4M12 12h8" />
          <circle cx="10" cy="12" r="2" />
          <path d="M4 17h12" />
          <circle cx="18" cy="17" r="2" />
        </svg>
      );
    default:
      return (
        <svg
          className={className}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2Z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      );
  }
}

function getInitials(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  const first = parts.at(0);
  const last = parts.at(-1);
  if (!first) return "WG";
  if (parts.length === 1 || !last) return first.slice(0, 2).toUpperCase();
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
}

export function AppShell({ user, navItems, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { leave } = useEventContext();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const collapsed = useSyncExternalStore(
    subscribeSidebarCollapsed,
    getSidebarCollapsedSnapshot,
    () => false,
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const drawerRef = useRef<HTMLDialogElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setDrawerOpen(false);
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    const drawer = drawerRef.current;
    if (!drawerOpen || !drawer) return;
    drawer.showModal();
    const desktop = window.matchMedia("(min-width: 64rem)");
    const close = () => setDrawerOpen(false);
    desktop.addEventListener("change", close);
    return () => {
      desktop.removeEventListener("change", close);
      drawer.close();
    };
  }, [drawerOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuTriggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    leave();
    try {
      await fetch("/api/bff/logout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }

  const sections = (["workspace", "admin", "account"] as const)
    .map((section) => ({
      section,
      title: SECTION_TITLES[section],
      items: navItems.filter((item) => item.section === section),
    }))
    .filter((group) => group.items.length > 0);

  const initials = getInitials(user.displayName);

  const actionButton =
    "inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-(--border-subtle) bg-(--surface-muted) text-(--text-muted) shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-colors hover:border-(--wgms-primary)/40 hover:bg-(--wgms-orchid-soft) hover:text-(--wgms-primary) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus-ring)";

  const renderNavLinks = (isCollapsed: boolean) => (
    <nav aria-label="Primary navigation" className="flex flex-col gap-6">
      {sections.map((group) => (
        <div key={group.section} className="flex flex-col gap-0.5">
          {!isCollapsed ? (
            <p className="mb-1 px-3 text-(length:--text-caption) font-semibold tracking-wider text-(--text-muted) uppercase">
              {group.title}
            </p>
          ) : null}
          {group.items.map((item) => {
            const active =
              item.href === "/dashboard"
                ? pathname === "/dashboard"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.id}
                href={item.href}
                onClick={() => setDrawerOpen(false)}
                title={isCollapsed ? item.label : undefined}
                aria-label={isCollapsed ? item.label : undefined}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-9 items-center gap-3 rounded-md px-3 py-(--shell-nav-padding) text-[0.9375rem] font-medium transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus-ring) ${
                  isCollapsed ? "justify-center px-2" : ""
                } ${
                  active
                    ? "bg-(--wgms-orchid-soft) text-(--wgms-primary)"
                    : "text-(--foreground)/80 hover:bg-(--wgms-orchid-soft)/70 hover:text-(--foreground)"
                }`}
              >
                <NavIcon
                  id={item.id}
                  className={`size-4 shrink-0 ${active ? "text-(--wgms-primary)" : ""}`}
                />
                {!isCollapsed ? <span className="flex-1 truncate">{item.label}</span> : null}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );

  return (
    <div className="relative min-h-screen overflow-x-clip">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-(--wgms-primary) focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to content
      </a>

      <div className="relative z-10 flex min-h-screen w-full">
        {/* Desktop navigation */}
        <aside
          aria-label="Workspace sidebar"
          className={`hidden shrink-0 flex-col border-r border-(--border-subtle) bg-(--surface) transition-[width] duration-200 lg:sticky lg:top-0 lg:flex lg:h-screen ${
            collapsed ? "w-(--shell-rail-width)" : "w-(--shell-sidebar-width)"
          }`}
        >
          <div className="flex h-(--shell-header-height) shrink-0 items-center gap-3 border-b border-(--border-subtle) px-4">
            <Link
              href="/dashboard"
              aria-label="WGMS dashboard"
              className={`flex items-center gap-3 min-w-0 ${collapsed ? "mx-auto" : ""}`}
            >
              <BrandLogoMark />
              {!collapsed ? (
                <div className="min-w-0 leading-tight">
                  <p className="truncate text-lg font-bold tracking-tight text-(--foreground)">
                    WGMS
                  </p>
                  <p className="truncate text-(length:--text-caption) font-medium text-(--text-muted)">
                    Wedding Gift Hub
                  </p>
                </div>
              ) : null}
            </Link>
          </div>

          <div className="flex-1 overflow-y-auto px-3 py-4">{renderNavLinks(collapsed)}</div>

          <div className="border-t border-(--border-subtle) p-3">
            <button
              type="button"
              disabled={signingOut}
              onClick={handleSignOut}
              aria-label="Sign out"
              title={collapsed ? "Sign Out" : undefined}
              className={`flex min-h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-(--border-subtle) bg-(--surface) px-3 py-2 text-[0.9375rem] font-semibold text-(--foreground) transition-colors hover:border-[#dc2626]/40 hover:bg-[#dc2626]/8 hover:text-[#dc2626] focus-visible:outline-2 focus-visible:outline-(--focus-ring) disabled:opacity-60`}
            >
              <svg
                aria-hidden="true"
                className="size-4 shrink-0"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
              >
                <path
                  d="M8 16H4.5A1.5 1.5 0 0 1 3 14.5v-9A1.5 1.5 0 0 1 4.5 4H8"
                  strokeLinecap="round"
                />
                <path
                  d="M13 13.5 16.5 10 13 6.5M16.5 10H8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              {!collapsed ? <span>{signingOut ? "Signing out..." : "Sign Out"}</span> : null}
            </button>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {drawerOpen ? (
          <dialog
            ref={drawerRef}
            className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-transparent text-(--foreground) backdrop:bg-black/45"
            onCancel={() => setDrawerOpen(false)}
            aria-label="Mobile navigation"
          >
            <div
              className="absolute inset-0"
              aria-hidden="true"
              onClick={() => setDrawerOpen(false)}
            />
            <div className="relative z-10 flex h-full w-(--shell-drawer-width) max-w-[84vw] flex-col border-r border-(--border-subtle) bg-(--surface) shadow-xl">
              <div className="flex h-(--shell-header-height) items-center justify-between border-b border-(--border-subtle) px-4">
                <div className="flex items-center gap-2.5">
                  <BrandLogoMark />
                  <span className="text-base font-extrabold text-(--foreground)">WGMS</span>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close navigation menu"
                  className={actionButton}
                >
                  <svg
                    className="size-4"
                    viewBox="0 0 20 20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    aria-hidden="true"
                  >
                    <path d="M5 5l10 10M15 5 5 15" strokeLinecap="round" />
                  </svg>
                </button>
              </div>
              <div className="flex-1 overflow-y-auto px-3 py-4">{renderNavLinks(false)}</div>
              <div className="border-t border-(--border-subtle) p-3">
                <Button
                  variant="outline"
                  loading={signingOut}
                  onClick={handleSignOut}
                  className="w-full rounded-lg"
                >
                  Sign out
                </Button>
              </div>
            </div>
          </dialog>
        ) : null}

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Workspace toolbar */}
          <header className="sticky top-0 z-30 border-b border-(--border-subtle) bg-(--surface)/95 px-2 sm:px-4 backdrop-blur-md lg:px-6">
            <div className="flex h-(--shell-header-height) items-center justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
                <button
                  type="button"
                  className={`${actionButton} lg:hidden`}
                  aria-expanded={drawerOpen}
                  aria-label="Open navigation menu"
                  onClick={() => setDrawerOpen(true)}
                >
                  <svg
                    className="size-4"
                    viewBox="0 0 20 20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    aria-hidden="true"
                  >
                    <path d="M3 5.5h14M3 10h14M3 14.5h14" strokeLinecap="round" />
                  </svg>
                </button>

                <button
                  type="button"
                  className={`${actionButton} hidden lg:inline-flex`}
                  aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                  onClick={() => setSidebarCollapsed(!collapsed)}
                >
                  <svg
                    className="size-4"
                    viewBox="0 0 20 20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    aria-hidden="true"
                  >
                    <rect x="2.5" y="3.5" width="15" height="13" rx="2" />
                    <path d="M7.5 3.5v13" />
                    {collapsed ? (
                      <path d="m10.5 8 2 2-2 2" strokeLinecap="round" strokeLinejoin="round" />
                    ) : (
                      <path d="m12.5 8-2 2 2 2" strokeLinecap="round" strokeLinejoin="round" />
                    )}
                  </svg>
                </button>

                <PageSearch items={navItems} />
                <div className="w-52 min-w-0">
                  <EventSelector />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <ThemeToggle initialTheme={user.theme ?? "system"} className={actionButton} />
                <Link href="/notifications" aria-label="Notifications" className={actionButton}>
                  <NavIcon id="notifications" />
                </Link>
                <Link
                  href="/settings"
                  aria-label="Settings"
                  className={`${actionButton} hidden sm:inline-flex`}
                >
                  <NavIcon id="settings" />
                </Link>

                {/* DropX-inspired UserMenu dropdown */}
                <div ref={menuRef} className="relative ml-1">
                  <button
                    ref={menuTriggerRef}
                    type="button"
                    onClick={() => setMenuOpen((prev) => !prev)}
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    aria-label="Open user menu"
                    className="flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-(--border-subtle) bg-(--surface-muted) px-1.5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-colors hover:border-(--wgms-primary)/40 hover:bg-(--wgms-orchid-soft) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus-ring) sm:px-2.5"
                  >
                    <span
                      aria-hidden="true"
                      className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-linear-to-br from-[#d91e70] to-[#ab104d] font-semibold text-white"
                    >
                      {initials}
                    </span>
                    <span className="hidden min-w-0 text-left md:block">
                      <span
                        className="block max-w-32 truncate text-xs font-semibold leading-none text-(--foreground)"
                        data-testid="shell-user-name"
                      >
                        {user.displayName}
                      </span>
                      <span className="mt-0.5 flex items-center gap-1 text-(length:--text-caption) text-(--text-muted)">
                        <span className="inline-block size-1.5 rounded-full bg-[#10b981]" />
                        Authorized
                      </span>
                    </span>
                    <svg
                      aria-hidden="true"
                      className={`hidden size-3.5 text-(--text-muted) transition-transform duration-200 sm:block ${
                        menuOpen ? "rotate-180" : ""
                      }`}
                      viewBox="0 0 20 20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                    >
                      <path
                        d="m5.5 7.5 4.5 4.5 4.5-4.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>

                  {menuOpen ? (
                    <div
                      role="menu"
                      aria-label="User menu"
                      className="absolute right-0 top-full z-50 mt-2 w-56 rounded-xl border border-(--border-subtle) bg-(--surface) p-1.5 shadow-[0_8px_24px_-6px_rgba(0,0,0,0.16),0_2px_6px_-2px_rgba(0,0,0,0.06)]"
                    >
                      <div className="border-b border-(--border-subtle) px-2.5 py-2">
                        <p className="truncate text-sm font-semibold text-(--foreground)">
                          {user.displayName}
                        </p>
                        <p className="text-xs text-(--text-muted)">Authorized User</p>
                      </div>
                      <div className="py-1">
                        <Link
                          href="/settings"
                          role="menuitem"
                          onClick={() => setMenuOpen(false)}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-(--foreground) transition-colors hover:bg-(--surface-muted)"
                        >
                          <NavIcon id="settings" />
                          Account Settings
                        </Link>
                        <Link
                          href="/notifications"
                          role="menuitem"
                          onClick={() => setMenuOpen(false)}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-(--foreground) transition-colors hover:bg-(--surface-muted)"
                        >
                          <NavIcon id="notifications" />
                          Notifications
                        </Link>
                      </div>
                      <div className="border-t border-(--border-subtle) pt-1">
                        <button
                          type="button"
                          role="menuitem"
                          disabled={signingOut}
                          onClick={handleSignOut}
                          className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-[#dc2626] transition-colors hover:bg-[#dc2626]/10 disabled:opacity-60"
                        >
                          <svg
                            aria-hidden="true"
                            className="size-4"
                            viewBox="0 0 20 20"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.7"
                          >
                            <path
                              d="M8 16H4.5A1.5 1.5 0 0 1 3 14.5v-9A1.5 1.5 0 0 1 4.5 4H8"
                              strokeLinecap="round"
                            />
                            <path
                              d="M13 13.5 16.5 10 13 6.5M16.5 10H8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                          {signingOut ? "Signing out..." : "Sign Out"}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          </header>

          <main id="main-content" className="w-full flex-1 px-4 py-5 sm:px-6 sm:py-6">
            {children}
          </main>

          <footer className="border-t border-(--border-subtle) bg-(--surface)/60 px-4 py-3 text-xs text-(--text-muted) lg:px-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>WGMS · Wedding Gift Management System</span>
              <span>Private BFF Auth · Native USD &amp; KHR Ledger</span>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}
