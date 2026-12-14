/** Shared domain types. Prisma stores these as String for provider portability. */

export const ROLES = ["MEMBER", "LEADER", "BUYER", "OPS"] as const;
export type Role = (typeof ROLES)[number];

export const PORTAL_HOME: Record<Role, string> = {
  MEMBER: "/member",
  LEADER: "/leader",
  BUYER: "/buyer",
  OPS: "/ops",
};

export const PIN_LENGTH: Record<Role, number> = {
  MEMBER: 4,
  LEADER: 6,
  BUYER: 6,
  OPS: 8,
};

export const ORDER_STATUSES = [
  "DRAFT",
  "QUOTED",
  "SAMPLE_PENDING",
  "SAMPLE_APPROVED",
  "VOTING",
  "VOTE_PASSED",
  "VOTE_REJECTED",
  "IN_PRODUCTION",
  "DELIVERY_PENDING",
  "DELIVERED",
  "PAYOUT_READY",
  "CLOSED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** The single next step the leader (and the companion panel) should surface. */
export const NEXT_STEP: Record<OrderStatus, string> = {
  DRAFT: "nextStep.addCostLines",
  QUOTED: "nextStep.shareQuote",
  SAMPLE_PENDING: "nextStep.awaitBuyerSample",
  SAMPLE_APPROVED: "nextStep.openVote",
  VOTING: "nextStep.collectBallots",
  VOTE_PASSED: "nextStep.allocateWork",
  VOTE_REJECTED: "nextStep.reviseOrDrop",
  IN_PRODUCTION: "nextStep.markReady",
  DELIVERY_PENDING: "nextStep.awaitBuyerDelivery",
  DELIVERED: "nextStep.startPayout",
  PAYOUT_READY: "nextStep.startPayout",
  CLOSED: "nextStep.closedArchive",
};

export const HANDOFF_STATUSES = ["REQUESTED", "ACCEPTED", "DECLINED", "VERIFIED"] as const;
export type HandoffStatus = (typeof HANDOFF_STATUSES)[number];

export const BALLOT_CHOICES = ["YES", "NO", "ABSTAIN"] as const;
export type BallotChoice = (typeof BALLOT_CHOICES)[number];

export const LEDGER_KINDS = [
  "ADVANCE_RECEIVED",
  "BALANCE_RECEIVED",
  "PAYOUT_SENT",
  "MEMBER_PAY_CREDIT",
  "PLATFORM_FEE",
  "CORRECTION",
] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export const CATEGORIES = ["GARMENTS", "FOOD", "HANDICRAFTS"] as const;
export type Category = (typeof CATEGORIES)[number];

