"use client";

import { useActionState } from "react";
import { loginAction, type LoginState } from "@/app/actions/auth";
import { PinPad } from "@/components/PinPad";

export function LoginForm({
  labels,
  locale,
}: {
  labels: {
    loginId: string;
    loginIdHint: string;
    placeholder: string;
    pinPrompt: string;
    pinLengths: string;
    submit: string;
    listen: string;
  };
  locale: string;
}) {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, {});

  return (
    <form action={action} className="space-y-4">
      <div>
        <label htmlFor="loginId" className="mb-1 block text-sm font-bold text-ink">
          {labels.loginId}
        </label>
        <input
          id="loginId"
          name="loginId"
          defaultValue={state.loginId ?? ""}
          placeholder={labels.placeholder}
          autoComplete="username"
          autoCapitalize="characters"
          spellCheck={false}
          required
          aria-describedby="loginId-hint"
          className="font-mono min-h-[48px] w-full rounded-[8px] border border-line bg-white px-3.5 text-lg uppercase tracking-wide text-ink transition-colors duration-[120ms] focus:border-teal focus:outline-none"
        />
        <p id="loginId-hint" className="mt-1 text-xs text-muted">
          {labels.loginIdHint}
        </p>
      </div>

      <PinPad
        length={8}
        minLength={4}
        prompt={labels.pinPrompt}
        submitLabel={pending ? "…" : labels.submit}
        listenLabel={labels.listen}
        locale={locale}
      />
      <p className="-mt-2 text-xs text-muted">{labels.pinLengths}</p>

      {state.error ? (
        <p role="alert" className="rounded-[8px] border border-danger/50 bg-danger-soft/70 p-3 text-sm font-semibold text-[#93000a]">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
