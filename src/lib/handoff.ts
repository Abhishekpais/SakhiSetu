/**
 * Pay = verified units × piece rate. A shared unit must never be deducted twice
 * and never deducted from a member who does not have it.
 *
 * Base units come from VERIFIED task updates. A hand-off only moves credit once
 * the helper accepted AND the leader verified the units at the quality gate, and
 * each hand-off is applied exactly once (keyed by hand-off id).
 */
export type TaskUpdateLike = { memberId: string; units: number };
export type HandoffLike = {
  id: string;
  fromMemberId: string;
  toMemberId: string;
  units: number;
  status: string;
};

export type UnitsByMember = Record<string, number>;

export function computePayableUnits(input: {
  taskUpdates: TaskUpdateLike[];
  handoffs: HandoffLike[];
}): UnitsByMember {
  const units: UnitsByMember = {};

  for (const update of input.taskUpdates) {
    if (!Number.isInteger(update.units) || update.units <= 0) continue;
    units[update.memberId] = (units[update.memberId] ?? 0) + update.units;
  }

  const applied = new Set<string>();
  for (const handoff of input.handoffs) {
    if (handoff.status !== "VERIFIED") continue;
    if (applied.has(handoff.id)) continue; // never double-deduct a shared unit
    if (!Number.isInteger(handoff.units) || handoff.units <= 0) continue;
    if (handoff.fromMemberId === handoff.toMemberId) continue;
    const fromUnits = units[handoff.fromMemberId] ?? 0;
    const moved = Math.min(handoff.units, fromUnits);
    if (moved === 0) continue;
    applied.add(handoff.id);
    units[handoff.fromMemberId] = fromUnits - moved;
    units[handoff.toMemberId] = (units[handoff.toMemberId] ?? 0) + moved;
  }

  return units;
}

export type PaySlipInput = {
  units: number;
  ratePaise: number;
};

/** amountPaise = units × ratePaise, integer only. */
export function computePaySlip({ units, ratePaise }: PaySlipInput): number {
  if (!Number.isInteger(units) || units < 0) throw new Error("units must be a non-negative integer");
  if (!Number.isInteger(ratePaise) || ratePaise < 0) throw new Error("rate must be integer paise");
  return units * ratePaise;
}
