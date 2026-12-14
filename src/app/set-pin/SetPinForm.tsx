"use client";

import { useActionState } from "react";
import { setPinAction, type SetPinState } from "@/app/actions/auth";

export function SetPinForm({
  digits,
  labels,
}: {
  digits: number;
  labels: {
    currentPin: string;
    newPin: string;
    repeatPin: string;
    submit: string;
    hint: string;
  };
}) {
  const [state, action, pending] = useActionState<SetPinState, FormData>(setPinAction, {});

  const inputClass =
    "min-h-[56px] w-full rounded-card border-2 border-line bg-white px-3 text-lg tracking-[0.3em] text-ink";

  return (
    <form action={action} className="space-y-4">
      <label className="block">
        <span className="mb-1 block text-sm font-bold text-ink">{labels.currentPin}</span>
        <input name="currentPin" type="password" inputMode="numeric" pattern="\d*" maxLength={digits} required className={inputClass} />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-bold text-ink">{labels.newPin}</span>
        <input name="newPin" type="password" inputMode="numeric" pattern="\d*" minLength={digits} maxLength={digits} required className={inputClass} />
        <span className="mt-1 block text-sm text-muted">{labels.hint}</span>
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-bold text-ink">{labels.repeatPin}</span>
        <input name="repeatPin" type="password" inputMode="numeric" pattern="\d*" minLength={digits} maxLength={digits} required className={inputClass} />
      </label>
      {state.error ? (
        <p role="alert" className="rounded-card border-2 border-danger bg-[#fdecea] p-3 font-semibold text-ink">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="inline-flex min-h-[56px] items-center rounded-card border-2 border-teal bg-teal px-6 text-lg font-bold text-white disabled:opacity-60"
      >
        {labels.submit}
      </button>
    </form>
  );
}
