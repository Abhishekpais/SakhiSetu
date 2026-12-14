import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { AuthUser } from "@/lib/session";

const MAX_BODY = 500;

export type OrderMessageView = {
  id: string;
  senderRole: "BUYER" | "LEADER";
  senderName: string;
  body: string;
  createdAt: string;
};

async function requireOrderAccess(orderId: string, actor: AuthUser) {
  const order = await db.order.findUnique({
    where: { id: orderId },
    select: { id: true, code: true, buyerId: true, shgId: true },
  });
  if (!order) throw new Error("NOT_FOUND");
  if (actor.role === "BUYER" && order.buyerId === actor.buyerId) return order;
  if (actor.role === "LEADER" && order.shgId === actor.shgId) return order;
  throw new Error("NOT_FOUND");
}

export async function listOrderMessages(orderId: string, actor: AuthUser): Promise<OrderMessageView[]> {
  await requireOrderAccess(orderId, actor);
  const rows = await db.orderMessage.findMany({
    where: { orderId },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  return rows.map((row) => ({
    id: row.id,
    senderRole: row.senderRole === "BUYER" ? "BUYER" : "LEADER",
    senderName: row.senderName,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function sendOrderMessage(input: {
  orderId: string;
  body: string;
  actor: AuthUser;
}): Promise<OrderMessageView> {
  if (input.actor.role !== "BUYER" && input.actor.role !== "LEADER") {
    throw new Error("FORBIDDEN");
  }
  const clean = input.body.trim();
  if (!clean) throw new Error("MESSAGE_REQUIRED");
  if (clean.length > MAX_BODY) throw new Error("MESSAGE_TOO_LONG");

  const order = await requireOrderAccess(input.orderId, input.actor);
  const created = await db.orderMessage.create({
    data: {
      orderId: order.id,
      senderRole: input.actor.role,
      senderName: input.actor.displayName,
      senderId: input.actor.id,
      body: clean,
    },
  });

  await audit(input.actor, "ORDER_MESSAGE_SENT", "order", order.id, {
    senderRole: input.actor.role,
    chars: clean.length,
  });

  return {
    id: created.id,
    senderRole: created.senderRole === "BUYER" ? "BUYER" : "LEADER",
    senderName: created.senderName,
    body: created.body,
    createdAt: created.createdAt.toISOString(),
  };
}
