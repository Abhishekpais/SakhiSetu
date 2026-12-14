import { db } from "./db";
import type { LedgerKind } from "./types";

/**
 * The ledger is append-only: there is no update or delete function here on
 * purpose. A correction is a new event that points at the event it corrects.
 */
export async function appendLedgerEvent(input: {
  shgId: string;
  kind: LedgerKind;
  amountPaise: number;
  memo: string;
  orderId?: string;
  memberId?: string;
  createdBy?: string;
  correctsId?: number;
}): Promise<number> {
  if (!Number.isInteger(input.amountPaise)) throw new Error("ledger amounts must be integer paise");
  const created = await db.ledgerEvent.create({
    data: {
      shgId: input.shgId,
      kind: input.kind,
      amountPaise: input.amountPaise,
      memo: input.memo,
      orderId: input.orderId ?? null,
      memberId: input.memberId ?? null,
      createdBy: input.createdBy ?? null,
      correctsId: input.correctsId ?? null,
    },
  });
  return created.id;
}

/** Signed balance from the event stream. */
export async function ledgerBalance(shgId: string): Promise<number> {
  const rows = await db.ledgerEvent.findMany({ where: { shgId }, select: { amountPaise: true } });
  return rows.reduce((sum, row) => sum + row.amountPaise, 0);
}
