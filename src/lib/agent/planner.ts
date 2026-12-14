import type { OrderFacts } from "./tools";

/**
 * Deterministic planner: the agent always answers with a plan even with no API
 * key. A model may rewrite the wording, never the steps or the amounts.
 */
export type AgentStepId =
  | "SEND_SAMPLE"
  | "WAIT_SAMPLE"
  | "OPEN_VOTE"
  | "WAIT_QUORUM"
  | "CLOSE_VOTE"
  | "ALLOCATE"
  | "READY"
  | "WAIT_DELIVERY"
  | "PAYOUT"
  | "PAYOUT_SENT"
  | "ESCALATE"
  | "DONE";

export type AgentStep = {
  id: AgentStepId;
  titleKey: string;
  whyKey: string;
  whyParams?: Record<string, string | number>;
  kind: "do" | "wait" | "link" | "money";
};

export function planForOrder(facts: OrderFacts): AgentStep[] {
  const steps: AgentStep[] = [];

  const openDispute = facts.disputes.find((row) => row.status !== "RESOLVED" && row.status !== "OPS_RULING");
  if (openDispute) {
    steps.push({
      id: "ESCALATE",
      titleKey: "agent.step.escalate.title",
      whyKey: "agent.step.escalate.why",
      whyParams: { deadline: openDispute.deadlineAt },
      kind: "link",
    });
  }

  switch (facts.order.status) {
    case "SAMPLE_PENDING":
      // The buyer cannot approve a sample that was never sent, so sending it is
      // the step that is actually due.
      steps.push(
        facts.order.sampleStatus === "SENT"
          ? { id: "WAIT_SAMPLE", titleKey: "agent.step.waitSample.title", whyKey: "agent.step.waitSample.why", kind: "wait" }
          : { id: "SEND_SAMPLE", titleKey: "agent.step.sendSample.title", whyKey: "agent.step.sendSample.why", kind: "do" },
      );
      break;
    case "SAMPLE_APPROVED":
      steps.push({ id: "OPEN_VOTE", titleKey: "agent.step.openVote.title", whyKey: "agent.step.openVote.why", kind: "do" });
      break;
    case "VOTING":
      if (facts.vote?.quorumMet) {
        steps.push({
          id: "CLOSE_VOTE",
          titleKey: "agent.step.closeVote.title",
          whyKey: "agent.step.closeVote.why",
          whyParams: { cast: facts.vote.yes + facts.vote.no + facts.vote.abstain, required: facts.vote.quorumRequired },
          kind: "do",
        });
      } else {
        steps.push({
          id: "WAIT_QUORUM",
          titleKey: "agent.step.waitQuorum.title",
          whyKey: "agent.step.waitQuorum.why",
          whyParams: {
            cast: facts.vote ? facts.vote.yes + facts.vote.no + facts.vote.abstain : 0,
            required: facts.vote?.quorumRequired ?? 0,
          },
          kind: "wait",
        });
      }
      break;
    case "VOTE_PASSED":
      steps.push({
        id: "ALLOCATE",
        titleKey: "agent.step.allocate.title",
        whyKey: "agent.step.allocate.why",
        whyParams: { units: facts.order.units, members: facts.activeMembers },
        kind: "do",
      });
      break;
    case "IN_PRODUCTION":
      steps.push(
        facts.verifiedUnits >= facts.order.units
          ? {
              id: "READY",
              titleKey: "agent.step.ready.title",
              whyKey: "agent.step.ready.why",
              whyParams: { units: facts.order.units },
              kind: "link",
            }
          : {
              id: "READY",
              titleKey: "agent.step.collectUnits.title",
              whyKey: "agent.step.collectUnits.why",
              whyParams: { verified: facts.verifiedUnits, units: facts.order.units },
              kind: "wait",
            },
      );
      break;
    case "DELIVERY_PENDING":
      steps.push({ id: "WAIT_DELIVERY", titleKey: "agent.step.waitDelivery.title", whyKey: "agent.step.waitDelivery.why", kind: "wait" });
      break;
    case "DELIVERED":
    case "PAYOUT_READY": {
      // A payout already exists: never invite a second one, just wait for the
      // bank confirmation (the booking side is idempotent, but the leader should
      // not see a "pay" button again).
      const sent = facts.payouts.find((row) => row.status !== "FAILED");
      if (sent) {
        steps.push({
          id: "PAYOUT_SENT",
          titleKey: "agent.step.payoutSent.title",
          whyKey: "agent.step.payoutSent.why",
          whyParams: { status: sent.status },
          kind: "wait",
        });
        break;
      }
      steps.push(
        facts.gate.blockers.length === 0
          ? { id: "PAYOUT", titleKey: "agent.step.payout.title", whyKey: "agent.step.payout.why", kind: "money" }
          : {
              id: "PAYOUT",
              titleKey: "agent.step.payoutBlocked.title",
              whyKey: "agent.step.payoutBlocked.why",
              whyParams: { blockers: facts.gate.blockers.join(", ") },
              kind: "wait",
            },
      );
      break;
    }
    case "CLOSED":
      steps.push({ id: "DONE", titleKey: "agent.step.done.title", whyKey: "agent.step.done.why", kind: "wait" });
      break;
    case "VOTE_REJECTED":
      steps.push({ id: "DONE", titleKey: "agent.step.rejected.title", whyKey: "agent.step.rejected.why", kind: "wait" });
      break;
    default:
      steps.push({ id: "DONE", titleKey: "agent.step.done.title", whyKey: "agent.step.done.why", kind: "wait" });
  }

  return steps;
}
