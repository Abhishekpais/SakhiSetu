import { FlashNote } from "@/components/FlashNote";
import { Badge, Card, Table } from "@/components/ui";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";
import { hasExotel } from "@/integrations/exotel";
import { hasTwilioSms } from "@/integrations/twilio";
import { hasSarvam } from "@/integrations/sarvam";
import { hasRazorpay } from "@/integrations/razorpay";
import { hasRazorpayX } from "@/integrations/razorpayx";
import { companionModel } from "@/integrations/companion";
import { testIntegrationAction } from "@/app/actions/ops";

export default async function OpsIntegrationsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  await requireRole("OPS");
  const locale = await getLocale();
  const sp = await searchParams;

  const providers = [
    { slug: "exotel", name: "Exotel Voice", env: "EXOTEL_EXOPHONE", live: hasExotel() },
    { slug: "twilio", name: "Twilio SMS", env: "TWILIO_ACCOUNT_SID", live: hasTwilioSms() },
    { slug: "sarvam", name: "Sarvam AI speech", env: "SARVAM_API_KEY", live: hasSarvam() },
    { slug: "razorpay", name: "Razorpay Payments", env: "RAZORPAY_KEY_ID", live: hasRazorpay() },
    { slug: "razorpayx", name: "RazorpayX Payouts", env: "RAZORPAYX_ACCOUNT_NUMBER", live: hasRazorpayX() },
    { slug: "companion", name: "Agent chat (Sarvam / Gemini)", env: "SARVAM_API_KEY", live: companionModel().available },
  ];

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="text-2xl font-bold text-ink">{t(locale, "ops.integrations.title")}</h1>
      <p className="text-sm text-muted">{t(locale, "ops.integrations.body")}</p>
      <p className="text-sm text-muted">{t(locale, "ops.integrations.signature")}</p>

      <Card>
        <Table columns={[t(locale, "ops.integrations.provider"), t(locale, "ops.integrations.mode"), "Env", ""]}>
          {providers.map((provider) => (
            <tr key={provider.slug} className="border-b border-line last:border-0">
              <td className="px-3 py-2 font-semibold text-ink">{provider.name}</td>
              <td className="px-3 py-2">
                <Badge tone={provider.live ? "success" : "neutral"}>{provider.live ? "sandbox" : "mock"}</Badge>
              </td>
              <td className="px-3 py-2 font-mono text-xs text-muted">{provider.env}</td>
              <td className="px-3 py-2">
                <form action={testIntegrationAction}>
                  <input type="hidden" name="provider" value={provider.slug} />
                  <button type="submit" className="min-h-[44px] rounded-card border-2 border-line bg-white px-3 text-sm font-semibold text-ink">
                    {t(locale, "ops.integrations.test")}
                  </button>
                </form>
              </td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}
