import { headers } from "next/headers";
import { NavShell } from "@/components/NavShell";
import { Sakhi } from "@/components/Sakhi";
import { requireRole } from "@/lib/auth";
import { getLocale } from "@/lib/i18n";
import { buildSakhiLabels } from "@/lib/sakhi-labels";

export default async function LeaderLayout({ children }: { children: React.ReactNode }) {
  const user = await requireRole("LEADER");
  const locale = await getLocale();
  const pathname = (await headers()).get("x-pathname") ?? "/leader";

  return (
    <NavShell user={user} locale={locale} path={pathname} portal="leader">
      {children}
      <Sakhi locale={locale} labels={buildSakhiLabels(locale, "LEADER")} />
    </NavShell>
  );
}
