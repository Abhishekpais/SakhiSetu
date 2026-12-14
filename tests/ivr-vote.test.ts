import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/ivr/vote/route";
import { db } from "@/lib/db";

type StoredVote = {
  id: string;
  orderId: string;
  callerPhone: string;
  callId: string;
  answer: "YES" | "NO";
};

const orders = new Map<string, { id: string; ivrYesVotes: number; ivrNoVotes: number }>();
const votes = new Map<string, StoredVote>();
let forceDbError = false;

vi.mock("@/lib/db", () => ({
  db: {
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
      if (forceDbError) throw new Error("DB_CONNECTION_LOST");
      const tx = {
        order: {
          findUnique: async ({ where }: { where: { id: string } }) => orders.get(where.id) ?? null,
          update: async ({
            where,
            data,
          }: {
            where: { id: string };
            data: { ivrYesVotes: number; ivrNoVotes: number };
          }) => {
            const existing = orders.get(where.id);
            if (!existing) throw new Error("NOT_FOUND");
            const updated = { ...existing, ...data };
            orders.set(where.id, updated);
            return updated;
          },
        },
        ivrVote: {
          upsert: async ({
            where,
            update,
            create,
          }: {
            where: { orderId_callerPhone: { orderId: string; callerPhone: string } };
            update: { answer: "YES" | "NO"; callId: string };
            create: Omit<StoredVote, "id">;
          }) => {
            const key = `${where.orderId_callerPhone.orderId}:${where.orderId_callerPhone.callerPhone}`;
            const existing = votes.get(key);
            const row: StoredVote = existing
              ? { ...existing, ...update }
              : { id: `vote_${votes.size + 1}`, ...create };
            votes.set(key, row);
            return row;
          },
          count: async ({ where }: { where: { orderId: string; answer: "YES" | "NO" } }) => {
            let total = 0;
            for (const v of votes.values()) {
              if (v.orderId === where.orderId && v.answer === where.answer) total += 1;
            }
            return total;
          },
        },
      };
      return fn(tx);
    }),
  },
}));

function makeRequest(body: Record<string, string>) {
  return new Request("http://127.0.0.1:3000/api/ivr/vote", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
  });
}

describe("POST /api/ivr/vote", () => {
  beforeEach(() => {
    orders.clear();
    votes.clear();
    forceDbError = false;
    orders.set("ord_1", { id: "ord_1", ivrYesVotes: 0, ivrNoVotes: 0 });
    vi.clearAllMocks();
  });

  it("records YES when digit 1 is pressed and increments yes total", async () => {
    const res = await POST(
      makeRequest({ orderId: "ord_1", callerPhone: "+916364759251", callId: "call_1", Digits: "1" }),
    );
    const json = (await res.json()) as { ok: boolean; message: string; vote: { answer: string; yesVotes: number; noVotes: number } };

    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.message).toBe("Thank you, your response has been recorded.");
    expect(json.vote).toMatchObject({ answer: "YES", yesVotes: 1, noVotes: 0 });
    expect(orders.get("ord_1")?.ivrYesVotes).toBe(1);
  });

  it("records NO when digit 2 is pressed and increments no total", async () => {
    const res = await POST(
      makeRequest({ orderId: "ord_1", callerPhone: "+917019203143", callId: "call_2", Digits: "2" }),
    );
    const json = (await res.json()) as { ok: boolean; vote: { answer: string; yesVotes: number; noVotes: number } };

    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.vote).toMatchObject({ answer: "NO", yesVotes: 0, noVotes: 1 });
    expect(orders.get("ord_1")?.ivrNoVotes).toBe(1);
  });

  it("rejects an invalid digit and requests retry", async () => {
    const res = await POST(
      makeRequest({ orderId: "ord_1", callerPhone: "+916364759251", callId: "call_3", Digits: "9" }),
    );
    const json = (await res.json()) as { ok: boolean; retry: boolean; message: string };

    expect(res.status).toBe(400);
    expect(json.ok).toBe(false);
    expect(json.retry).toBe(true);
    expect(json.message).toBe("We did not receive a valid input.");
  });

  it("rejects empty input (no input) and requests retry", async () => {
    const res = await POST(
      makeRequest({ orderId: "ord_1", callerPhone: "+916364759251", callId: "call_4", Digits: "" }),
    );
    const json = (await res.json()) as { ok: boolean; retry: boolean; message: string };

    expect(res.status).toBe(400);
    expect(json.ok).toBe(false);
    expect(json.retry).toBe(true);
  });

  it("enforces one vote per caller per order and updates totals on duplicate vote", async () => {
    await POST(
      makeRequest({ orderId: "ord_1", callerPhone: "+916364759251", callId: "call_5a", Digits: "1" }),
    );
    const res2 = await POST(
      makeRequest({ orderId: "ord_1", callerPhone: "+916364759251", callId: "call_5b", Digits: "2" }),
    );
    const json2 = (await res2.json()) as { ok: boolean; vote: { answer: string; yesVotes: number; noVotes: number } };

    expect(res2.status).toBe(200);
    expect(json2.vote).toMatchObject({ answer: "NO", yesVotes: 0, noVotes: 1 });
    expect(votes.size).toBe(1);
    expect(orders.get("ord_1")?.ivrYesVotes).toBe(0);
    expect(orders.get("ord_1")?.ivrNoVotes).toBe(1);
  });

  it("handles database failures safely without crashing", async () => {
    forceDbError = true;
    const res = await POST(
      makeRequest({ orderId: "ord_1", callerPhone: "+916364759251", callId: "call_6", Digits: "1" }),
    );
    const json = (await res.json()) as { ok: boolean; message: string };

    expect(res.status).toBe(500);
    expect(json.ok).toBe(false);
    expect(json.message).toBe("Sorry, something went wrong.");
    expect(db.$transaction).toHaveBeenCalledTimes(1);
  });
});
