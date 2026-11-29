"use client";

import React from "react";
import { Select } from "@/components/ui";
import type { LocationOption } from "@/components/admin/types";

export type TransaksiTab = "timbangan" | "transfer";

const TABS: { value: TransaksiTab; label: string }[] = [
  { value: "timbangan", label: "Timbangan" },
  { value: "transfer", label: "Transfer" },
];

export function TransaksiTabBar({
  active,
  onChange,
}: {
  active: TransaksiTab;
  onChange: (tab: TransaksiTab) => void;
}) {
  return (
    <div className="inline-flex items-center gap-1 p-1 bg-white border border-gray-100 rounded-xl shadow-sm w-fit">
      {TABS.map((tab) => (
        <button
          key={tab.value}
          onClick={() => onChange(tab.value)}
          className={`px-5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
            active === tab.value ? "bg-[#0095FF] text-white dark:text-zinc-950" : "text-gray-500 hover:bg-gray-50"
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

/** "Semua Lokasi" + every location; empty value = all. */
export function LocationSelect({
  value,
  locations,
  onChange,
}: {
  value: string;
  locations: LocationOption[];
  onChange: (locationId: string) => void;
}) {
  return (
    <div className="w-44">
      <Select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        options={[{ value: "", label: "Semua Lokasi" }, ...locations.map((l) => ({ value: l.id, label: l.name }))]}
      />
    </div>
  );
}
