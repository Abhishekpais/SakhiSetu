import type { ReactNode } from "react";
import { t, type Locale } from "@/lib/i18n";
import { NAV } from "@/lib/nav";
import type { AuthUser } from "@/lib/session";
import { LanguageSwitch } from "./LanguageSwitch";
import { OfflineBanner } from "./OfflineBanner";
import { PortalNav } from "./PortalNav";
import { QueueSync } from "./QueueSync";
import { SignOutButton } from "./SignOutButton";

export function NavShell({
  user,
  locale,
  path,
  portal,
  children,
}: {
  user: AuthUser;
  locale: Locale;
  path: string;
  portal?: string;
  children: ReactNode;
}) {
  const items = NAV[user.role];
  const isMember = user.role === "MEMBER";
  const roleHome = `/${user.role.toLowerCase()}`;
  const labels = Object.fromEntries(items.map((item) => [item.labelKey, t(locale, item.labelKey)]));

  if (isMember) {
    return (
      <div data-portal={portal ?? "member"} className="min-h-screen bg-paper text-ink">
        <OfflineBanner message={t(locale, "common.offline")} ownerId={user.id} />
        <QueueSync ownerId={user.id} />
        <header className="sticky top-0 z-20 border-b border-line bg-card">
          <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-teal text-lg font-bold text-white shadow-xs"
              >
                स
              </span>
              <div>
                <p className="font-display font-bold leading-tight text-ink">{t(locale, "common.appName")}</p>
                <p className="text-xs text-muted">
                  {t(locale, "common.member")} · {user.displayName}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <LanguageSwitch locale={locale} path={path} />
              <SignOutButton
                label={t(locale, "common.signOut")}
                confirmMessage={t(locale, "common.signOutConfirm")}
                confirmLabel={t(locale, "common.signOut")}
                cancelLabel={t(locale, "common.cancel")}
                variant="pill"
              />
            </div>
          </div>
          <nav aria-label="Portal" className="mx-auto max-w-4xl overflow-x-auto px-3 pb-2.5">
            <PortalNav items={items} roleHome={roleHome} labels={labels} variant="member" />
          </nav>
        </header>
        <main id="main" className="mx-auto max-w-4xl px-4 py-5 pb-20">
          {children}
        </main>
      </div>
    );
  }

  // Enterprise Stitch Layout: persistent 256px left rail on desktop + mobile top bar
  return (
    <div data-portal={portal ?? user.role.toLowerCase()} className="min-h-screen bg-paper text-ink">
      <OfflineBanner message={t(locale, "common.offline")} ownerId={user.id} />
      <QueueSync ownerId={user.id} />

      <div className="flex min-h-screen flex-col lg:flex-row">
        {/* Desktop 256px Navigation Rail */}
        <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[256px] lg:shrink-0 lg:flex-col lg:justify-between lg:overflow-y-auto lg:border-r lg:border-line lg:bg-card">
          <div>
            <div className="flex items-center gap-3 border-b border-line px-4 py-4">
              <span
                aria-hidden="true"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-teal text-lg font-bold text-white"
              >
                स
              </span>
              <div className="min-w-0">
                <p className="font-display truncate text-base font-bold text-ink">{t(locale, "common.appName")}</p>
                <p className="truncate text-xs text-muted">{t(locale, `common.${user.role.toLowerCase()}`)}</p>
              </div>
            </div>

            <nav aria-label="Portal" className="p-3">
              <PortalNav items={items} roleHome={roleHome} labels={labels} variant="rail" />
            </nav>
          </div>

          <div className="border-t border-line p-4">
            <div className="mb-3 rounded-[10px] bg-surface-low px-3 py-2.5">
              <p className="truncate text-sm font-semibold text-ink">{user.displayName}</p>
              <p className="font-mono truncate text-xs text-muted">{user.loginId}</p>
            </div>
            <div className="flex flex-col gap-2">
              <LanguageSwitch locale={locale} path={path} />
              <SignOutButton
                label={t(locale, "common.signOut")}
                confirmMessage={t(locale, "common.signOutConfirm")}
                confirmLabel={t(locale, "common.signOut")}
                cancelLabel={t(locale, "common.cancel")}
                variant="rail"
              />
            </div>
          </div>
        </aside>

        {/* Mobile / Tablet Header */}
        <header className="border-b border-line bg-card lg:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-teal text-lg font-bold text-white"
              >
                स
              </span>
              <div>
                <p className="font-display font-bold leading-tight text-ink">{t(locale, "common.appName")}</p>
                <p className="text-xs text-muted">
                  {t(locale, `common.${user.role.toLowerCase()}`)} · {user.displayName}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <LanguageSwitch locale={locale} path={path} />
              <SignOutButton
                label={t(locale, "common.signOut")}
                confirmMessage={t(locale, "common.signOutConfirm")}
                confirmLabel={t(locale, "common.signOut")}
                cancelLabel={t(locale, "common.cancel")}
                variant="pill"
              />
            </div>
          </div>
          <nav aria-label="Portal mobile" className="overflow-x-auto px-3 pb-2.5">
            <PortalNav items={items} roleHome={roleHome} labels={labels} variant="mobile" />
          </nav>
        </header>

        {/* Main Workspace */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Desktop Top Bar with always-visible Sign Out */}
          <header className="sticky top-0 z-20 hidden items-center justify-between gap-3 border-b border-line bg-card px-6 py-2.5 lg:flex">
            <p className="text-xs font-semibold text-muted">
              {t(locale, `common.${user.role.toLowerCase()}`)} ·{" "}
              <span className="text-ink">{user.displayName}</span>
            </p>
            <div className="flex items-center gap-2">
              <LanguageSwitch locale={locale} path={path} />
              <SignOutButton
                label={t(locale, "common.signOut")}
                confirmMessage={t(locale, "common.signOutConfirm")}
                confirmLabel={t(locale, "common.signOut")}
                cancelLabel={t(locale, "common.cancel")}
                variant="pill"
              />
            </div>
          </header>

          <main id="main" className="min-w-0 flex-1 px-4 py-6 pb-20 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-6xl">{children}</div>
          </main>
        </div>
      </div>
    </div>
  );
}
