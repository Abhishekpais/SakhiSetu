import { db } from "../db";

export type GroupStats = {
  id: string;
  code: string;
  name: string;
  village: string;
  members: number;
  yearsActive: number;
  ratingAvg: number | null;
  ratingCount: number;
  orders: number;
  delivered: number;
  onTime: number;
  onTimePct: number;
  categories: string[];
  lastOrderAt: Date | null;
};

/**
 * One source of truth for the group record a buyer sees before ordering:
 * orders placed, deliveries approved, on-time share, rating and years active.
 */
export async function readGroupStats(): Promise<GroupStats[]> {
  const shgs = await db.shg.findMany({
    include: {
      members: { where: { active: true }, select: { id: true } },
      orders: {
        select: {
          category: true,
          status: true,
          dueAt: true,
          deliveredAt: true,
          buyerApprovedDeliveryAt: true,
          createdAt: true,
        },
      },
    },
    orderBy: { name: "asc" },
  });

  const thisYear = new Date().getFullYear();
  return shgs.map((shg) => {
    const deliveredOrders = shg.orders.filter((order) => order.buyerApprovedDeliveryAt);
    // A delivery counts as on time when the buyer approved it on or before the due date.
    const onTime = deliveredOrders.filter(
      (order) => order.buyerApprovedDeliveryAt && order.buyerApprovedDeliveryAt <= order.dueAt,
    ).length;
    const lastOrderAt = shg.orders.reduce<Date | null>(
      (latest, order) => (!latest || order.createdAt > latest ? order.createdAt : latest),
      null,
    );
    return {
      id: shg.id,
      code: shg.code,
      name: shg.name,
      village: shg.village,
      members: shg.members.length || shg.activeMembers,
      yearsActive: Math.max(1, thisYear - shg.startedYear + 1),
      ratingAvg: shg.ratingCount > 0 ? shg.ratingSum / shg.ratingCount : null,
      ratingCount: shg.ratingCount,
      orders: shg.orders.length,
      delivered: deliveredOrders.length,
      onTime,
      onTimePct: deliveredOrders.length > 0 ? Math.round((onTime / deliveredOrders.length) * 100) : 0,
      categories: [...new Set(shg.orders.map((order) => order.category))],
      lastOrderAt,
    };
  });
}
