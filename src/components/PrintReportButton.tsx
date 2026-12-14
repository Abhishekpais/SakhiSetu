"use client";

export function PrintReportButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="min-h-[40px] rounded-[8px] border border-line bg-white px-3.5 text-sm font-semibold text-ink transition-colors hover:bg-surface-low print:hidden"
    >
      Print Group Report
    </button>
  );
}
