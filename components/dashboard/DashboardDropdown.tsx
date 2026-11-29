"use client";

import React, { useState } from "react";
import { CaretDown } from "@phosphor-icons/react";

/**
 * The dropdown button used by the dashboards: "filter" is the date filter
 * above the KPI row, "chart" is the location picker in a chart header.
 */
export function DashboardDropdown<T extends string | null>({
  value,
  options,
  onChange,
  variant = "filter",
  align = "left",
  placeholder,
}: {
  value: T;
  options: { label: string; value: T }[];
  onChange: (value: T) => void;
  variant?: "filter" | "chart";
  align?: "left" | "right";
  /** Shown when `value` matches no option (defaults to the first option's label). */
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const label = options.find((o) => o.value === value)?.label ?? placeholder ?? options[0]?.label ?? "";

  const buttonClass =
    variant === "filter"
      ? "flex items-center gap-2 px-4 py-2 bg-white border border-gray-200 rounded-xl shadow-sm text-sm font-bold text-gray-900 hover:bg-gray-50 transition-all min-w-[120px] justify-between"
      : "flex items-center gap-2 px-4 py-2 border border-gray-200 rounded-xl text-sm font-bold text-gray-900 hover:bg-gray-50 transition-all min-w-[120px] justify-between";

  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} suppressHydrationWarning className={buttonClass}>
        {label}
        <CaretDown
          size={variant === "filter" ? 16 : 14}
          weight="bold"
          className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div
            className={`absolute top-full ${align === "right" ? "right-0" : "left-0"} mt-2 w-48 bg-white border border-gray-100 rounded-2xl shadow-xl z-20 py-2 overflow-hidden animate-in fade-in slide-in-from-top-1 duration-200`}
          >
            {options.map((opt) => (
              <button
                key={String(opt.value)}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full text-left px-4 py-2.5 text-sm transition-colors ${
                  value === opt.value
                    ? "bg-blue-50 text-[#0095FF] font-bold"
                    : "text-gray-600 hover:bg-gray-50 font-semibold"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
