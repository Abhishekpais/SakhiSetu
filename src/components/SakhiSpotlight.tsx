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
  const runIdRef = useRef(0);

  const clear = useCallback(() => {
    runIdRef.current += 1;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    selectorRef.current = null;
    setActive(null);
  }, []);

  const findVisibleElement = useCallback((selectorList: string): Element | null => {
    const selectors = selectorList
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const sel of selectors) {
      try {
        const el = document.querySelector(sel);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return el;
      } catch {
        // Ignore invalid selector segments
      }
    }
    return null;
  }, []);

  const measureSelector = useCallback(
    (selectorList: string): Rect | null => {
      const el = findVisibleElement(selectorList);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, left: r.left, width: r.width, height: r.height };
    },
    [findVisibleElement],
  );

  useEffect(() => {
    async function handleHighlight(e: Event) {
      const detail = (e as CustomEvent<SpotlightTarget>).detail;
      if (!detail?.selector) return;

      const myRunId = ++runIdRef.current;
      selectorRef.current = detail.selector;

      let foundEl: Element | null = null;
      for (let i = 0; i < 30; i += 1) {
        if (runIdRef.current !== myRunId) return;
        foundEl = findVisibleElement(detail.selector);
        if (foundEl) break;
        await new Promise((r) => setTimeout(r, 120));
      }

      if (!foundEl || runIdRef.current !== myRunId) return;
      foundEl.scrollIntoView({ behavior: "smooth", block: "center" });
      await new Promise((r) => setTimeout(r, 220));
      if (runIdRef.current !== myRunId) return;

      const rect = measureSelector(detail.selector);
      if (!rect) return;

      if (timerRef.current) clearTimeout(timerRef.current);
      setActive({ label: detail.label, rect });
      timerRef.current = setTimeout(() => {
        if (runIdRef.current === myRunId) setActive(null);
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
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") clear();
    };
    window.addEventListener("sakhi:highlight", handleHighlight);
    window.addEventListener("sakhi:clear-highlight", onClear);
    window.addEventListener("scroll", handleReposition, true);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("keydown", onKeyDown);

    return () => {
      runIdRef.current += 1;
      window.removeEventListener("sakhi:highlight", handleHighlight);
      window.removeEventListener("sakhi:clear-highlight", onClear);
      window.removeEventListener("scroll", handleReposition, true);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [clear, findVisibleElement, measureSelector]);

  if (!active) return null;

  const pad = 8;
  const top = Math.max(4, active.rect.top - pad);
  const left = Math.max(4, active.rect.left - pad);
  const width = Math.min(active.rect.width + pad * 2, window.innerWidth - 8);
  const height = Math.min(active.rect.height + pad * 2, window.innerHeight - 8);
  const tooltipTop = top > 96 ? top - 82 : Math.min(window.innerHeight - 96, top + height + 12);

  return (
    <div
      role="dialog"
      aria-label={active.label}
      onClick={clear}
      className="fixed inset-0 z-[70] cursor-pointer"
    >
      {/* Dimmed backdrop with glowing spotlight cut-out */}
      <div
        className="pointer-events-none fixed rounded-[16px] border-[3px] border-amber-400 transition-all duration-300 ease-out"
        style={{
          top,
          left,
          width,
          height,
          boxShadow: "0 0 0 5px rgba(251, 191, 36, 0.32), 0 0 0 9999px rgba(15, 23, 42, 0.58)",
        }}
      />

      {/* Floating Sakhi pointer tooltip */}
      <div
        className="pointer-events-none fixed z-[71] max-w-[300px] rounded-[14px] border border-amber-300/60 bg-teal px-4 py-2.5 text-white shadow-2xl transition-all duration-300 ease-out"
        style={{
          top: tooltipTop,
          left: Math.min(Math.max(12, left), Math.max(12, window.innerWidth - 312)),
        }}
      >
        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-200">
          <span aria-hidden="true">✦</span>
          <span>Sakhi</span>
        </div>
        <p className="mt-0.5 text-sm font-bold leading-snug">{active.label}</p>
        <p className="mt-1 text-[11px] text-teal-100/90">Tap anywhere to dismiss</p>
      </div>
    </div>
  );
}
