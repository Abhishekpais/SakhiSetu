"use server";

import { redirect } from "next/navigation";
import { changePin, clientIp, login, logout, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { hashPin, isWeakPin } from "@/lib/pin";
import { PIN_LENGTH, PORTAL_HOME } from "@/lib/types";
import { maskPhone } from "@/lib/phone";

export type LoginState = {
  error?: string;
  loginId?: string;
};

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const locale = await getLocale();
  const loginId = String(formData.get("loginId") ?? "");
  const pin = String(formData.get("pin") ?? "");

  const result = await login(loginId, pin, await clientIp());
  if (!result.ok) {
    if (result.code === "LOCKED_15") {
      return {
        loginId,
        error: t(locale, "login.locked15", { minutes: result.minutesLeft ?? 15 }),
      };
    }
    const key =
      result.code === "LOCKED_RESET"
        ? "login.lockedReset"
        : result.code === "BAD_INPUT"
          ? "login.badInput"
          : "login.invalid";
    return { loginId, error: t(locale, key, { digits: 4 }) };
  }
  redirect(result.redirectTo);
}

export async function logoutAction(): Promise<void> {
  await logout();
}

export type RegisterState = {
  error?: string;
  field?: string;
  values?: Record<string, string>;
};

const LOGIN_ID_RE = /^[A-Z0-9-]{4,20}$/;
const REGISTER_ROLES = ["MEMBER", "LEADER", "BUYER"] as const;

function randomCode(): string {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

/**
 * Quick sign-up: name, phone, Login ID, PIN, and the group (or organisation).
 * Every rule failure comes back as a message attached to one field.
 */
export async function registerAction(_prev: RegisterState, formData: FormData): Promise<RegisterState> {
  const locale = await getLocale();
  const roleValue = String(formData.get("role") ?? "");
  const role = REGISTER_ROLES.find((item) => item === roleValue);
  const name = String(formData.get("name") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").replace(/\s+/g, "");
  const loginId = String(formData.get("loginId") ?? "").trim().toUpperCase();
  const pin = String(formData.get("pin") ?? "");
  const groupCode = String(formData.get("groupCode") ?? "").trim().toUpperCase();
  const newGroup = formData.get("newGroup") === "on";
  const groupName = String(formData.get("groupName") ?? "").trim();
  const village = String(formData.get("village") ?? "").trim();
  const org = String(formData.get("org") ?? "").trim();
  const values = { role: role ?? "", name, phone, loginId, groupCode, groupName, village, org };
  const phoneMasked = maskPhone(phone);

  if (!role) return { field: "role", error: t(locale, "register.err.role"), values };
  if (name.length < 2) return { field: "name", error: t(locale, "register.err.required", { field: t(locale, "register.name") }), values };
  if (!/^\d{10}$/.test(phone)) return { field: "phone", error: t(locale, "register.err.phone"), values };
  if (!LOGIN_ID_RE.test(loginId)) return { field: "loginId", error: t(locale, "register.err.loginId"), values };
  const digits = PIN_LENGTH[role];
  if (!new RegExp(`^\\d{${digits}}$`).test(pin) || isWeakPin(pin)) {
    return { field: "pin", error: t(locale, "register.err.pin", { digits }), values };
  }
  if (role === "BUYER" && org.length < 2) {
    return { field: "org", error: t(locale, "register.err.required", { field: t(locale, "register.org") }), values };
  }
  if (role !== "BUYER" && !(role === "LEADER" && newGroup)) {
    if (!groupCode) {
      return { field: "groupCode", error: t(locale, "register.err.required", { field: t(locale, "register.groupCode") }), values };
    }
    const found = await db.shg.findUnique({ where: { code: groupCode } });
    if (!found) return { field: "groupCode", error: t(locale, "register.err.groupNotFound"), values };
  }
  if (role === "LEADER" && newGroup && (groupName.length < 2 || village.length < 2)) {
    return { field: "groupName", error: t(locale, "register.err.required", { field: t(locale, "register.groupName") }), values };
  }

  const taken = await db.user.findUnique({ where: { loginId } });
  if (taken) return { field: "loginId", error: t(locale, "register.err.loginTaken"), values };

  try {
    const pinHash = await hashPin(pin);
    if (role === "BUYER") {
      await db.user.create({
        data: {
          role,
          loginId,
          pinHash,
          phone,
          phoneMasked,
          buyer: { create: { code: `BUY-${randomCode()}`, org, contact: name } },
        },
      });
    } else {
      const shg =
        role === "LEADER" && newGroup
          ? await db.shg.create({
              data: {
                code: `SHG-${randomCode()}`,
                name: groupName,
                village,
                bankAccount: "••••0000",
                bankIfsc: "",
                activeMembers: 1,
                startedYear: new Date().getFullYear(),
              },
            })
          : await db.shg.findUnique({ where: { code: groupCode } });
      if (!shg) return { field: "groupCode", error: t(locale, "register.err.groupNotFound"), values };

      const count = await db.member.count({ where: { shgId: shg.id } });
      const phoneType = String(formData.get("phoneType") ?? "") === "KEYPAD" ? "KEYPAD" : "SMARTPHONE";
      await db.user.create({
        data: {
          role,
          loginId,
          pinHash,
          phone,
          phoneMasked,
          member: {
            create: {
              shgId: shg.id,
              memberNo: count + 1,
              name,
              phone,
              phoneMasked,
              phoneType,
              pieceRateDesc: "Order labour per unit",
            },
          },
        },
      });
      await db.shg.update({ where: { id: shg.id }, data: { activeMembers: count + 1 } });
    }
  } catch {
    return { error: t(locale, "common.error"), values };
  }

  const result = await login(loginId, pin, await clientIp());
  if (!result.ok) return { error: t(locale, "common.error"), values };
  redirect(result.redirectTo);
}

export type SetPinState = { error?: string };

export async function setPinAction(_prev: SetPinState, formData: FormData): Promise<SetPinState> {
  const locale = await getLocale();
  const user = await requireUser();
  const currentPin = String(formData.get("currentPin") ?? "");
  const newPin = String(formData.get("newPin") ?? "");
  const repeatPin = String(formData.get("repeatPin") ?? "");

  if (newPin !== repeatPin) {
    return { error: t(locale, "login.pinMismatch") };
  }
  try {
    await changePin(user, currentPin, newPin);
  } catch (error) {
    const message = error instanceof Error ? error.message : "UNEXPECTED";
    if (message === "PIN_WRONG") return { error: t(locale, "common.pinWrong") };
    if (message === "PIN_WEAK") return { error: t(locale, "login.pinWeak") };
    return { error: t(locale, "common.error") };
  }
  redirect(PORTAL_HOME[user.role]);
}
