"use client";

import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AlertBanner, Button } from "@wgms/ui";
import { queueLoginCelebration } from "@/lib/login-celebration";
import { Login3DTilt } from "./login-3d-tilt";

export interface LoginFormProps {
  readonly callbackUrl: string;
  readonly reason?: string;
}

const REASON_MESSAGES: Readonly<
  Record<string, { tone: "warning" | "info"; title: string; body: string }>
> = {
  session_expired: {
    tone: "warning",
    title: "Session expired",
    body: "Your browser session expired. Sign in again to continue.",
  },
  session_revoked: {
    tone: "warning",
    title: "Session ended",
    body: "Your session was signed out or deactivated. Sign in again with an active account.",
  },
  service_unavailable: {
    tone: "warning",
    title: "Verification unavailable",
    body: "Unable to verify your session right now. Please sign in or retry in a moment.",
  },
};

export function LoginForm({ callbackUrl, reason }: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const notice = reason ? REASON_MESSAGES[reason] : undefined;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setErrorMessage(null);

    if (!email.trim() || !password) {
      setErrorMessage("Enter both your email address and password.");
      return;
    }

    setSubmitting(true);
    try {
      const result = await signIn("credentials", {
        email: email.trim(),
        password,
        redirect: false,
        redirectTo: callbackUrl,
      });

      if (!result || result.error) {
        setErrorMessage("Invalid email or password, or your account is not active.");
        return;
      }

      if (result.ok) queueLoginCelebration(callbackUrl);
      router.replace(callbackUrl);
      router.refresh();
    } catch {
      setErrorMessage("Authentication service could not be reached. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex w-full flex-col items-center gap-6">
      <div className="wgms-anim-rise flex flex-col items-center text-center">
        <span className="wgms-anim-badge inline-flex size-16 items-center justify-center rounded-2xl bg-gradient-to-br from-[#be185d] via-[#ec4899] to-[#f472b6] text-white shadow-[0_14px_30px_-8px_rgba(219,39,119,0.5)]">
          <svg
            aria-hidden="true"
            className="size-8"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="3" y="8" width="18" height="4" rx="1" />
            <path d="M12 8v13" />
            <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
            <path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5" />
          </svg>
        </span>
        <h1 className="wgms-anim-gradient-text mt-5 bg-gradient-to-r from-[#be185d] via-[#db2777] to-[#f472b6] bg-clip-text pb-1 text-3xl leading-[1.25] font-bold tracking-tight text-transparent">
          Wedding Gift Hub
        </h1>
        <p className="mt-0.5 text-sm text-[var(--text-muted)]">
          Sign in to manage your wedding events
        </p>
      </div>

      <Login3DTilt maxTilt={5} className="wgms-anim-rise w-full [animation-delay:110ms]">
        <div className="w-full rounded-[22px] border border-white/85 bg-[var(--surface)] p-7 shadow-[0_28px_60px_-24px_rgba(190,24,93,0.26),0_10px_24px_-12px_rgba(244,114,182,0.18)] sm:p-8">
          {notice ? (
            <AlertBanner tone={notice.tone} title={notice.title} className="mb-4">
              {notice.body}
            </AlertBanner>
          ) : null}

          {errorMessage ? (
            <AlertBanner tone="error" title="Sign-in failed" className="mb-4">
              {errorMessage}
            </AlertBanner>
          ) : null}

          <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="login-email"
                className="text-sm font-semibold text-[var(--foreground)]"
              >
                Email address <span className="text-[#b91c1c]">*</span>
              </label>
              <div className="relative flex items-center">
                <svg
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 size-4 text-[var(--text-muted)]"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                >
                  <rect x="2.5" y="4.5" width="15" height="11" rx="1.8" />
                  <path d="m3.5 5.5 6.5 5 6.5-5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="Enter your email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-muted)] py-2.5 pr-4 pl-10 text-sm text-[var(--foreground)] placeholder:text-[var(--text-muted)]/75 transition-colors focus:border-[var(--wgms-primary)] focus:bg-[var(--surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="login-password"
                className="text-sm font-semibold text-[var(--foreground)]"
              >
                Password <span className="text-[#b91c1c]">*</span>
              </label>
              <div className="relative flex items-center">
                <svg
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 size-4 text-[var(--text-muted)]"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="4" y="11" width="16" height="10" rx="2" />
                  <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                </svg>
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-muted)] py-2.5 pr-11 pl-10 text-sm text-[var(--foreground)] placeholder:text-[var(--text-muted)]/75 transition-colors focus:border-[var(--wgms-primary)] focus:bg-[var(--surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 rounded-lg p-1.5 text-[var(--text-muted)] hover:text-[var(--foreground)] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
                >
                  <svg
                    aria-hidden="true"
                    className="size-4"
                    viewBox="0 0 20 20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                  >
                    <path d="M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5Z" />
                    <circle cx="10" cy="10" r="2.2" />
                    {!showPassword && <path d="m3.5 16.5 13-13" strokeLinecap="round" />}
                  </svg>
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end">
              <Link
                className="inline-flex min-h-6 items-center text-sm font-semibold text-[#9d1f55] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                href="/forgot-password"
              >
                Forgot your password?
              </Link>
            </div>

            <Button type="submit" loading={submitting} className="min-h-11 w-full rounded-xl">
              {submitting ? "Signing in..." : "Sign in"}
            </Button>
          </form>
        </div>
      </Login3DTilt>

      <p className="wgms-anim-rise text-center text-xs text-[var(--text-muted)] [animation-delay:220ms]">
        Invite-only access: accounts are provisioned by an authorized administrator.
      </p>
    </div>
  );
}
