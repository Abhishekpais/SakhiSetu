import { getSessionUser, type AuthUser } from "@/lib/session";
import type { Role } from "@/lib/types";

type AuthSuccess = { user: AuthUser; error: null };
type AuthFailure = { user: null; error: Response };

/**
 * Validates the current API session and optional role allow-list.
 * Returns `{ user, error: null }` on success or `{ user: null, error: Response }` (401/403).
 */
export async function requireApiUser(allowedRoles?: Role[]): Promise<AuthSuccess | AuthFailure> {
  const user = await getSessionUser();
  if (!user) {
    return {
      user: null,
      error: Response.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 }),
    };
  }
  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
    return {
      user: null,
      error: Response.json({ ok: false, error: "FORBIDDEN" }, { status: 403 }),
    };
  }
  return { user, error: null };
}

/**
 * Safely parses a JSON request body, returning a 400 Response on malformed JSON.
 */
export async function parseJsonBody<T = unknown>(
  request: Request,
): Promise<{ data: T; error: null } | { data: null; error: Response }> {
  try {
    const data = (await request.json()) as T;
    return { data, error: null };
  } catch {
    return {
      data: null,
      error: Response.json({ ok: false, error: "Invalid JSON body" }, { status: 400 }),
    };
  }
}
