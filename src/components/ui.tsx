import type { ReactNode } from "react";
import { formatRupees } from "@/lib/money";

export function buttonClass(
  variant: "primary" | "secondary" | "danger" | "quiet" = "primary",
  size: "member" | "normal" = "normal",
): string {
  const base =
    "inline-flex items-center justify-center gap-2 rounded-[8px] border font-semibold transition-colors duration-[120ms] ease-out disabled:cursor-not-allowed disabled:opacity-60";
  const height = size === "member" ? "min-h-[56px] px-6 text-lg" : "min-h-[44px] px-4 text-sm sm:text-base";
  const tones: Record<string, string> = {
    primary: "bg-teal text-white border-teal hover:bg-teal-dark shadow-xs",
    secondary: "bg-card text-teal border-teal hover:bg-surface-variant/40",
    danger: "bg-danger text-white border-danger hover:bg-[#93000a]",
    quiet: "bg-transparent text-ink border-line hover:bg-surface-low",
  };
  return `${base} ${height} ${tones[variant]}`;
}

export function Card({
  title,
  subtitle,
  children,
  tone = "default",
  as: Tag = "section",
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  tone?: "default" | "today" | "danger" | "plain";
  as?: "section" | "div" | "article";
}) {
  const tones: Record<string, string> = {
    default: "bg-card border border-line shadow-[0_1px_3px_rgba(27,28,25,0.04)]",
    today: "bg-gold-soft/55 border border-marigold shadow-[0_1px_3px_rgba(27,28,25,0.04)]",
    danger: "bg-danger-soft/60 border border-danger shadow-[0_1px_3px_rgba(27,28,25,0.04)]",
    plain: "bg-transparent border border-transparent",
  };
  return (
    <Tag className={`rounded-[12px] p-4 sm:p-5 ${tones[tone]}`}>
      {title ? (
        <h2 className="font-display mb-1 text-lg font-bold leading-snug text-ink sm:text-xl">{title}</h2>
      ) : null}
      {subtitle ? <p className="mb-3 text-sm text-muted sm:text-base">{subtitle}</p> : null}
      <div className={title || subtitle ? "mt-2" : ""}>{children}</div>
    </Tag>
  );
}

export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <div className="rounded-[12px] border border-line bg-card p-4 shadow-[0_1px_3px_rgba(27,28,25,0.04)]">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className="font-display mt-1.5 text-2xl font-bold tabular-nums text-ink">{value}</p>
      {note ? <p className="mt-1 text-sm text-muted">{note}</p> : null}
    </div>
  );
}

export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "success" | "warning" | "danger" | "info" | "gold";
}) {
  const tones: Record<string, string> = {
    neutral: "bg-surface-container text-ink border-line",
    success: "bg-emerald-soft/65 text-[#00391d] border-success/40",
    warning: "bg-gold-soft text-[#3e2e00] border-warning/40",
    danger: "bg-danger-soft text-[#93000a] border-danger/40",
    info: "bg-surface-variant text-teal border-teal/30",
    gold: "bg-gold-soft text-[#3e2e00] border-marigold",
  };
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold sm:text-sm ${tones[tone]}`}>
      {children}
    </span>
  );
}

export function Banner({
  tone = "info",
  title,
  children,
}: {
  tone?: "info" | "success" | "warning" | "danger";
  title?: string;
  children?: ReactNode;
}) {
  const tones: Record<string, string> = {
    info: "border-teal/30 bg-surface-variant/60 text-ink",
    success: "border-success/40 bg-emerald-soft/50 text-[#00391d]",
    warning: "border-marigold/60 bg-gold-soft/70 text-[#3e2e00]",
    danger: "border-danger/40 bg-danger-soft/70 text-[#93000a]",
  };
  const icon: Record<string, string> = {
    info: "ⓘ",
    success: "✔",
    warning: "!",
    danger: "✕",
  };
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={`flex gap-3 rounded-[12px] border p-3.5 ${tones[tone]}`}
    >
      <span aria-hidden="true" className="text-lg font-bold">
        {icon[tone]}
      </span>
      <div>
        {title ? <p className="font-display font-bold">{title}</p> : null}
        {children ? <div className="text-sm sm:text-base">{children}</div> : null}
      </div>
    </div>
  );
}

export function Table({
  columns,
  children,
  caption,
}: {
  columns: string[];
  children: ReactNode;
  caption?: string;
}) {
  return (
    <div className="overflow-x-auto rounded-[12px] border border-line bg-card shadow-[0_1px_3px_rgba(27,28,25,0.04)]">
      <table className="w-full min-w-[520px] border-collapse text-left">
        {caption ? <caption className="px-4 py-2.5 text-left text-sm text-muted">{caption}</caption> : null}
        <thead>
          <tr className="border-b border-line bg-surface-low">
            {columns.map((column) => (
              <th key={column} scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line/60">{children}</tbody>
      </table>
    </div>
  );
}

export function StepBar({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="mb-4 flex flex-wrap items-center gap-2" aria-label="Progress">
      {steps.map((step, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li key={step} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={`flex h-8 w-8 items-center justify-center rounded-full border text-sm font-bold ${
                done
                  ? "border-success bg-success text-white"
                  : active
                    ? "border-teal bg-teal text-white"
                    : "border-line bg-card text-muted"
              }`}
            >
              {done ? "✓" : index + 1}
            </span>
            <span className={`text-sm ${active ? "font-bold text-ink" : "text-muted"}`}>
              {step}
              <span className="sr-only">{` (step ${index + 1} of ${steps.length})`}</span>
            </span>
            {index < steps.length - 1 ? (
              <span aria-hidden="true" className="mx-1 text-muted">
                →
              </span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="rounded-[12px] border border-dashed border-line bg-surface-low/60 p-8 text-center">
      <p aria-hidden="true" className="text-3xl text-muted">
        ◦
      </p>
      <p className="font-display mt-2 font-bold text-ink">{title}</p>
      {hint ? <p className="mt-1 text-sm text-muted">{hint}</p> : null}
    </div>
  );
}

export function Money({ paise, bold = true }: { paise: number; bold?: boolean }) {
  return (
    <span className={`tabular-nums ${bold ? "font-bold" : ""}`}>{formatRupees(paise)}</span>
  );
}

export function Why({ children }: { children: ReactNode }) {
  return (
    <p className="mt-2 flex gap-2 text-sm text-muted">
      <span aria-hidden="true">↳</span>
      <span>{children}</span>
    </p>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-ink">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

export const inputClass =
  "w-full rounded-[8px] border border-line bg-white px-3.5 py-2.5 text-ink placeholder:text-outline transition-colors duration-[120ms] focus:border-teal focus:outline-none";
