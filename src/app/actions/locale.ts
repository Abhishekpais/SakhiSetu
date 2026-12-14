"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { LOCALE_COOKIE, isLocale } from "@/lib/i18n";

export async function setLocaleAction(formData: FormData): Promise<void> {
  const override = String(formData.get("localeOverride") ?? "").trim();
  const locale = override || String(formData.get("locale") ?? "");
  const rawPath = String(formData.get("path") ?? "/");
  const path = rawPath.startsWith("/") && !rawPath.startsWith("//") ? rawPath : "/";

  if (isLocale(locale)) {
    const store = await cookies();
    store.set(LOCALE_COOKIE, locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  }
  redirect(path);
}
