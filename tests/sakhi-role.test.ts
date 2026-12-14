import { describe, expect, it } from "vitest";
import { parseNavigation } from "@/lib/agent/intent";
import { systemPrompt } from "@/lib/agent/prompt";

describe("sakhi role boundaries", () => {
  it("keeps a member inside the member portal", () => {
    expect(parseNavigation("open my pay slip", "MEMBER")?.path).toBe("/member/pay");
    expect(parseNavigation("show my tasks", "MEMBER")?.path).toBe("/member/tasks");
    expect(parseNavigation("open payouts", "MEMBER")?.path).toBe("/member/pay");
    expect(parseNavigation("open the leader dashboard", "MEMBER")).toBeNull();
  });

  it("keeps a buyer inside the buyer portal", () => {
    expect(parseNavigation("show my orders", "BUYER")?.path).toBe("/buyer/orders");
    expect(parseNavigation("open documents", "BUYER")?.path).toBe("/buyer/documents");
    expect(parseNavigation("open payouts", "BUYER")?.path ?? null).toBeNull();
    expect(parseNavigation("open members", "BUYER")?.path ?? null).toBeNull();
  });

  it("still sends the leader to leader screens", () => {
    expect(parseNavigation("open payouts", "LEADER")?.path).toBe("/leader/payouts");
    expect(parseNavigation("open orders", "LEADER")?.path).toBe("/leader/orders");
  });

  it("gives the member only her own record and no actions", () => {
    const prompt = systemPrompt("en", "MEMBER");
    expect(prompt).toContain("READ-ONLY");
    expect(prompt).toContain("another member's name");
    expect(prompt).toContain("own pay slips");
    expect(prompt).not.toContain("/leader/orders");
    expect(prompt).not.toContain("Run this step");
  });

  it("gives the buyer only her own orders and no group money", () => {
    const prompt = systemPrompt("en", "BUYER");
    expect(prompt).toContain("READ-ONLY");
    expect(prompt).toContain("SHG member names");
    expect(prompt).toContain("group payouts");
    expect(prompt).not.toContain("/leader");
    expect(prompt).not.toContain("/member");
  });

  it("leaves the leader prompt unchanged in scope", () => {
    const prompt = systemPrompt("en", "LEADER");
    expect(prompt).toContain("/leader/orders/<code>");
    expect(prompt).toContain("Run this step");
  });
});
