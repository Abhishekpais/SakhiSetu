"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavItem } from "@/lib/nav";

export function PortalNav({
  items,
  roleHome,
  labels,
  variant,
}: {
  items: NavItem[];
  roleHome: string;
  labels: Record<string, string>;
  variant: "rail" | "mobile" | "member";
}) {
  const pathname = usePathname();

  return (
    <ul className={variant === "rail" ? "space-y-1" : "flex gap-1.5"}>
      {items.map((item) => {
        const active =
          pathname === item.href ||
          (item.href !== roleHome && pathname.startsWith(item.href));
        const label = labels[item.labelKey] ?? item.labelKey;

        if (variant === "rail") {
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                prefetch={false}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-[44px] items-center gap-3 rounded-[8px] px-3 py-2 text-sm font-semibold transition-colors duration-[120ms] ${
                  active ? "bg-teal text-white shadow-xs" : "text-ink hover:bg-surface-low"
                }`}
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                  {item.icon}
                </span>
                <span className="truncate">{label}</span>
              </Link>
            </li>
          );
        }

        return (
          <li key={item.href}>
            <Link
              href={item.href}
              prefetch={false}
              aria-current={active ? "page" : undefined}
              className={`flex ${variant === "member" ? "min-h-[48px] px-3.5" : "min-h-[44px] px-3"} items-center gap-2 whitespace-nowrap rounded-[8px] border text-sm font-semibold transition-colors duration-[120ms] ${
                active
                  ? "border-teal bg-teal text-white shadow-xs"
                  : "border-transparent bg-transparent text-ink hover:bg-surface-low"
              }`}
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                {item.icon}
              </span>
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
