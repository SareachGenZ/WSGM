import { redirect } from "next/navigation";
import { Login3DTilt } from "@/components/auth/login-3d-tilt";
import { LoginForm } from "@/components/auth/login-form";
import { WeddingPetals } from "@/components/auth/wedding-petals";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";
import { sanitizeCallbackUrl } from "@/lib/auth/security";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ readonly callbackUrl?: string; readonly reason?: string }>;
}) {
  const params = await searchParams;
  const safeCallback = sanitizeCallbackUrl(params.callbackUrl, "/dashboard");

  const session = await getVerifiedBffSession().catch(() => null);
  if (session?.status === "authenticated") redirect(safeCallback);

  return (
    <main
      data-theme="light"
      className="relative grid min-h-screen w-full grid-cols-1 bg-[#fff7fa] text-[#2d1624] lg:grid-cols-2"
    >
      <WeddingPetals />
      <section className="relative flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-[#fff0f6] via-[#fff7fa] to-[#fdf2f8] px-5 py-10 sm:px-8">
        {/* Layered floating 3D geometric glass shapes */}
        <div
          aria-hidden="true"
          style={{ ["--wgms-rot" as string]: "12deg" }}
          className="wgms-anim-float pointer-events-none absolute top-[10%] left-[20%] size-28 rounded-3xl border border-white/75 bg-white/40 shadow-[0_18px_40px_-14px_rgba(219,39,119,0.22)] backdrop-blur-xs"
        />
        <div
          aria-hidden="true"
          style={{ ["--wgms-rot" as string]: "45deg" }}
          className="wgms-anim-float-slow pointer-events-none absolute top-[44%] left-[4%] size-14 rounded-2xl border border-white/75 bg-white/40 shadow-[0_14px_30px_-10px_rgba(244,114,182,0.25)] backdrop-blur-xs"
        />
        <div
          aria-hidden="true"
          style={{ ["--wgms-rot" as string]: "-12deg" }}
          className="wgms-anim-float pointer-events-none absolute right-[8%] bottom-[9%] size-24 rounded-3xl border border-white/75 bg-white/40 shadow-[0_18px_40px_-14px_rgba(190,24,93,0.22)] backdrop-blur-xs"
        />

        <div className="relative z-10 w-full max-w-[420px]">
          <LoginForm callbackUrl={safeCallback} reason={params.reason} />
        </div>
      </section>

      <aside
        aria-label="Workspace overview"
        className="relative hidden flex-col justify-center overflow-hidden bg-[#5a1838] px-10 py-12 text-white lg:flex xl:px-14"
      >
        <img
          src="/images/login-hero-bg.jpg"
          alt=""
          aria-hidden="true"
          className="wgms-anim-hero-drift pointer-events-none absolute inset-0 h-full w-full object-cover object-right-bottom"
        />
        {/* Light romantic rosewood scrim only on the left so the 3D pink gifts stay crystal clear */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#500724]/58 via-[#831843]/24 to-transparent"
        />

        <Login3DTilt
          maxTilt={4}
          glare={false}
          className="relative z-10 max-w-[385px] xl:max-w-[420px]"
        >
          <div>
            <h2 className="wgms-anim-rise text-4xl leading-tight font-bold tracking-tight text-white drop-shadow-[0_4px_16px_rgba(15,23,42,0.35)] xl:text-[42px]">
              Welcome Back!
            </h2>
            <p
              style={{ animationDelay: "90ms" }}
              className="wgms-anim-rise mt-3.5 text-sm leading-relaxed text-white/95 drop-shadow-[0_2px_10px_rgba(15,23,42,0.35)] sm:text-[15px]"
            >
              Manage all your wedding events in one place. Coordinate guests, record cash &amp;
              physical gifts, and keep exact USD &amp; KHR accounting.
            </p>

            <ul className="mt-7 grid gap-3.5">
              <li
                style={{ animationDelay: "160ms" }}
                className="wgms-anim-rise flex items-start gap-3.5 rounded-2xl border border-white/25 bg-white/12 p-4 shadow-[0_18px_40px_-14px_rgba(15,23,42,0.45)] backdrop-blur-md transition-transform duration-300 [transform:translateZ(0)] hover:-translate-y-0.5 hover:[transform:rotateX(1.5deg)_rotateY(-1.5deg)]"
              >
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/18 text-white shadow-inner">
                  <svg
                    aria-hidden="true"
                    className="size-5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="3" y="4" width="18" height="18" rx="3" />
                    <path d="M16 2v4M8 2v4M3 10h18" />
                  </svg>
                </span>
                <div>
                  <p className="text-[15px] font-semibold text-white">Event-Scoped Access</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-white/85">
                    Every session, guest entry, and gift total stays strictly bounded per wedding.
                  </p>
                </div>
              </li>

              <li
                style={{ animationDelay: "230ms" }}
                className="wgms-anim-rise flex items-start gap-3.5 rounded-2xl border border-white/25 bg-white/12 p-4 shadow-[0_18px_40px_-14px_rgba(15,23,42,0.45)] backdrop-blur-md transition-transform duration-300 [transform:translateZ(0)] hover:-translate-y-0.5 hover:[transform:rotateX(1.5deg)_rotateY(-1.5deg)]"
              >
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/18 text-white shadow-inner">
                  <svg
                    aria-hidden="true"
                    className="size-5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <circle cx="9" cy="8" r="3.5" />
                    <path d="M2.5 19a6.5 6.5 0 0 1 13 0" />
                    <circle cx="17.5" cy="9.5" r="2.5" />
                    <path d="M16.5 15.2a5 5 0 0 1 5 3.8" />
                  </svg>
                </span>
                <div>
                  <p className="text-[15px] font-semibold text-white">Dual-Currency Accuracy</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-white/85">
                    Native USD and KHR totals with independent verification and full audit history.
                  </p>
                </div>
              </li>
            </ul>
          </div>
        </Login3DTilt>
      </aside>
    </main>
  );
}
