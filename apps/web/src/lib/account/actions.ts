"use server";
import { headers } from "next/headers";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { WgmsApiError } from "@wgms/api-client";
import { assertSameOriginMutation, CsrfOriginError } from "@/lib/auth/security";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";
import { parseWebServerEnv } from "@/lib/env";
import { accountGateway } from "./gateway";

export type FormResult = { ok: boolean; message: string };
export type RecoveryFlow = "forgot-password" | "reset-password" | "verify-email";
type Audience = "public" | "self" | "users.manage" | "roles.manage" | "settings.platform.manage";
type Command = { path: string; method: "PATCH" | "POST" | "PUT" | "DELETE"; body?: object };

async function submit(
  audience: Audience,
  build: () => Command,
  success: string,
): Promise<FormResult> {
  try {
    assertSameOriginMutation(
      { method: "POST", headers: new Headers(await headers()) },
      parseWebServerEnv(),
    );
    let accessToken: string | undefined;
    if (audience !== "public") {
      const session = await getVerifiedBffSession();
      if (session.status !== "authenticated")
        return {
          ok: false,
          message:
            session.status === "unavailable"
              ? "Session verification is unavailable. Try again."
              : "Your session has ended. Sign in again.",
        };
      if (audience !== "self" && !session.platformPermissions.includes(audience))
        return { ok: false, message: "Access denied." };
      accessToken = session.accessToken;
    }
    const { path, method, body } = build();
    await accountGateway(accessToken).request("/api/v1/" + path, {
      method,
      body: body && JSON.stringify(body),
      correlationId: randomUUID(),
    });
    return { ok: true, message: success };
  } catch (error) {
    if (error instanceof CsrfOriginError)
      return { ok: false, message: "Form origin could not be verified. Reload this page." };
    if (error instanceof z.ZodError)
      return { ok: false, message: "Check the form fields and try again." };
    if (error instanceof WgmsApiError) {
      if (
        error.code === "VERSION_CONFLICT" ||
        (audience === "settings.platform.manage" && error.status === 409)
      )
        return {
          ok: false,
          message: "This record changed. Reload the page and review the latest values.",
        };
      if (error.status === 403)
        return { ok: false, message: "You do not have permission for this action." };
      if (error.status === 401)
        return { ok: false, message: "Your session has ended. Sign in again." };
      if (error.status === 409)
        return { ok: false, message: "A conflicting record already exists. Review the directory." };
      if (error.status === 429)
        return { ok: false, message: "Too many requests. Please try again later." };
      if (error.status === 400 || error.status === 422)
        return {
          ok: false,
          message:
            audience === "public"
              ? "Check the details or request a new link if yours has expired."
              : "Check the values and try again.",
        };
    }
    return {
      ok: false,
      message: "The service is unavailable. Check the current state before retrying.",
    };
  }
}
const uuid = z.uuid();
const revision = (f: FormData) => z.coerce.number().int().positive().parse(f.get("version"));
const profileFields = (f: FormData) => ({
  displayName: f.get("displayName"),
  phone: f.get("phone") || null,
});
export async function recover(flow: RecoveryFlow, f: FormData) {
  return submit(
    "public",
    () => {
      const path =
        "auth/" + z.enum(["forgot-password", "reset-password", "verify-email"]).parse(flow);
      if (flow === "forgot-password")
        return { method: "POST", path, body: { email: z.email().max(320).parse(f.get("email")) } };
      const token = z.string().trim().min(16).max(256).parse(f.get("token"));
      return {
        method: "POST",
        path,
        body:
          flow === "verify-email"
            ? { token }
            : { token, newPassword: z.string().min(12).max(128).parse(f.get("newPassword")) },
      };
    },
    flow === "forgot-password"
      ? "If this account is eligible, a reset link will arrive by email."
      : flow === "verify-email"
        ? "Email verified. You can sign in."
        : "Password updated. Sign in with your new password.",
  );
}
export async function saveProfile(id: string | null, f: FormData) {
  return submit(
    id === null ? "self" : "users.manage",
    () => ({
      method: "PATCH",
      path: id === null ? "me" : "users/" + uuid.parse(id),
      body: { ...profileFields(f), expectedVersion: revision(f) },
    }),
    "Profile saved.",
  );
}
export async function savePreferences(f: FormData) {
  return submit("self", () => preferenceCommand("me/preferences", f), "Preferences saved.");
}
export async function toggleThemePreference(nextTheme: "light" | "dark"): Promise<FormResult> {
  try {
    const parsedTheme = z.enum(["light", "dark"]).parse(nextTheme);
    assertSameOriginMutation(
      { method: "POST", headers: new Headers(await headers()) },
      parseWebServerEnv(),
    );
    const session = await getVerifiedBffSession();
    if (session.status !== "authenticated") {
      return {
        ok: false,
        message:
          session.status === "unavailable"
            ? "Session verification is unavailable. Try again."
            : "Your session has ended. Sign in again.",
      };
    }
    const client = accountGateway(session.accessToken);
    const current = await client.request<{
      data: { locale: string; theme: string; timezone: string; version: number } | null;
    }>("/api/v1/me/preferences", { method: "GET", correlationId: randomUUID() });
    const prefs = current.data;
    if (!prefs) {
      return { ok: false, message: "Preferences are unavailable. Save them from Settings." };
    }
    await client.request("/api/v1/me/preferences", {
      method: "PATCH",
      body: JSON.stringify({
        locale: prefs.locale,
        theme: parsedTheme,
        timezone: prefs.timezone,
        expectedVersion: prefs.version,
      }),
      correlationId: randomUUID(),
    });
    return { ok: true, message: `Switched to ${parsedTheme} mode.` };
  } catch (error) {
    if (error instanceof CsrfOriginError)
      return { ok: false, message: "Form origin could not be verified. Reload this page." };
    if (error instanceof z.ZodError) return { ok: false, message: "Invalid theme value." };
    if (error instanceof WgmsApiError)
      return { ok: false, message: "Could not save theme preference right now." };
    return { ok: false, message: "Unable to save theme preference." };
  }
}
export async function savePlatformDefaults(f: FormData) {
  return submit(
    "settings.platform.manage",
    () => preferenceCommand("admin/settings", f),
    "Defaults saved for new accounts.",
  );
}
function preferenceCommand(path: "me/preferences" | "admin/settings", f: FormData): Command {
  return {
    method: "PATCH",
    path,
    body: {
      locale: f.get("locale"),
      theme: f.get("theme"),
      timezone: f.get("timezone"),
      expectedVersion: revision(f),
    },
  };
}
export async function revokeSession(id: string) {
  return submit(
    "self",
    () => ({ method: "DELETE", path: "auth/sessions/" + uuid.parse(id) }),
    "Session ended.",
  );
}
export async function createUser(f: FormData) {
  return submit(
    "users.manage",
    () => ({
      method: "POST",
      path: "users",
      body: {
        ...profileFields(f),
        email: f.get("email"),
        status: z.enum(["INVITED", "ACTIVE"]).parse(f.get("status")),
      },
    }),
    "User profile created.",
  );
}
export async function changeStatus(id: string, action: "activate" | "deactivate", f: FormData) {
  return submit(
    "users.manage",
    () => ({
      method: "POST",
      path: "users/" + uuid.parse(id) + "/" + z.enum(["activate", "deactivate"]).parse(action),
      body: {
        expectedVersion: revision(f),
        ...(action === "deactivate" && { reason: f.get("reason") }),
      },
    }),
    "Account status updated.",
  );
}
export async function saveRole(id: string | null, f: FormData) {
  return submit(
    "roles.manage",
    () => ({
      method: id === null ? "POST" : "PATCH",
      path: id === null ? "roles" : "roles/" + uuid.parse(id),
      body: {
        name: f.get("name"),
        description: f.get("description"),
        ...(id === null ? { scope: f.get("scope") } : { expectedVersion: revision(f) }),
      },
    }),
    "Role saved.",
  );
}
export async function setPermissions(id: string, f: FormData) {
  return submit(
    "roles.manage",
    () => ({
      method: "PUT",
      path: "roles/" + uuid.parse(id) + "/permissions",
      body: { permissionCodes: f.getAll("permission"), expectedVersion: revision(f) },
    }),
    "Permissions saved.",
  );
}
export async function changeGrant(id: string, f: FormData) {
  return submit(
    "roles.manage",
    () => {
      const roleId = uuid.parse(f.get("roleId"));
      const path = "users/" + uuid.parse(id) + "/platform-roles";
      return z.enum(["grant", "revoke"]).parse(f.get("operation")) === "grant"
        ? { method: "POST", path, body: { roleId } }
        : { method: "DELETE", path: path + "/" + roleId };
    },
    "Role assignment updated.",
  );
}
