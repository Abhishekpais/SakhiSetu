import { headers } from "next/headers";
import { NavShell } from "@/components/NavShell";
import { Sakhi } from "@/components/Sakhi";
import { requireRole } from "@/lib/auth";
import { getLocale } from "@/lib/i18n";
import { buildSakhiLabels } from "@/lib/sakhi-labels";

export default async function OpsLayout({ children }: { children: React.ReactNode }) {
  const user = await requireRole("OPS");
  const locale = await getLocale();
  const pathname = (await headers()).get("x-pathname") ?? "/ops";

  return (
    <NavShell user={user} locale={locale} path={pathname} portal="ops">
      {children}
      <Sakhi locale={locale} labels={buildSakhiLabels(locale, "OPS")} />
    </NavShell>
  );
}
