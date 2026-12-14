import { headers } from "next/headers";
import { NavShell } from "@/components/NavShell";
import { Sakhi } from "@/components/Sakhi";
import { requireRole } from "@/lib/auth";
import { getLocale } from "@/lib/i18n";
import { buildSakhiLabels } from "@/lib/sakhi-labels";

export default async function BuyerLayout({ children }: { children: React.ReactNode }) {
  const user = await requireRole("BUYER");
  const locale = await getLocale();
  const pathname = (await headers()).get("x-pathname") ?? "/buyer";

  return (
    <NavShell user={user} locale={locale} path={pathname} portal="buyer">
      {children}
      <Sakhi locale={locale} labels={buildSakhiLabels(locale, "BUYER")} />
    </NavShell>
  );
}
