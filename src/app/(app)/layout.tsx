import Link from "next/link";
import { after } from "next/server";
import { maybeCheckpoint } from "@/lib/stock";
import { and, count, eq } from "drizzle-orm";
import { requireSignedIn } from "@/lib/session";
import { db, schema } from "@/db";
import { bottomNavFor, navFor } from "@/lib/nav";
import { navBadges } from "@/lib/nav-badges";
import { roleLabel } from "@/lib/terms";
import { BottomNav, DesktopSidebar, MobileMenu } from "@/components/nav";
import { FeedbackHost, LogoutButton } from "@/components/feedback";
import { APP_VERSION } from "@/lib/version";
import { googleReviewUrl } from "@/lib/google-review";
import { APP_NAME, APP_TAGLINE, MANIMA_LOGO_LIGHT_SVG, MANIMA_NAME, MANIMA_URL } from "@/lib/brand";
import { BrandMark } from "@/components/brandmark";
import { OfflineSync } from "@/components/pwa";
import { PushSync } from "@/components/push";
import { pushPublicKey } from "@/lib/push";
import { NavLoader } from "@/components/navloader";
import { ReadOnlyBanner, ReadOnlyGuard } from "@/components/read-only";
import { fmtDate } from "@/lib/format";
import { PricesButton, PricesHost } from "@/components/price-list";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await requireSignedIn();
  const items = navFor(u);
  const [[{ unread }], [org], badges, [fb]] = await Promise.all([
    db
      .select({ unread: count() })
      .from(schema.notification)
      .where(and(eq(schema.notification.userId, u.selfId), eq(schema.notification.isRead, false))),
    db.select().from(schema.organization).limit(1),
    navBadges(u).catch(() => ({})),
    db.select({ loginCount: schema.user.loginCount, feedbackAt: schema.user.feedbackAt }).from(schema.user).where(eq(schema.user.id, u.selfId)),
  ]);
  // App feedback is asked once per user (from the 2nd login, and at log out) while the Chakra Sevak has it ON.
  const feedbackDue = !u.readOnly && !!org?.feedbackEnabled && u.approvalStatus === "approved" && !!fb && !fb.feedbackAt;
  // After the page is sent: save a stock checkpoint if one is due (never slows the page).
  after(() => maybeCheckpoint().catch(() => {}));
  const place = u.role === "admin" ? "All Dhams" : u.dhamName ?? "No Dham assigned";

  const account = (
    <div className="mt-4 space-y-0.5 border-t border-stone-200 pt-3">
      <Link href="/account" className="block rounded-xl px-3 py-2 text-sm font-medium text-ink-700 transition hover:bg-stone-50 hover:text-ink-900 active:bg-stone-100">
        🔑 My Account &amp; Password
      </Link>
      <Link href="/welcome?again=1" className="block rounded-xl px-3 py-2 text-sm font-medium text-ink-700 transition hover:bg-stone-50 hover:text-ink-900 active:bg-stone-100">
        🧭 Show the guided tour again
      </Link>
      <LogoutButton feedbackDue={feedbackDue} />
    </div>
  );

  const credit = (
    <a href={MANIMA_URL} target="_blank" rel="noopener noreferrer" className="mt-6 flex items-center gap-2.5 rounded-xl bg-navy-900 px-3 py-2.5 transition hover:bg-navy-800">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={MANIMA_LOGO_LIGHT_SVG} alt="" className="h-9 w-12 shrink-0 object-contain drop-shadow-[0_0_6px_rgb(253_177_116/0.45)]" />
      <span className="leading-tight">
        <span className="block text-[10px] uppercase tracking-[0.18em] text-blue-200/60">Developed by</span>
        <span className="block text-xs font-semibold text-white/90">{MANIMA_NAME}</span>
      </span>
    </a>
  );
  const version = (
    <p className="mt-2 px-1 text-center text-[11px] text-ink-500 tabular-nums" data-testid="app-version" title="App version: tell this when asking for help">
      App version {APP_VERSION}
    </p>
  );

  return (
    <PricesHost>
    <div className="app-shell min-h-dvh lg:grid">
      <DesktopSidebar
        items={items}
        brand={
          <Link href="/dashboard" className="flex min-w-0 items-center gap-2.5 px-1">
            <BrandMark size={40} />
            <span className="min-w-0 leading-tight">
              <span className="block font-display text-[15px] font-bold leading-tight text-ink-900">{APP_NAME}</span>
              <span className="mt-0.5 block text-[11px] leading-tight text-ink-500">{APP_TAGLINE}</span>
            </span>
          </Link>
        }
        brandSmall={
          <Link href="/dashboard" aria-label={APP_NAME}>
            <BrandMark size={36} />
          </Link>
        }
        footer={<>{account}{credit}{version}</>}
        badges={badges}
      />

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex min-h-16 items-center justify-between gap-3 border-b border-stone-200/80 bg-white/90 px-3 py-2 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <MobileMenu items={items} badges={badges}>{account}{credit}{version}</MobileMenu>
            <span className="hidden shrink-0 min-[420px]:inline-flex lg:hidden"><BrandMark size={34} /></span>
            <div className="min-w-0">
              <p className="[overflow-wrap:anywhere] font-display text-[15px] font-bold text-ink-900">Hare Krishna, {u.selfName.split(" ")[0]} 🙏</p>
              <p className="[overflow-wrap:anywhere] text-xs font-medium text-ink-500">
                {u.readOnly ? "Darshan Sevak 👁" : roleLabel(u)}{u.isCoSevak ? " (Co-Sevak 🛠)" : ""}{u.isCentral && u.role !== "admin" && !u.readOnly ? " · Central Store" : ""} · {place}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <PricesButton />
            <Link
              href="/notifications"
              className="relative inline-flex h-11 w-11 items-center justify-center rounded-xl border border-stone-200 bg-white text-lg shadow-sm transition hover:border-stone-300 hover:bg-stone-50 active:scale-95 active:bg-stone-100"
              aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
            >
              🔔
              {unread > 0 && (
                <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </Link>
            {u.role === "devotee" && (
              <Link href="/account" className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-stone-200 bg-white text-lg shadow-sm transition hover:border-stone-300 hover:bg-stone-50 active:scale-95 active:bg-stone-100" aria-label="My account">
                👤
              </Link>
            )}
          </div>
        </header>
        {u.readOnly && <><ReadOnlyBanner until={u.accessUntil ? fmtDate(u.accessUntil) : null} level={u.viewAs === "manager" ? `Sector Sevak view · ${u.dhamName ?? ""}` : u.viewAs === "devotee" ? `Devotee view · watching ${u.name}` : "Chakra Sevak view · all Dhams"} /><ReadOnlyGuard /></>}
        {!u.readOnly && <OfflineSync userId={u.id} role={u.role} />}
        {!u.readOnly && <PushSync publicKey={pushPublicKey()} userId={u.selfId} />}
        <main className="mx-auto w-full max-w-[1240px] flex-1 animate-fade-up px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pb-12">
          <NavLoader>{children}</NavLoader>
        </main>
      </div>
      <BottomNav items={bottomNavFor(u)} />
      {!!org?.feedbackEnabled && !u.readOnly && <FeedbackHost due={feedbackDue} loginCount={fb?.loginCount ?? 0} reviewUrl={googleReviewUrl()} />}
    </div>
    </PricesHost>
  );
}
