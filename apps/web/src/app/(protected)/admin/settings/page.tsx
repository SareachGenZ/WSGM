import { AlertBanner } from "@wgms/ui";
import type { CURRENCY_POLICY, FILE_AND_RETENTION_POLICY } from "@wgms/contracts";
import { AccountForm } from "@/components/account/account-form";
import { PreferenceFields } from "@/components/account/fields";
import { savePlatformDefaults } from "@/lib/account/actions";
import { readAccountData, type Profile } from "@/lib/account/gateway";
import { requireServerSession } from "@/lib/auth/bff-session";

export const dynamic = "force-dynamic";
type Defaults = NonNullable<Profile["preferences"]> & {
  policy: typeof FILE_AND_RETENTION_POLICY & { currencies: typeof CURRENCY_POLICY };
};

export default async function PlatformSettingsPage() {
  const { accessToken, platformPermissions } = await requireServerSession("/admin/settings");
  if (!platformPermissions.includes("settings.platform.manage"))
    return (
      <AlertBanner tone="error" title="Access denied">
        Platform settings permission is required.
      </AlertBanner>
    );
  const result = await readAccountData<Defaults>(accessToken, "admin/settings").catch(() => null);
  if (!result)
    return (
      <AlertBanner tone="error" title="Platform settings unavailable">
        Check your access and reload the page.
      </AlertBanner>
    );
  const { policy, ...prefs } = result.data;
  return (
    <article className="account-page">
      <header>
        <p className="text-xs font-medium text-[var(--text-muted)]">Administration</p>
        <h1>Platform settings</h1>
      </header>
      <div className="grid gap-5 lg:grid-cols-2 items-start">
        <section>
          <h2>New account defaults</h2>
          <p>
            These preferences apply when creating accounts. Existing accounts and wedding time zones
            stay unchanged.
          </p>
          <AccountForm action={savePlatformDefaults} label="Save defaults">
            <PreferenceFields key={prefs.version} prefs={prefs} />
          </AccountForm>
        </section>
        <section>
          <h2>Platform policies</h2>
          <p className="mb-4">
            These limits are read-only. Choose the currencies for each wedding on its overview page.
          </p>
          <dl>
            {Object.entries(policy.currencies).map(([code, rule]) => (
              <div className="account-row" key={code}>
                <dt className="font-semibold">{code}</dt>
                <dd>
                  {rule.decimals} decimal places · Maximum per gift {rule.maxAmount} {code}
                </dd>
              </div>
            ))}
            <div className="account-row">
              <dt className="font-semibold">File uploads</dt>
              <dd>
                {policy.maxUploadBytes / 1048576} MiB per file ·{" "}
                {policy.allowedMimeTypes
                  .map((type) => type.slice(type.indexOf("/") + 1).toUpperCase())
                  .join(", ")}
              </dd>
            </div>
            <div className="account-row">
              <dt className="font-semibold">Report downloads</dt>
              <dd>Expire after {policy.exportExpiryDays} days</dd>
            </div>
          </dl>
        </section>
      </div>
    </article>
  );
}
