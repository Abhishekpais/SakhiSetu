import type { BallotChoice } from "./types";

/**
 * Vote rules:
 *  - quorum: 60% of active members must cast a ballot
 *  - the window is 24 hours; silence counts as abstain (never as yes)
 *  - majority of votes cast wins (abstain is excluded from the majority sum)
 *  - orders above the Ops value limit need two thirds of votes cast
 */
export type VoteReason =
  | "PASSED"
  | "REJECTED_MAJORITY"
  | "REJECTED_NO_QUORUM"
  | "NO_BALLOTS";

export type TallyInput = {
  activeMembers: number;
  quorumPct: number;
  requiresTwoThirds: boolean;
  counts: Record<BallotChoice, number>;
};

export type Tally = {
  votesCast: number;
  quorumRequired: number;
  quorumMet: boolean;
  yes: number;
  no: number;
  abstain: number;
  decisive: number;
  thresholdDescription: "SIMPLE_MAJORITY" | "TWO_THIRDS";
  passed: boolean;
  reason: VoteReason;
};

export function tallyVote(input: TallyInput): Tally {
  const yes = Math.max(0, input.counts.YES);
  const no = Math.max(0, input.counts.NO);
  const abstain = Math.max(0, input.counts.ABSTAIN);
  const votesCast = yes + no + abstain;
  const quorumRequired = Math.ceil((input.activeMembers * input.quorumPct) / 100);
  const quorumMet = input.activeMembers > 0 && votesCast >= quorumRequired;
  const decisive = yes + no;

  let passed = false;
  let reason: VoteReason = "REJECTED_MAJORITY";

  if (votesCast === 0) {
    reason = "NO_BALLOTS";
  } else if (!quorumMet) {
    reason = "REJECTED_NO_QUORUM";
  } else if (decisive === 0) {
    reason = "REJECTED_MAJORITY";
  } else if (input.requiresTwoThirds) {
    passed = yes * 3 >= decisive * 2;
    reason = passed ? "PASSED" : "REJECTED_MAJORITY";
  } else {
    passed = yes > no;
    reason = passed ? "PASSED" : "REJECTED_MAJORITY";
  }

  return {
    votesCast,
    quorumRequired,
    quorumMet,
    yes,
    no,
    abstain,
    decisive,
    thresholdDescription: input.requiresTwoThirds ? "TWO_THIRDS" : "SIMPLE_MAJORITY",
    passed,
    reason,
  };
}

/** One-line "why" for the leader dashboard. */
export function tallyWhy(tally: Tally): string {
  return `${tally.yes} yes / ${tally.no} no / ${tally.abstain} abstain · quorum ${tally.quorumRequired}${tally.quorumMet ? " met" : " not met"}`;
}
