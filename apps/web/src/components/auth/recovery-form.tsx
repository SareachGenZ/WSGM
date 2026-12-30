"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { AccountForm } from "@/components/account/account-form";
import { recover, type RecoveryFlow } from "@/lib/account/actions";
import { Card } from "@wgms/ui";

const titles = {
  "forgot-password": "Recover your account",
  "reset-password": "Reset your password",
  "verify-email": "Verify your email",
};

const descriptions = {
  "forgot-password":
    "Enter your account email and we will send recovery instructions if the account is active.",
  "reset-password": "Enter your single-use recovery code and choose a strong new password.",
  "verify-email": "Confirm your email address using the single-use verification code.",
};

export function RecoveryForm({ flow }: { flow: RecoveryFlow }) {
  const tokenField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!tokenField.current) return;
    const url = new URL(window.location.href);
    const token =
      new URLSearchParams(url.hash.slice(1)).get("token") ?? url.searchParams.get("token");
    if (token) {
      tokenField.current.value = token;
      window.history.replaceState(window.history.state, "", url.pathname);
    }
  }, [flow]);
  return (
    <main
      data-theme="light"
      className="workspace flex min-h-screen items-center justify-center px-4 py-10"
    >
      <div className="relative z-10 w-full max-w-md">
        <div className="wgms-anim-rise mb-5 flex flex-col items-center text-center">
          <span className="inline-flex size-12 items-center justify-center rounded-xl bg-[var(--wgms-primary-start)] text-white">
            <svg
              aria-hidden="true"
              className="size-7"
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
          <p className="mt-3 text-xl font-semibold tracking-tight">Wedding Gift Hub</p>
          <p className="text-xs text-[var(--text-muted)]">Account Recovery</p>
        </div>

        <Card className="w-full">
          <h1 className="text-xl font-bold tracking-tight">{titles[flow]}</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">{descriptions[flow]}</p>

          <AccountForm
            action={recover.bind(null, flow)}
            label={flow === "forgot-password" ? "Send reset link" : titles[flow]}
            recovery
          >
            {flow === "forgot-password" ? (
              <label>
                Email address
                <input type="email" name="email" autoComplete="email" maxLength={320} required />
              </label>
            ) : (
              <label>
                Code from your email
                <input
                  ref={tokenField}
                  type="password"
                  name="token"
                  autoComplete="off"
                  required
                  minLength={16}
                  maxLength={256}
                />
              </label>
            )}
            {flow === "reset-password" && (
              <label>
                New password (12–128 characters)
                <input
                  type="password"
                  name="newPassword"
                  autoComplete="new-password"
                  required
                  minLength={12}
                  maxLength={128}
                />
              </label>
            )}
          </AccountForm>

          <div className="border-t border-[var(--border-subtle)] pt-4">
            <Link
              className="inline-flex min-h-6 items-center text-sm font-semibold text-[var(--wgms-primary)] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              href="/login"
            >
              Back to sign in
            </Link>
          </div>
        </Card>
      </div>
    </main>
  );
}
