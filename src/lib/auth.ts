import { redirect } from "next/navigation";
import { db } from "./db";
import { phoneTail10 } from "./phone";
import { verifyPinHash } from "./pin";
import {
  createSession,
  destroySession,
  getSessionUser,
  type AuthUser,
} from "./session";
import { PORTAL_HOME, type Role } from "./types";

export type LoginFailure =
  | "INVALID"
  | "LOCKED_15"
  | "LOCKED_RESET"
  | "MUST_CHANGE_PIN"
  | "BAD_INPUT";

export type LoginResult =
  | { ok: true; role: Role; redirectTo: string; mustChangePin: boolean }
  | { ok: false; code: LoginFailure; minutesLeft?: number };

const LOCK_MINUTES = 15;
const LOCK_AFTER = 5;
const HARD_LOCK_AFTER = 10;

/**
 * Login by Login ID + PIN. The role decides the portal; there is no OTP anywhere.
 * Five wrong tries lock for 15 minutes, ten lock until an assisted reset.
 */
export async function login(loginIdInput: string, pin: string, ip: string | null): Promise<LoginResult> {
  const loginId = loginIdInput.trim().toUpperCase();
  if (!loginId || !/^\d+$/.test(pin)) return { ok: false, code: "BAD_INPUT" };

  let user = await db.user.findUnique({ where: { loginId }, include: { member: true, buyer: true, opsStaff: true } });
  if (!user) {
    const digits = phoneTail10(loginIdInput);
    if (digits.length === 10) {
      const matchedMember = await db.member.findFirst({
        where: {
          active: true,
          OR: [{ phone: loginIdInput.trim() }, { phone: digits }, { phone: `+91${digits}` }, { phone: { endsWith: digits } }],
        },
        include: { user: { include: { member: true, buyer: true, opsStaff: true } } },
      });
      user = matchedMember?.user ?? null;
    }
  }
  if (!user) return { ok: false, code: "INVALID" };

  if (user.resetRequired) return { ok: false, code: "LOCKED_RESET" };

  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    const minutesLeft = Math.max(1, Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000));
    return { ok: false, code: "LOCKED_15", minutesLeft };
  }

  const good = await verifyPinHash(user.pinHash, pin);
  if (!good) {
    const failedCount = user.failedCount + 1;
    const data: {
      failedCount: number;
      lockedUntil: Date | null;
      resetRequired: boolean;
    } = { failedCount, lockedUntil: null, resetRequired: false };

    if (failedCount >= HARD_LOCK_AFTER) {
      data.resetRequired = true;
      data.lockedUntil = null;
    } else if (failedCount >= LOCK_AFTER) {
      data.lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60 * 1000);
    }
    await db.user.update({ where: { id: user.id }, data });

    if (data.resetRequired) return { ok: false, code: "LOCKED_RESET" };
    if (data.lockedUntil) return { ok: false, code: "LOCKED_15", minutesLeft: LOCK_MINUTES };
    return { ok: false, code: "INVALID" };
  }

  await db.user.update({
    where: { id: user.id },
    data: { failedCount: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
  await createSession(user.id, ip);

  const role = user.role as Role;
  return {
    ok: true,
    role,
    redirectTo: user.mustChangePin ? "/set-pin" : PORTAL_HOME[role],
    mustChangePin: user.mustChangePin,
  };
}

/** Page guard: no session goes to /login, wrong role goes to its own portal. */
export async function requireRole(roles: Role | Role[]): Promise<AuthUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (user.mustChangePin) redirect("/set-pin");
  const allowed = Array.isArray(roles) ? roles : [roles];
  if (!allowed.includes(user.role)) redirect(PORTAL_HOME[user.role]);
  return user;
}

export async function requireUser(): Promise<AuthUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}

/** Money/approval actions re-ask the PIN even inside a live session. */
export async function requireActionPin(user: AuthUser, pin: string): Promise<void> {
  if (!/^\d+$/.test(pin)) throw new Error("PIN_REQUIRED");
  const row = await db.user.findUnique({ where: { id: user.id } });
  if (!row) throw new Error("PIN_REQUIRED");
  const good = await verifyPinHash(row.pinHash, pin);
  if (!good) {
    const failedCount = row.failedCount + 1;
    await db.user.update({
      where: { id: row.id },
      data: {
        failedCount,
        resetRequired: failedCount >= HARD_LOCK_AFTER,
        lockedUntil: failedCount >= LOCK_AFTER && failedCount < HARD_LOCK_AFTER ? new Date(Date.now() + LOCK_MINUTES * 60 * 1000) : null,
      },
    });
    throw new Error("PIN_WRONG");
  }
  await db.user.update({ where: { id: row.id }, data: { failedCount: 0 } });
}

export async function logout(): Promise<void> {
  await destroySession();
  redirect("/login");
}

export async function changePin(user: AuthUser, currentPin: string, newPin: string): Promise<void> {
  const row = await db.user.findUnique({ where: { id: user.id } });
  if (!row) throw new Error("NOT_FOUND");
  const good = await verifyPinHash(row.pinHash, currentPin);
  if (!good) throw new Error("PIN_WRONG");
  const { hashPin, isWeakPin } = await import("./pin");
  if (isWeakPin(newPin)) throw new Error("PIN_WEAK");
  await db.user.update({
    where: { id: row.id },
    data: { pinHash: await hashPin(newPin), mustChangePin: false, failedCount: 0, lockedUntil: null, resetRequired: false },
  });
}

export async function clientIp(): Promise<string | null> {
  const { headers } = await import("next/headers");
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
}
