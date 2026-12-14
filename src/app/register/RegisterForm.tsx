"use client";

import { useActionState, useState } from "react";
import { registerAction, type RegisterState } from "@/app/actions/auth";
import { inputClass } from "@/components/ui";

export type RegisterLabels = {
  roles: { value: "MEMBER" | "LEADER" | "BUYER"; label: string; digits: number }[];
  role: string;
  name: string;
  phone: string;
  phoneHint: string;
  loginId: string;
  loginIdHint: string;
  pin: string;
  pinHint: string;
  groupCode: string;
  groupCodeHint: string;
  newGroup: string;
  groupName: string;
  village: string;
  org: string;
  contact: string;
  submit: string;
  pending: string;
};

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="mt-1 text-sm font-semibold text-danger">
      {message}
    </p>
  );
}

export function RegisterForm({ labels, initial }: { labels: RegisterLabels; initial: RegisterState }) {
  const [state, action, pending] = useActionState<RegisterState, FormData>(registerAction, initial);
  const [role, setRole] = useState<"MEMBER" | "LEADER" | "BUYER">(
    (state.values?.role as "MEMBER" | "LEADER" | "BUYER") || "MEMBER",
  );
  const [newGroup, setNewGroup] = useState(state.values?.role === "LEADER" && Boolean(state.values?.groupName));

  const digits = labels.roles.find((item) => item.value === role)?.digits ?? 4;
  const error = (field: string) => (state.field === field ? state.error : undefined);

  return (
    <form action={action} className="space-y-4" noValidate>
      {state.error && !state.field ? (
        <p role="alert" className="rounded-card border-2 border-danger bg-[#fdecea] p-3 font-semibold text-ink">
          {state.error}
        </p>
      ) : null}

      <fieldset>
        <legend className="mb-2 block text-sm font-bold text-ink">{labels.role}</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {labels.roles.map((item) => (
            <label
              key={item.value}
              className={`flex min-h-[56px] cursor-pointer items-center gap-2 rounded-card border-2 px-3 text-sm font-semibold ${
                role === item.value ? "border-teal bg-[#eef5f3] text-ink" : "border-line bg-card text-muted"
              }`}
            >
              <input
                type="radio"
                name="role"
                value={item.value}
                checked={role === item.value}
                onChange={() => setRole(item.value)}
                className="h-4 w-4"
              />
              {item.label}
            </label>
          ))}
        </div>
        <FieldError message={error("role")} />
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-sm font-bold text-ink">{labels.name}</span>
          <input name="name" defaultValue={state.values?.name ?? ""} autoComplete="name" required className={inputClass} />
          <FieldError message={error("name")} />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-bold text-ink">{labels.phone}</span>
          <input
            name="phone"
            type="tel"
            inputMode="numeric"
            maxLength={10}
            defaultValue={state.values?.phone ?? ""}
            autoComplete="tel-national"
            required
            className={inputClass}
          />
          <span className="mt-1 block text-sm text-muted">{labels.phoneHint}</span>
          <FieldError message={error("phone")} />
        </label>
      </div>

      {role === "BUYER" ? (
        <label className="block">
          <span className="mb-1 block text-sm font-bold text-ink">{labels.org}</span>
          <input name="org" defaultValue={state.values?.org ?? ""} required className={inputClass} />
          <FieldError message={error("org")} />
        </label>
      ) : (
        <div className="space-y-3">
          {role === "LEADER" ? (
            <label className="flex min-h-[44px] items-center gap-2 rounded-card border-2 border-line bg-card px-3 text-sm font-semibold text-ink">
              <input
                type="checkbox"
                name="newGroup"
                checked={newGroup}
                onChange={(event) => setNewGroup(event.target.checked)}
                className="h-5 w-5"
              />
              {labels.newGroup}
            </label>
          ) : null}

          {newGroup && role === "LEADER" ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-sm font-bold text-ink">{labels.groupName}</span>
                <input name="groupName" defaultValue={state.values?.groupName ?? ""} required className={inputClass} />
                <FieldError message={error("groupName")} />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-bold text-ink">{labels.village}</span>
                <input name="village" defaultValue={state.values?.village ?? ""} required className={inputClass} />
                <FieldError message={error("village")} />
              </label>
            </div>
          ) : (
            <label className="block">
              <span className="mb-1 block text-sm font-bold text-ink">{labels.groupCode}</span>
              <input
                name="groupCode"
                defaultValue={state.values?.groupCode ?? ""}
                autoCapitalize="characters"
                spellCheck={false}
                required
                className={`${inputClass} uppercase tracking-wide`}
              />
              <span className="mt-1 block text-sm text-muted">{labels.groupCodeHint}</span>
              <FieldError message={error("groupCode")} />
            </label>
          )}
          <fieldset>
            <legend className="mb-1.5 block text-sm font-bold text-ink">Phone Type</legend>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-card border-2 border-line bg-card px-3 text-sm font-semibold text-ink">
                <input type="radio" name="phoneType" value="SMARTPHONE" defaultChecked className="h-4 w-4" />
                📱 Smartphone
              </label>
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-card border-2 border-line bg-card px-3 text-sm font-semibold text-ink">
                <input type="radio" name="phoneType" value="KEYPAD" className="h-4 w-4" />
                📞 Keypad Phone
              </label>
            </div>
          </fieldset>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-sm font-bold text-ink">{labels.loginId}</span>
          <input
            name="loginId"
            defaultValue={state.values?.loginId ?? ""}
            autoComplete="username"
            autoCapitalize="characters"
            spellCheck={false}
            required
            className={`${inputClass} uppercase tracking-wide`}
          />
          <span className="mt-1 block text-sm text-muted">{labels.loginIdHint}</span>
          <FieldError message={error("loginId")} />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-bold text-ink">{labels.pin.replace("{digits}", String(digits))}</span>
          <input
            name="pin"
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            maxLength={digits}
            required
            className={`${inputClass} tracking-[0.3em]`}
          />
          <span className="mt-1 block text-sm text-muted">{labels.pinHint}</span>
          <FieldError message={error("pin")} />
        </label>
      </div>

      <button
        type="submit"
        disabled={pending}
        className="min-h-[52px] w-full rounded-card border-2 border-teal bg-teal px-4 text-base font-bold text-white hover:bg-teal-dark disabled:opacity-60"
      >
        {pending ? labels.pending : labels.submit}
      </button>
    </form>
  );
}
