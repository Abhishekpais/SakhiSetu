import { describe, expect, it } from "vitest";
import {
  assertCanConfirmBulkOrder,
  assertCanStartSamplePrep,
  assertCanSubmitSampleToBuyer,
  assertSampleBallotAllowed,
  SAMPLE_STATUS_LABEL,
  SAMPLE_STATUS_STEP,
  SAMPLE_WORKFLOW_STATUSES,
} from "@/lib/services/sample-workflow";
import { NAV } from "@/lib/nav";
import { en } from "@/lib/i18n/en";
import { hi } from "@/lib/i18n/hi";
import { kn } from "@/lib/i18n/kn";

describe("SHG Sample Approval & Voting Stage Gates", () => {
  it("blocks sample preparation before SHG voting approval", () => {
    expect(() =>
      assertCanStartSamplePrep({
        workflowStatus: "BUYER_REQUIREMENT_RECEIVED",
        needsSecondVote: false,
        hasPassedPreVote: false,
      }),
    ).toThrow("SHG_VOTE_REQUIRED_BEFORE_SAMPLE");

    expect(() =>
      assertCanStartSamplePrep({
        workflowStatus: "SHG_REJECTED",
        needsSecondVote: false,
        hasPassedPreVote: true,
      }),
    ).toThrow("SAMPLE_PREP_NOT_APPROVED");
  });

  it("blocks sample preparation when buyer requested modification requiring 2nd SHG vote", () => {
    expect(() =>
      assertCanStartSamplePrep({
        workflowStatus: "MODIFICATION_REQUESTED",
        needsSecondVote: true,
        hasPassedPreVote: true,
      }),
    ).toThrow("SAMPLE_PREP_NOT_APPROVED");

    expect(() =>
      assertCanStartSamplePrep({
        workflowStatus: "MODIFICATION_REQUESTED",
        needsSecondVote: false,
        hasPassedPreVote: true,
      }),
    ).not.toThrow();
  });

  it("blocks submitting sample to buyer unless SAMPLE_READY and SHG vote passed", () => {
    expect(() =>
      assertCanSubmitSampleToBuyer({
        workflowStatus: "SAMPLE_PREPARATION_IN_PROGRESS",
        hasPassedPreVote: true,
      }),
    ).toThrow("SAMPLE_NOT_READY");

    expect(() =>
      assertCanSubmitSampleToBuyer({
        workflowStatus: "SAMPLE_READY",
        hasPassedPreVote: false,
      }),
    ).toThrow("SHG_VOTE_REQUIRED_BEFORE_SUBMIT");

    expect(() =>
      assertCanSubmitSampleToBuyer({
        workflowStatus: "SAMPLE_READY",
        hasPassedPreVote: true,
      }),
    ).not.toThrow();
  });

  it("blocks bulk order confirmation without buyer approval AND final SHG vote", () => {
    expect(() =>
      assertCanConfirmBulkOrder({
        workflowStatus: "FINAL_SHG_APPROVAL_PENDING",
        hasBuyerApproval: false,
        hasPassedFinalVote: true,
      }),
    ).toThrow("BUYER_APPROVAL_REQUIRED");

    expect(() =>
      assertCanConfirmBulkOrder({
        workflowStatus: "BUYER_APPROVED",
        hasBuyerApproval: true,
        hasPassedFinalVote: false,
      }),
    ).toThrow("FINAL_SHG_VOTE_REQUIRED");

    expect(() =>
      assertCanConfirmBulkOrder({
        workflowStatus: "FINAL_SHG_APPROVAL_PENDING",
        hasBuyerApproval: true,
        hasPassedFinalVote: true,
      }),
    ).not.toThrow();
  });

  it("enforces active member, open vote, and unexpired deadline on ballots", () => {
    const future = new Date(Date.now() + 3600_000);
    const past = new Date(Date.now() - 3600_000);

    expect(() =>
      assertSampleBallotAllowed({ voteStatus: "OPEN", closesAt: future, memberActive: false }),
    ).toThrow("MEMBER_INACTIVE");

    expect(() =>
      assertSampleBallotAllowed({ voteStatus: "PASSED", closesAt: future, memberActive: true }),
    ).toThrow("VOTE_CLOSED");

    expect(() =>
      assertSampleBallotAllowed({ voteStatus: "OPEN", closesAt: past, memberActive: true }),
    ).toThrow("VOTE_EXPIRED");

    expect(() =>
      assertSampleBallotAllowed({ voteStatus: "OPEN", closesAt: future, memberActive: true }),
    ).not.toThrow();
  });

  it("defines all 17 workflow statuses with sequential steps and labels", () => {
    expect(SAMPLE_WORKFLOW_STATUSES).toHaveLength(17);
    for (const st of SAMPLE_WORKFLOW_STATUSES) {
      expect(SAMPLE_STATUS_LABEL[st]).toBeTruthy();
      expect(SAMPLE_STATUS_STEP[st]).toBeGreaterThanOrEqual(1);
    }
  });

  it("removes duplicate sample workflow items from NAV while keeping i18n keys", () => {
    const keys = ["nav.member.samples", "nav.leader.samples", "nav.buyer.samples", "nav.ops.samples"];
    const navKeys = [...NAV.MEMBER, ...NAV.LEADER, ...NAV.BUYER, ...NAV.OPS].map((n) => n.labelKey);
    for (const k of keys) {
      expect(navKeys).not.toContain(k);
      expect(en[k as keyof typeof en]).toBeTruthy();
      expect(hi[k as keyof typeof hi]).toBeTruthy();
      expect(kn[k as keyof typeof kn]).toBeTruthy();
    }
  });
});
