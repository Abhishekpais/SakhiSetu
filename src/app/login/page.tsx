import Link from "next/link";
import { redirect } from "next/navigation";
import { AudioButton } from "@/components/AudioButton";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { getLocale, t } from "@/lib/i18n";
import { getSessionUser } from "@/lib/session";
import { PORTAL_HOME } from "@/lib/types";
import { LoginForm } from "./LoginForm";

export default async function LoginPage() {
  const locale = await getLocale();
  const session = await getSessionUser();
  if (session) redirect(PORTAL_HOME[session.role]);

  const intro = t(locale, "login.subtitle");

  return (
    <main id="main" className="min-h-screen bg-paper">
      <div className="mx-auto grid min-h-screen max-w-7xl lg:grid-cols-[1.05fr_0.95fr]">
        <aside className="flex flex-col justify-between border-b border-line bg-teal px-6 py-8 text-white lg:border-b-0 lg:border-r lg:px-10 lg:py-12">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-white/15 text-2xl font-bold text-white ring-1 ring-white/25"
              >
                स
              </span>
              <div>
                <p className="font-display text-lg font-bold leading-tight text-white">{t(locale, "common.appName")}</p>
                <p className="text-sm text-white/80">{t(locale, "common.tagline")}</p>
              </div>
            </div>
          </div>

          <div className="my-8 max-w-lg">
            <div className="mb-6 overflow-hidden rounded-[12px] border border-white/20 shadow-md">
              <img
                src="/images/login-hero.jpg"
                alt="Rural women artisans stitching cotton garments together in a sunlit community workshop"
                className="h-52 w-full object-cover sm:h-60"
              />
            </div>
            <h2 className="font-display text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl">
              {t(locale, "common.tagline")}
            </h2>
            <p className="mt-3 text-base text-white/85">{intro}</p>
            <div className="mt-6 flex flex-wrap items-center gap-2 text-sm">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3.5 py-1 font-semibold text-white">
                <span aria-hidden="true">✓</span>
                {t(locale, "common.noOtp")}
              </span>
              <span className="inline-flex items-center gap-2 rounded-full border border-marigold/60 bg-gold-soft/15 px-3.5 py-1 font-semibold text-gold-soft">
                <span aria-hidden="true">⌘</span>
                {t(locale, "login.portalHint")}
              </span>
            </div>
          </div>

          <div className="max-w-md rounded-[12px] border border-white/15 bg-white/10 p-4 backdrop-blur-xs">
            <p className="font-display text-sm font-bold text-white">{t(locale, "login.demoTitle")}</p>
            <p className="mt-1 font-mono text-xs leading-relaxed text-white/85">{t(locale, "login.demoBody")}</p>
          </div>
        </aside>

        <section className="flex flex-col justify-center px-4 py-8 sm:px-6">
          <div className="mx-auto w-full max-w-md rounded-[16px] border border-line bg-card p-4 shadow-[0_1px_3px_rgba(27,28,25,0.04)] sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h1 className="font-display text-2xl font-bold tracking-tight text-ink">{t(locale, "login.title")}</h1>
              <LanguageSwitch locale={locale} path="/login" />
            </div>

            <div className="mt-2">
              <AudioButton text={`${t(locale, "login.title")}. ${intro}`} locale={locale} label={t(locale, "common.speak")} />
            </div>

            <div className="mt-6">
              <LoginForm
                locale={locale}
                labels={{
                  loginId: t(locale, "common.loginId"),
                  loginIdHint: t(locale, "login.loginIdHint"),
                  placeholder: t(locale, "login.loginIdPlaceholder"),
                  pinPrompt: t(locale, "login.pinPromptRange"),
                  pinLengths: t(locale, "login.pinLengths"),
                  submit: t(locale, "common.continue"),
                  listen: t(locale, "common.speak"),
                }}
              />
            </div>

            <p className="mt-6 border-t border-line pt-4 text-center text-sm">
              <Link href="/register" className="font-semibold text-teal underline">
                {t(locale, "login.register")}
              </Link>
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
