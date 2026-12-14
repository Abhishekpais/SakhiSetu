import { billFromQuote, type BillSource } from "@/lib/bill";
import { t, type Locale } from "@/lib/i18n";
import { formatRupees } from "@/lib/money";

/**
 * One bill layout for every portal: product cost, raw materials, transport,
 * the platform fee and the total. Amounts may only come from the stored quote.
 */
export function Bill({ locale, quote }: { locale: Locale; quote: BillSource }) {
  const lines = billFromQuote(quote);
  const rows: { label: string; paise: number; strong?: boolean }[] = [
    { label: t(locale, "bill.product"), paise: lines.productPaise },
    { label: t(locale, "bill.materials"), paise: lines.materialPaise },
    { label: t(locale, "bill.transport"), paise: lines.transportPaise },
    { label: t(locale, "bill.price"), paise: lines.pricePaise, strong: true },
    { label: t(locale, "bill.fee", { pct: Math.round((lines.feePaise / Math.max(1, lines.pricePaise)) * 100) }), paise: lines.feePaise },
    { label: t(locale, "bill.total"), paise: lines.totalPaise, strong: true },
  ];

  return (
    <div>
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">{t(locale, "bill.title")}</caption>
        <tbody>
          {rows.map((row, index) => (
            <tr
              key={row.label}
              className={`${
                row.strong ? "border-t-2 border-line bg-[#f6f0e5]" : "border-b border-line"
              } ${index === rows.length - 1 ? "text-base" : ""}`}
            >
              <td className={`px-3 py-2 ${row.strong ? "font-bold" : ""}`}>{row.label}</td>
              <td className={`px-3 py-2 text-right tabular-nums ${row.strong ? "font-bold" : ""}`}>
                {formatRupees(row.paise)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="px-3 py-2 text-sm text-muted">{t(locale, "bill.noFee")}</p>
    </div>
  );
}
