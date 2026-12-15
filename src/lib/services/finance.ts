import { db } from "@/lib/db";

export type MonthlyFinancePoint = {
  monthKey: string;
  label: string;
  revenuePaise: number;
  expensePaise: number;
  profitPaise: number;
  orderCount: number;
};

export type MemberContributionRow = {
  memberId: string;
  memberNo: number;
  name: string;
  verifiedUnits: number;
  earnedPaise: number;
  sharePct: number;
  votesCast: number;
};

export type ShgFinancialSummary = {
  totalOrders: number;
  completedOrders: number;
  activeOrders: number;
  totalSalesPaise: number;
  receivedPaymentsPaise: number;
  pendingBuyerPaymentsPaise: number;
  pendingMemberPayoutsPaise: number;
  rawMaterialCostPaise: number;
  labourCostPaise: number;
  otherExpensesPaise: number;
  totalRecordedExpensesPaise: number;
  monthlyRevenuePaise: number;
  monthlyProfitPaise: number;
  netProfitPaise: number;
  growthPct: number | null;
  monthlySeries: MonthlyFinancePoint[];
  memberContributions: MemberContributionRow[];
};

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(date: Date): string {
  return `${MONTH_SHORT[date.getMonth()]} ${String(date.getFullYear()).slice(-2)}`;
}

/**
 * Aggregates live financial transparency, P&L, monthly growth, and member contributions
 * for an SHG directly from Orders, Payments, Quotes, Expenses, PaySlips, and TaskUpdates.
 */
