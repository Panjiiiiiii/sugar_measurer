import React from "react";

/** KPI tile used on the finance/manager and admin dashboards. */
export function SummaryCard({
  label,
  value,
  tag,
  isLoading,
}: {
  label: string;
  value: string;
  tag: string;
  isLoading: boolean;
}) {
  return (
    <div className="bg-white border border-gray-100 rounded-[32px] p-6 shadow-sm space-y-4 min-w-0">
      <span className="px-3 py-1 bg-blue-50 text-[#0095FF] text-[10px] font-bold rounded-lg w-fit block">
        {tag}
      </span>
      <div className="space-y-1 min-w-0">
        {isLoading ? (
          <div className="h-7 w-40 bg-gray-100 rounded-lg animate-pulse" />
        ) : (
          <h3 className="text-xl font-bold text-gray-900 truncate" title={value}>
            {value}
          </h3>
        )}
        <span className="text-sm font-medium text-gray-400">{label}</span>
      </div>
    </div>
  );
}
