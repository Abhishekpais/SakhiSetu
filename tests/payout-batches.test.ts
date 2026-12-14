import { describe, expect, it, vi, beforeEach } from "vitest";
import { formatDateIN, maskBankAccount } from "@/lib/date";
import type { AuthUser } from "@/lib/session";

const mockBatch = {
  id: "batch_1",
  shgId: "shg_1",
  status: "DRAFT",
  totalNetPaise: 50000,
};

const mockItem = {
  id: "item_1",
  batchId: "batch_1",
  memberId: "mem_1",
  netPaise: 50000,
  adjustmentPaise: 0,
  batch: { id: "batch_1", shgId: "shg_1", status: "FINALIZED" },
};

vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));

vi.mock("@/lib/db", () => ({
  db: {
    payoutBatch: {
      findUnique: vi.fn(async () => mockBatch),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...mockBatch, ...data })),
    },
    payoutBatchItem: {
      findUnique: vi.fn(async () => mockItem),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...mockItem, ...data })),
      aggregate: vi.fn(async () => ({ _sum: { netPaise: 0 } })),
    },
    payment: { aggregate: vi.fn(async () => ({ _sum: { amountPaise: 20000 } })) },
    shgDeposit: { aggregate: vi.fn(async () => ({ _sum: { amountPaise: 0 } })) },
    payout: { aggregate: vi.fn(async () => ({ _sum: { amountPaise: 0 } })) },
  },
}));

import {
  addBatchAdjustment,
  finalizePayoutBatch,
  recordBatchTransferStatus,
} from "@/lib/services/payout-batches";

const leader: AuthUser = {
  id: "usr_leader",
  role: "LEADER",
  loginId: "KA-0412-01",
  mustChangePin: false,
  displayName: "Lakshmi Devi",
  shgId: "shg_1",
};

describe("Indian date, bank masking & payout batch guardrails", () => {
  beforeEach(() => {
    mockBatch.status = "DRAFT";
    mockBatch.totalNetPaise = 50000;
  });

  it("formats dates in DD/MM/YYYY and masks bank accounts to XXXX1234", () => {
    expect(formatDateIN(new Date("2026-12-05T10:00:00Z"))).toBe("05/12/2026");
    expect(maskBankAccount("123456789012")).toBe("XXXX9012");
    expect(maskBankAccount("")).toBe("XXXX");
  });

  it("requires an explicit reason for batch adjustments and blocks finalized batches", async () => {
    await expect(
      addBatchAdjustment({ batchId: "batch_1", memberId: "mem_1", amountPaise: -500, reason: "  ", actor: leader }),
    ).rejects.toThrow("ADJUSTMENT_REASON_REQUIRED");

    mockBatch.status = "FINALIZED";
    await expect(
      addBatchAdjustment({ batchId: "batch_1", memberId: "mem_1", amountPaise: -500, reason: "Advance", actor: leader }),
    ).rejects.toThrow("BLOCKED:batch is finalized");
  });

  it("blocks finalization when net payouts exceed available SHG funds", async () => {
    await expect(
      finalizePayoutBatch({ batchId: "batch_1", actor: leader }),
    ).rejects.toThrow("BLOCKED:insufficient available SHG funds");
  });

  it("requires UTR for PAID and failureReason for FAILED manual transfers", async () => {
    await expect(
      recordBatchTransferStatus({ itemId: "item_1", status: "PAID", utr: "", actor: leader }),
    ).rejects.toThrow("UTR_REQUIRED");

    const paid = await recordBatchTransferStatus({
      itemId: "item_1",
      status: "PAID",
      utr: "UTR123456",
      actor: leader,
    });
    expect(paid.transferStatus).toBe("PAID");
    expect(paid.utr).toBe("UTR123456");

    await expect(
      recordBatchTransferStatus({ itemId: "item_1", status: "FAILED", failureReason: "", actor: leader }),
    ).rejects.toThrow("FAILURE_REASON_REQUIRED");
  });
});
