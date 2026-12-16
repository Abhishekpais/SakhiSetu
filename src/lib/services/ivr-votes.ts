import { db } from "@/lib/db";
import { phoneTail10 } from "@/lib/phone";

export type IvrAnswer = "YES" | "NO";

export function mapDtmfToAnswer(digit: string | null | undefined): IvrAnswer | null {
  const clean = (digit ?? "").trim();
  if (clean === "1") return "YES";
  if (clean === "2") return "NO";
  return null;
}

export type SaveIvrVoteResult = {
  voteId: string;
  orderId: string;
  callerPhone: string;
  callId: string;
  answer: IvrAnswer;
  yesVotes: number;
  noVotes: number;
  ballotRecorded: boolean;
  memberName?: string;
};

/**
 * Records or updates an IVR vote for `(orderId, callerPhone)`, recalculates
 * `Order.ivrYesVotes` and `Order.ivrNoVotes`, and if the order has an OPEN
 * Vote and `callerPhone` matches an SHG member, upserts their real `Ballot`
 * so pressing 1/2 counts directly toward the order vote & quorum.
 */
export async function saveIvrVote(input: {
  orderId: string;
  callerPhone: string;
  callId: string;
  digit: string;
}): Promise<SaveIvrVoteResult> {
  const answer = mapDtmfToAnswer(input.digit);
  if (!answer) {
    throw new Error("INVALID_DIGIT");
  }

  const orderId = input.orderId.trim();
  const callerPhone = input.callerPhone.trim();
  const callId = input.callId.trim() || "unknown";

  if (!orderId || !callerPhone) {
    throw new Error("MISSING_VOTE_CONTEXT");
  }

  return db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        shgId: true,
        vote: { select: { id: true, status: true, closesAt: true } },
        decisionVotes: {
          where: { status: "OPEN" },
          orderBy: { opensAt: "desc" },
          select: { id: true, status: true, closesAt: true, kind: true },
        },
      },
    });
    if (!order) {
      throw new Error("ORDER_NOT_FOUND");
    }

    const vote = await tx.ivrVote.upsert({
      where: { orderId_callerPhone: { orderId, callerPhone } },
      update: { answer, callId },
      create: { orderId, callerPhone, callId, answer },
    });

    const [yesVotes, noVotes] = await Promise.all([
      tx.ivrVote.count({ where: { orderId, answer: "YES" } }),
      tx.ivrVote.count({ where: { orderId, answer: "NO" } }),
    ]);

    await tx.order.update({
      where: { id: orderId },
      data: { ivrYesVotes: yesVotes, ivrNoVotes: noVotes },
    });

    let ballotRecorded = false;
    let memberName: string | undefined;

    const openDecisionVote = order.decisionVotes?.[0] ?? null;
    const hasOpenOrderVote = Boolean(order.vote && order.vote.status === "OPEN");

    if (hasOpenOrderVote || openDecisionVote) {
      const tail = phoneTail10(callerPhone);
      const members = await tx.member.findMany({
        where: { shgId: order.shgId, active: true },
        select: { id: true, name: true, phone: true },
      });
      const matched = members.find(
        (m) => m.phone === callerPhone || (tail.length === 10 && phoneTail10(m.phone) === tail),
      );

      if (hasOpenOrderVote && order.vote) {
        if (order.vote.closesAt && order.vote.closesAt.getTime() < Date.now()) {
          throw new Error("VOTE_EXPIRED");
        }
        if (matched) {
          const existingBallot = await tx.ballot.findUnique({
            where: { voteId_memberId: { voteId: order.vote.id, memberId: matched.id } },
          });
          if (!existingBallot) {
            await tx.ballot.create({
              data: { voteId: order.vote.id, memberId: matched.id, choice: answer },
            });
            ballotRecorded = true;
          }
          memberName = matched.name;
        }
      } else if (openDecisionVote) {
        if (openDecisionVote.closesAt && openDecisionVote.closesAt.getTime() < Date.now()) {
          throw new Error("VOTE_EXPIRED");
        }
        if (matched) {
          const existingDecisionBallot = await tx.orderDecisionBallot.findUnique({
            where: {
              voteId_memberId: {
                voteId: openDecisionVote.id,
                memberId: matched.id,
              },
            },
          });
          if (!existingDecisionBallot) {
            await tx.orderDecisionBallot.create({
              data: {
                voteId: openDecisionVote.id,
                memberId: matched.id,
                choice: answer,
              },
            });
            ballotRecorded = true;
          }
          memberName = matched.name;
        }
      }
    }

    return {
      voteId: vote.id,
      orderId,
      callerPhone,
      callId,
      answer,
      yesVotes,
      noVotes,
      ballotRecorded,
      memberName,
    };
  });
}
