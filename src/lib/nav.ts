import type { Role } from "./types";

export type NavItem = { href: string; labelKey: string; icon: string };

export const NAV: Record<Role, NavItem[]> = {
  MEMBER: [
    { href: "/member", labelKey: "nav.member.today", icon: "today" },
    { href: "/member/tasks", labelKey: "nav.member.tasks", icon: "assignment" },
    { href: "/member/update", labelKey: "nav.member.update", icon: "add_circle" },
    { href: "/member/vote", labelKey: "nav.member.vote", icon: "how_to_vote" },
    { href: "/member/samples", labelKey: "nav.member.samples", icon: "science" },
    { href: "/member/pay", labelKey: "nav.member.pay", icon: "payments" },
    { href: "/member/handoff", labelKey: "nav.member.handoff", icon: "swap_horiz" },
    { href: "/member/ledger", labelKey: "nav.member.ledger", icon: "account_balance_wallet" },
    { href: "/member/help", labelKey: "nav.member.help", icon: "help" },
  ],
  LEADER: [
    { href: "/leader", labelKey: "nav.leader.dashboard", icon: "dashboard" },
    { href: "/leader/orders", labelKey: "nav.leader.orders", icon: "inventory_2" },
    { href: "/leader/samples", labelKey: "nav.leader.samples", icon: "science" },
    { href: "/leader/products", labelKey: "nav.leader.products", icon: "category" },
    { href: "/leader/procurement", labelKey: "nav.leader.procurement", icon: "shopping_cart" },
    { href: "/leader/update", labelKey: "nav.member.update", icon: "add_circle" },
    { href: "/leader/handoffs", labelKey: "nav.leader.handoffs", icon: "swap_horiz" },
    { href: "/leader/payouts", labelKey: "nav.leader.payouts", icon: "payments" },
    { href: "/leader/members", labelKey: "nav.leader.members", icon: "group" },
    { href: "/leader/messages", labelKey: "nav.leader.messages", icon: "forum" },
    { href: "/leader/esaras", labelKey: "nav.leader.esaras", icon: "store" },
    { href: "/leader/disputes", labelKey: "nav.leader.disputes", icon: "gavel" },
  ],
  BUYER: [
    { href: "/buyer", labelKey: "nav.buyer.dashboard", icon: "dashboard" },
    { href: "/buyer/marketplace", labelKey: "nav.buyer.marketplace", icon: "storefront" },
    { href: "/buyer/groups", labelKey: "nav.buyer.groups", icon: "groups" },
    { href: "/buyer/esaras", labelKey: "nav.buyer.esaras", icon: "verified" },
    { href: "/buyer/new", labelKey: "nav.buyer.new", icon: "add_box" },
    { href: "/buyer/orders", labelKey: "nav.buyer.orders", icon: "inventory_2" },
    { href: "/buyer/samples", labelKey: "nav.buyer.samples", icon: "science" },
    { href: "/buyer/documents", labelKey: "nav.buyer.documents", icon: "description" },
    { href: "/buyer/disputes", labelKey: "nav.buyer.disputes", icon: "gavel" },
  ],
  OPS: [
    { href: "/ops", labelKey: "nav.ops.health", icon: "monitor_heart" },
    { href: "/ops/resets", labelKey: "nav.ops.resets", icon: "key" },
    { href: "/ops/onboarding", labelKey: "nav.ops.onboarding", icon: "person_add" },
    { href: "/ops/payments", labelKey: "nav.ops.payments", icon: "payments" },
    { href: "/ops/disputes", labelKey: "nav.ops.disputes", icon: "gavel" },
    { href: "/ops/samples", labelKey: "nav.ops.samples", icon: "science" },
    { href: "/ops/policy", labelKey: "nav.ops.policy", icon: "policy" },
    { href: "/ops/voice", labelKey: "nav.ops.voice", icon: "record_voice_over" },
    { href: "/ops/audit", labelKey: "nav.ops.audit", icon: "receipt_long" },
    { href: "/ops/integrations", labelKey: "nav.ops.integrations", icon: "hub" },
  ],
};
