import { db } from "./db";

export type PolicyValues = {
  feePct: number;
  quorumPct: number;
  voteWindowHours: number;
  valueLimitPaise: number;
  marginPct: number;
  advanceMinPct: number;
  advanceMaxPct: number;
};

export const DEFAULT_POLICY: PolicyValues = {
  feePct: 5,
  quorumPct: 60,
  voteWindowHours: 24,
  valueLimitPaise: 5_000_000, // ₹50,000
  marginPct: 20,
  advanceMinPct: 30,
  advanceMaxPct: 50,
};

export async function getPolicy(): Promise<PolicyValues> {
  const row = await db.policy.findUnique({ where: { id: "singleton" } });
  if (!row) {
    return DEFAULT_POLICY;
  }
  return {
    feePct: row.feePct,
    quorumPct: row.quorumPct,
    voteWindowHours: row.voteWindowHours,
    valueLimitPaise: row.valueLimitPaise,
    marginPct: row.marginPct,
    advanceMinPct: row.advanceMinPct,
    advanceMaxPct: row.advanceMaxPct,
  };
}
