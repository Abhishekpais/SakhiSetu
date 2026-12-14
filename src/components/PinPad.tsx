"use client";

import { useState } from "react";
import { speak } from "@/lib/speech";

/**
 * The only thing anyone types is a PIN, on a large number pad.
 * Digits are never spoken back by the audio button.
 */
export function PinPad({
  length,
  minLength,
  name = "pin",
  prompt,
  submitLabel = "Continue",
  listenLabel = "Listen",
  locale = "en",
  disabled = false,
}: {
  length: number;
  minLength?: number;
  name?: string;
  prompt: string;
  submitLabel?: string;
  listenLabel?: string;
  locale?: string;
  disabled?: boolean;
}) {
  const [value, setValue] = useState("");
  const minimum = minLength ?? length;
  const full = value.length >= minimum && value.length <= length;

  function push(digit: string) {
    setValue((current) => (current.length >= length ? current : current + digit));
  }

  return (
    <div>
      <input type="hidden" name={name} value={value} />
      <p className="mb-2 text-base font-semibold text-ink">{prompt}</p>

      <div className="mb-3 flex items-center gap-2" aria-live="polite">
        <div className="flex flex-wrap gap-1.5" aria-hidden="true">
          {Array.from({ length }).map((_, index) => (
            <span
              key={index}
              className={`flex h-11 w-8 items-center justify-center rounded-[8px] border text-xl font-bold transition-colors duration-[120ms] ${
                index < value.length ? "border-teal bg-teal text-white" : "border-line bg-surface-low text-muted"
              }`}
            >
              {index < value.length ? "•" : ""}
            </span>
          ))}
        </div>
        <span className="sr-only">{`${value.length} of ${length} digits entered`}</span>
      </div>

      <div className="grid max-w-[320px] grid-cols-3 gap-2">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
          <button
            key={digit}
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              push(digit);
            }}
            onClick={(e) => {
              if (e.detail === 0) push(digit);
            }}
            aria-label={digit}
            className="min-h-[56px] rounded-[8px] border border-line bg-white text-xl font-bold text-ink shadow-2xs hover:bg-surface-low active:bg-surface-container"
          >
            {digit}
          </button>
        ))}
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            setValue((current) => current.slice(0, -1));
          }}
          onClick={(e) => {
            if (e.detail === 0) setValue((current) => current.slice(0, -1));
          }}
          aria-label="Delete last digit"
          className="min-h-[56px] rounded-[8px] border border-line bg-white text-xl font-bold text-ink hover:bg-surface-low active:bg-surface-container"
        >
          ⌫
        </button>
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            push("0");
          }}
          onClick={(e) => {
            if (e.detail === 0) push("0");
          }}
          aria-label="0"
          className="min-h-[56px] rounded-[8px] border border-line bg-white text-xl font-bold text-ink shadow-2xs hover:bg-surface-low active:bg-surface-container"
        >
          0
        </button>
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            setValue("");
          }}
          onClick={(e) => {
            if (e.detail === 0) setValue("");
          }}
          aria-label="Clear"
          className="min-h-[56px] rounded-[8px] border border-line bg-white text-sm font-semibold text-muted hover:bg-surface-low active:bg-surface-container"
        >
          Clear
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={!full || disabled}
          className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-[8px] border border-teal bg-teal px-6 text-base font-bold text-white shadow-xs transition-colors duration-[120ms] hover:bg-teal-dark disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitLabel}
        </button>
        <button
          type="button"
          onClick={() => void speak(prompt, locale)}
          className="inline-flex min-h-[52px] items-center gap-2 rounded-full border border-teal bg-white px-4 text-sm font-semibold text-teal transition-colors duration-[120ms] hover:bg-surface-variant/40"
          aria-label={listenLabel}
        >
          <span aria-hidden="true">🔊</span>
          {listenLabel}
        </button>
      </div>
    </div>
  );
}
