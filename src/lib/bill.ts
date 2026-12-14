/**
 * One place that turns a quote into the lines a bill shows, so the buyer, the
 * leader, the member and Ops read exactly the same numbers.
 *
 * product cost (making charge + the group's margin)
 * + raw materials
 * + transportation
 * = price the SHG receives
 * + platform fee (never taken from member pay)
 * = total the buyer pays
 */

export type BillSource = {
  materialPaise: number;
  labourPaise: number;
  transportPaise?: number | null;
  marginPaise: number;
  pricePaise: number;
  feePaise: number;
  totalPaise: number;
};

export type BillLines = {
  productPaise: number;
  materialPaise: number;
  transportPaise: number;
  marginPaise: number;
  pricePaise: number;
  feePaise: number;
  totalPaise: number;
};

export function billFromQuote(source: BillSource): BillLines {
  const materialPaise = source.materialPaise ?? 0;
  const labourPaise = source.labourPaise ?? 0;
  const transportPaise = source.transportPaise ?? 0;
  const marginPaise = source.marginPaise ?? 0;
  return {
    // What the group earns for making the goods: piece work plus its margin.
    productPaise: labourPaise + marginPaise,
    materialPaise,
    transportPaise,
    marginPaise,
    pricePaise: source.pricePaise,
    feePaise: source.feePaise,
    totalPaise: source.totalPaise,
  };
}

/** The bill must always add up: product + materials + transport + fee = total. */
export function billBalances(lines: BillLines): boolean {
  return (
    lines.productPaise + lines.materialPaise + lines.transportPaise + lines.feePaise === lines.totalPaise
  );
}

export type PaymentRow = { kind: string; status: string; amountPaise: number };

export function paidFromPayments(payments: PaymentRow[]) {
  const advancePaid = payments.some((row) => row.kind === "ADVANCE" && row.status === "PAID");
  const balancePaid = payments.some((row) => row.kind === "BALANCE" && row.status === "PAID");
  const paidPaise = payments
    .filter((row) => row.status === "PAID")
    .reduce((sum, row) => sum + row.amountPaise, 0);
  return { advancePaid, balancePaid, paidPaise };
}

/**
 * Member pay = verified units x piece rate. The rate is the order's labour
 * budget spread over the ordered units, so the slips can never pay out more
 * than the labour budget even when verification runs over.
 */
export function paySlipRows(
  unitsByMember: Record<string, number>,
  labourPaise: number,
  orderUnits: number,
): { memberId: string; units: number; ratePaise: number; amountPaise: number }[] {
  if (orderUnits <= 0) return [];
  const ratePaise = Math.floor(labourPaise / orderUnits);
  return Object.entries(unitsByMember)
    .filter(([, units]) => units > 0)
    .map(([memberId, units]) => ({ memberId, units, ratePaise, amountPaise: units * ratePaise }));
}
