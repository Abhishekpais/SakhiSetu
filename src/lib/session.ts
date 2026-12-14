import { cache } from "react";
import { cookies, headers } from "next/headers";
import { db } from "./db";
import type { Role } from "./types";

export const SESSION_COOKIE = "sakhi_session";
/** 15 minutes idle, per the PIN rules. */
export const IDLE_MS = 15 * 60 * 1000;
const SESSION_CACHE_TTL_MS = 10_000;

type CachedSession = {
  user: AuthUser;
  lastSeenAt: number;
  cachedAt: number;
};

const globalForSessionCache = globalThis as unknown as {
  sakhiSessionCache?: Map<string, CachedSession>;
};
const sessionCache =
  globalForSessionCache.sakhiSessionCache ?? new Map<string, CachedSession>();
globalForSessionCache.sakhiSessionCache = sessionCache;

export type AuthUser = {
  id: string;
  role: Role;
  loginId: string;
  mustChangePin: boolean;
  displayName: string;
  memberId?: string;
  memberNo?: number;
  shgId?: string;
  shgCode?: string;
  buyerId?: string;
  opsStaffId?: string;
  opsApprover?: boolean;
};

function toAuthUser(user: {
  id: string;
  role: string;
  loginId: string;
  mustChangePin: boolean;
  member: { id: string; name: string; memberNo: number; shgId: string; shg: { code: string } } | null;
  buyer: { id: string; org: string } | null;
  opsStaff: { id: string; name: string; approver: boolean } | null;
}): AuthUser {
  return {
    id: user.id,
    role: user.role as Role,
    loginId: user.loginId,
    mustChangePin: user.mustChangePin,
    displayName: user.member?.name ?? user.buyer?.org ?? user.opsStaff?.name ?? user.loginId,
    memberId: user.member?.id,
    memberNo: user.member?.memberNo,
    shgId: user.member?.shgId,
    shgCode: user.member?.shg.code,
    buyerId: user.buyer?.id,
    opsStaffId: user.opsStaff?.id,
    opsApprover: user.opsStaff?.approver,
  };
}

const userShape = {
  member: { include: { shg: true } },
  buyer: true,
  opsStaff: true,
} as const;

export async function createSession(userId: string, ip: string | null): Promise<void> {
  const session = await db.session.create({ data: { userId, ip } });
  const store = await cookies();
  const hdrs = await headers();
  const isHttps = hdrs.get("x-forwarded-proto") === "https";
  store.set(SESSION_COOKIE, session.id, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: 60 * 60 * 8,
  });
}

/** Reads the cookie session and enforces the 15 minute idle window (deduplicated per request). */
export const getSessionUser = cache(async (): Promise<AuthUser | null> => {
  const store = await cookies();
  const id = store.get(SESSION_COOKIE)?.value;
  if (!id) return null;

  const now = Date.now();
  const cached = sessionCache.get(id);
  if (cached && now - cached.cachedAt < SESSION_CACHE_TTL_MS) {
    if (now - cached.lastSeenAt > IDLE_MS) {
      sessionCache.delete(id);
    } else {
      return cached.user;
    }
  }

  const session = await db.session.findUnique({ where: { id }, include: { user: { include: userShape } } });
  if (!session) {
    sessionCache.delete(id);
    return null;
  }

  const lastSeen = session.lastSeenAt.getTime();
  if (now - lastSeen > IDLE_MS) {
    sessionCache.delete(id);
    await db.session.delete({ where: { id } }).catch(() => undefined);
    try {
      store.delete(SESSION_COOKIE);
    } catch {
      // Server Components cannot mutate cookies; the DB row is already cleared.
    }
    return null;
  }

  // Throttle session heartbeat writes to once per minute, non-blocking, so GETs stay fast.
  if (now - lastSeen > 60_000) {
    void db.session.update({ where: { id }, data: { lastSeenAt: new Date(now) } }).catch(() => undefined);
  }
  const authUser = toAuthUser(session.user);
  sessionCache.set(id, { user: authUser, lastSeenAt: now, cachedAt: now });
  return authUser;
});

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const id = store.get(SESSION_COOKIE)?.value;
  if (id) {
    sessionCache.delete(id);
    await db.session.delete({ where: { id } }).catch(() => undefined);
  }
  store.delete(SESSION_COOKIE);
}

export function toAuthUserFromDb(user: Parameters<typeof toAuthUser>[0]): AuthUser {
  return toAuthUser(user);
}

export { userShape };
