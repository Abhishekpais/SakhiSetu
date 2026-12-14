import { requireApiUser } from "@/lib/api-auth";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * GET /api/shg/bank
 * Returns the latest SHG bank account, UPI ID, and savings pool total directly
 * from the database so Member & Leader views stay live.
 */
export async function GET(): Promise<Response> {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const { user } = auth;
  if (!user.shgId) {
    return Response.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  const [shg, poolAgg] = await Promise.all([
    db.shg.findUnique({
      where: { id: user.shgId },
      select: {
        name: true,
        code: true,
        bankName: true,
        bankAccountHolder: true,
        bankAccount: true,
        bankIfsc: true,
        upiId: true,
      },
    }),
    db.shgDeposit.aggregate({
      where: { shgId: user.shgId },
      _sum: { amountPaise: true },
    }),
  ]);

  if (!shg) {
    return Response.json({ ok: false, error: "NOT_FOUND" }, { status: 404 });
  }

  return Response.json({
    ok: true,
    shg,
    poolTotalPaise: poolAgg._sum.amountPaise ?? 0,
  });
}
