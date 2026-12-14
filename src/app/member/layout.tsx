import { requireRole } from "@/lib/auth";
import { getLocale } from "@/lib/i18n";
import { NavShell } from "@/components/NavShell";
import { Sakhi } from "@/components/Sakhi";
import { buildSakhiLabels } from "@/lib/sakhi-labels";
import { headers } from "next/headers";

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const user = await requireRole("MEMBER");
  const locale = await getLocale();
  const pathname = (await headers()).get("x-pathname") ?? "/member";

  return (
    <NavShell user={user} locale={locale} path={pathname} portal="member">
      {children}
      <Sakhi locale={locale} labels={buildSakhiLabels(locale, "MEMBER")} />
    </NavShell>
  );
}
