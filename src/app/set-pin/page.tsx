import { requireUser } from "@/lib/auth";
import { getLocale, t } from "@/lib/i18n";
import { PIN_LENGTH } from "@/lib/types";
import { SetPinForm } from "./SetPinForm";

export default async function SetPinPage() {
  const user = await requireUser();
  const locale = await getLocale();
  const digits = PIN_LENGTH[user.role];

  return (
    <main id="main" className="mx-auto max-w-xl px-4 py-8">
      <h1 className="text-2xl font-bold text-ink">{t(locale, "login.setPinTitle")}</h1>
      <p className="mt-1 text-muted">{t(locale, "login.setPinBody")}</p>
      <div className="mt-4 rounded-card border-2 border-line bg-card p-4">
        <SetPinForm
          digits={digits}
          labels={{
            currentPin: t(locale, "login.tempPin"),
            newPin: t(locale, "login.newPin"),
            repeatPin: t(locale, "login.repeatPin"),
            submit: t(locale, "login.setPin"),
            hint: t(locale, "login.pinRule", { digits }),
          }}
        />
      </div>
    </main>
  );
}
