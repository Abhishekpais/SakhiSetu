import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import { PORTAL_HOME } from "@/lib/types";

export default async function HomePage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  redirect(PORTAL_HOME[user.role]);
}