export async function getShgFinancialSummary(shgId: string): Promise<ShgFinancialSummary> {
  const [orders, expenses, members] = await Promise.all([
    db.order.findMany({
      where: { shgId },
      include: { quote: true, invoice: true },
      orderBy: { createdAt: "asc" },
    }),
    db.shgExpense.findMany({
      where: { shgId },
      orderBy: { incurredAt: "asc" },
    }),
    db.member.findMany({
      where: { shgId, active: true },
      include: {
        taskUpdates: {
          where: { status: "VERIFIED" },
          include: { order: { select: { units: true, quote: { select: { labourPaise: true } } } } },
        },
        paySlips: true,
        ballots: true,
      },
      orderBy: { memberNo: "asc" },
    }),
  ]);
  const [payments, paySlips] = await Promise.all([
    db.payment.findMany({
      where: { order: { shgId }, status: { in: ["PAID", "CAPTURED"] } },
      select: { amountPaise: true, createdAt: true },
    }),
    db.paySlip.findMany({
      where: { order: { shgId }, status: { not: "PAID" } },
      select: { amountPaise: true },
    }),
  ]);

  const validOrders = orders.filter((o) => !["DRAFT", "VOTE_REJECTED"].includes(o.status));
  const completedOrders = validOrders.filter((o) => ["DELIVERED", "PAYOUT_READY", "CLOSED"].includes(o.status));
  const activeOrders = validOrders.filter((o) => !["DELIVERED", "PAYOUT_READY", "CLOSED"].includes(o.status));

  const totalSalesPaise = validOrders.reduce((sum, o) => sum + o.pricePaise, 0);
  const receivedPaymentsPaise = payments.reduce((sum, p) => sum + p.amountPaise, 0);

  const pendingBuyerPaymentsPaise = validOrders.reduce((sum, o) => {
    if (!o.invoice || o.status === "CLOSED") return sum;
    if (o.invoice.status === "PAID") return sum;
    if (o.invoice.status === "ADVANCE_PAID") return sum + o.invoice.balancePaise;
    return sum + o.invoice.advancePaise + o.invoice.balancePaise;
  }, 0);

  const pendingMemberPayoutsPaise = paySlips.reduce((sum, s) => sum + s.amountPaise, 0);

  const quoteMaterialPaise = validOrders.reduce((sum, o) => sum + (o.quote?.materialPaise ?? 0), 0);
  const quoteLabourPaise = validOrders.reduce((sum, o) => sum + (o.quote?.labourPaise ?? 0), 0);

  let expRawMaterial = 0;
  let expLabour = 0;
  let expOther = 0;
  for (const exp of expenses) {
    if (exp.category === "RAW_MATERIAL") expRawMaterial += exp.amountPaise;
    else if (exp.category === "LABOUR") expLabour += exp.amountPaise;
    else expOther += exp.amountPaise;
  }

  const rawMaterialCostPaise = Math.max(quoteMaterialPaise, expRawMaterial);
  const labourCostPaise = Math.max(quoteLabourPaise, expLabour);
  const otherExpensesPaise = expOther;
  const totalRecordedExpensesPaise = expenses.reduce((sum, e) => sum + e.amountPaise, 0);
  const estimatedCostPaise = rawMaterialCostPaise + labourCostPaise + otherExpensesPaise;
  const netProfitPaise = totalSalesPaise - estimatedCostPaise;

  // Build 6-month series ending in current month
  const now = new Date();
  const buckets = new Map<string, MonthlyFinancePoint>();
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = monthKey(d);
    buckets.set(key, {
      monthKey: key,
      label: monthLabel(d),
      revenuePaise: 0,
      expensePaise: 0,
      profitPaise: 0,
      orderCount: 0,
    });
  }

  for (const order of validOrders) {
    const key = monthKey(order.createdAt);
    const pt = buckets.get(key);
    if (pt) {
      pt.revenuePaise += order.pricePaise;
      pt.orderCount += 1;
      const orderCost = (order.quote?.materialPaise ?? 0) + (order.quote?.labourPaise ?? 0) + (order.quote?.transportPaise ?? 0);
      pt.expensePaise += orderCost;
    }
  }
  for (const exp of expenses) {
    const key = monthKey(exp.incurredAt);
    const pt = buckets.get(key);
    if (pt) {
      pt.expensePaise += exp.amountPaise;
    }
  }
  const monthlySeries = Array.from(buckets.values()).map((pt) => ({
    ...pt,
    profitPaise: pt.revenuePaise - pt.expensePaise,
  }));

  const currentMonth = monthlySeries[monthlySeries.length - 1];
  const prevMonth = monthlySeries[monthlySeries.length - 2];
  const monthlyRevenuePaise = currentMonth?.revenuePaise ?? 0;
  const monthlyProfitPaise = currentMonth?.profitPaise ?? 0;
  const growthPct =
    prevMonth && prevMonth.revenuePaise > 0
      ? Math.round(((monthlyRevenuePaise - prevMonth.revenuePaise) / prevMonth.revenuePaise) * 100)
      : null;

  const rawMembers = members.map((m) => {
    const verifiedUnits = m.taskUpdates.reduce((sum, u) => sum + u.units, 0);
    const slipOrderIds = new Set(m.paySlips.map((s) => s.orderId));
    const paidFromSlips = m.paySlips.reduce((sum, s) => sum + s.amountPaise, 0);
    const activeEarned = m.taskUpdates
      .filter((u) => !slipOrderIds.has(u.orderId))
      .reduce((sum, u) => {
        const rate =
          u.ratePaise > 0
            ? u.ratePaise
            : Math.floor((u.order.quote?.labourPaise ?? 0) / Math.max(1, u.order.units));
        return sum + u.units * rate;
      }, 0);
    return {
      memberId: m.id,
      memberNo: m.memberNo,
      name: m.name,
      verifiedUnits,
      earnedPaise: paidFromSlips + activeEarned,
      votesCast: m.ballots.length,
    };
  });

  const totalMemberEarned = rawMembers.reduce((sum, m) => sum + m.earnedPaise, 0);
  const memberContributions: MemberContributionRow[] = rawMembers.map((m) => ({
    ...m,
    sharePct: totalMemberEarned > 0 ? Math.round((m.earnedPaise / totalMemberEarned) * 100) : 0,
  }));

  return {
    totalOrders: validOrders.length,
    completedOrders: completedOrders.length,
    activeOrders: activeOrders.length,
    totalSalesPaise,
    receivedPaymentsPaise,
    pendingBuyerPaymentsPaise,
    pendingMemberPayoutsPaise,
    rawMaterialCostPaise,
    labourCostPaise,
    otherExpensesPaise,
    totalRecordedExpensesPaise,
    monthlyRevenuePaise,
    monthlyProfitPaise,
    netProfitPaise,
    growthPct,
    monthlySeries,
    memberContributions,
  };
}
