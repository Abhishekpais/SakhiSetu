"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type SpotlightTarget = {
  selector: string;
  label: string;
};

type Rect = { top: number; left: number; width: number; height: number };

export function dispatchSakhiHighlight(target: SpotlightTarget) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("sakhi:highlight", { detail: target }));
}

export function dispatchSakhiClearHighlight() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("sakhi:clear-highlight"));
}

/**
 * Full-screen dimmed spotlight overlay that highlights any DOM element matching
 * `selector` (with retry while Next.js routes mount) and auto-dismisses after 8s.
 */
export function SakhiSpotlight() {
  const [active, setActive] = useState<{ label: string; rect: Rect } | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectorRef = useRef<string | null>(null);

  const clear = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    selectorRef.current = null;
    setActive(null);
  }, []);

  const measureSelector = useCallback((selector: string): Rect | null => {
    const el = document.querySelector(selector);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    return { top: r.top, left: r.left, width: r.width, height: r.height };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function handleHighlight(e: Event) {
      const detail = (e as CustomEvent<SpotlightTarget>).detail;
      if (!detail?.selector) return;

      cancelled = false;
      selectorRef.current = detail.selector;

      let foundEl: Element | null = null;
      for (let i = 0; i < 30; i += 1) {
        if (cancelled) return;
        foundEl = document.querySelector(detail.selector);
        if (foundEl) break;
        await new Promise((r) => setTimeout(r, 150));
      }

      if (!foundEl || cancelled) return;
      foundEl.scrollIntoView({ behavior: "smooth", block: "center" });
      await new Promise((r) => setTimeout(r, 220));
      if (cancelled) return;

      const rect = measureSelector(detail.selector);
      if (!rect) return;

      if (timerRef.current) clearTimeout(timerRef.current);
      setActive({ label: detail.label, rect });
      timerRef.current = setTimeout(() => {
        setActive(null);
      }, 8000);
    }

    function handleReposition() {
      if (!selectorRef.current) return;
      const rect = measureSelector(selectorRef.current);
      if (rect) {
        setActive((prev) => (prev ? { ...prev, rect } : null));
      }
    }

    const onClear = () => clear();
    window.addEventListener("sakhi:highlight", handleHighlight);
    window.addEventListener("sakhi:clear-highlight", onClear);
    window.addEventListener("scroll", handleReposition, true);
    window.addEventListener("resize", handleReposition);

    return () => {
      cancelled = true;
      window.removeEventListener("sakhi:highlight", handleHighlight);
      window.removeEventListener("sakhi:clear-highlight", onClear);
      window.removeEventListener("scroll", handleReposition, true);
      window.removeEventListener("resize", handleReposition);
    };
  }, [clear, measureSelector]);

  if (!active) return null;

  const pad = 6;
  const top = Math.max(0, active.rect.top - pad);
  const left = Math.max(0, active.rect.left - pad);
  const width = active.rect.width + pad * 2;
  const height = active.rect.height + pad * 2;
  const tooltipTop = top > 92 ? top - 72 : top + height + 12;

  return (
    <div
      role="dialog"
      aria-label={active.label}
      onClick={clear}
      className="fixed inset-0 z-[60] cursor-pointer"
    >
      {/* Dimmed backdrop with transparent spotlight cut-out via box-shadow */}
      <div
        className="pointer-events-none fixed rounded-[14px] border-[3px] border-amber-400 animate-pulse"
        style={{
          top,
          left,
          width,
          height,
          boxShadow: "0 0 0 9999px rgba(15, 23, 42, 0.62)",
        }}
      />

      {/* Tooltip bubble */}
      <div
        className="pointer-events-none fixed z-[61] max-w-[280px] rounded-[12px] bg-teal px-3.5 py-2.5 text-white shadow-xl"
        style={{
          top: tooltipTop,
          left: Math.min(Math.max(12, left), Math.max(12, window.innerWidth - 292)),
        }}
      >
        <p className="text-sm font-bold leading-snug">{active.label}</p>
        <p className="mt-0.5 text-[11px] text-teal-100">Tap anywhere to dismiss</p>
      </div>
    </div>
  );
}
