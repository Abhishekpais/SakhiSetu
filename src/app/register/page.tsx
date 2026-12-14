import Link from "next/link";
import { redirect } from "next/navigation";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { getLocale, t } from "@/lib/i18n";
import { getSessionUser } from "@/lib/session";
import { PIN_LENGTH, PORTAL_HOME } from "@/lib/types";
import { RegisterForm } from "./RegisterForm";

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ shg?: string; role?: string }>;
}) {
  const locale = await getLocale();
  const session = await getSessionUser();
  if (session) redirect(PORTAL_HOME[session.role]);
  const sp = await searchParams;
  const initialRole = sp.role === "LEADER" || sp.role === "BUYER" ? sp.role : "MEMBER";
  const initialGroupCode = (sp.shg ?? "").trim().toUpperCase();

  return (
    <main id="main" className="min-h-screen bg-paper">
      <div className="mx-auto grid min-h-screen max-w-6xl lg:grid-cols-[0.85fr_1.15fr]">
        <aside className="flex flex-col justify-between border-b-2 border-line px-6 py-8 lg:border-b-0 lg:border-r-2">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="flex h-12 w-12 items-center justify-center rounded-card bg-teal text-2xl font-bold text-white"
            >
              स
            </span>
            <div>
              <p className="text-lg font-bold leading-tight text-ink">{t(locale, "common.appName")}</p>
              <p className="text-sm text-muted">{t(locale, "common.tagline")}</p>
            </div>
          </div>

          <div className="my-8 max-w-sm">
            <h1 className="text-3xl font-bold leading-tight tracking-tight text-ink sm:text-4xl">
              {t(locale, "register.title")}
            </h1>
            <p className="mt-3 text-base text-ink">{t(locale, "register.subtitle")}</p>
            <p className="mt-4 inline-flex items-center gap-2 rounded-pill border border-teal bg-white px-3 py-1 text-sm font-semibold text-teal">
              <span aria-hidden="true">✓</span>
              {t(locale, "common.noOtp")}
            </p>
          </div>

          <p className="text-sm text-muted">{t(locale, "common.tagline")}</p>
        </aside>

        <section className="px-6 py-8">
          <div className="mb-4 flex justify-end">
            <LanguageSwitch locale={locale} path="/register" />
          </div>
          <div className="mx-auto max-w-xl">
            <RegisterForm
              initial={{ values: { role: initialRole, groupCode: initialGroupCode } }}
              labels={{
                roles: [
                  { value: "MEMBER", label: t(locale, "register.roles.MEMBER"), digits: PIN_LENGTH.MEMBER },
                  { value: "LEADER", label: t(locale, "register.roles.LEADER"), digits: PIN_LENGTH.LEADER },
                  { value: "BUYER", label: t(locale, "register.roles.BUYER"), digits: PIN_LENGTH.BUYER },
                ],
                role: t(locale, "register.role"),
                name: t(locale, "register.name"),
                phone: t(locale, "register.phone"),
                phoneHint: t(locale, "register.phoneHint"),
                loginId: t(locale, "register.loginId"),
                loginIdHint: t(locale, "register.loginIdHint"),
                pin: t(locale, "register.pin"),
                pinHint: t(locale, "register.pinHint"),
                groupCode: t(locale, "register.groupCode"),
                groupCodeHint: t(locale, "register.groupCodeHint"),
                newGroup: t(locale, "register.newGroup"),
                groupName: t(locale, "register.groupName"),
                village: t(locale, "register.village"),
                org: t(locale, "register.org"),
                contact: t(locale, "register.contact"),
                submit: t(locale, "register.submit"),
                pending: "…",
              }}
            />
            <p className="mt-4 text-center text-sm">
              <Link href="/login" className="font-semibold text-teal underline">
                {t(locale, "register.haveAccount")}
              </Link>
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
