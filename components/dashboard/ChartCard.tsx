import React from "react";

/** Card shell for dashboard charts: title + period tag on the left, control on the right. */
export function ChartCard({
  title,
  tag,
  action,
  children,
}: {
  title: string;
  tag: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-white border border-gray-100 rounded-2xl p-8 shadow-sm">
      <div className="flex items-center justify-between mb-8">
        <div className="flex items-center gap-3">
          <h2 className="text-xl font-bold text-gray-900">{title}</h2>
          <span className="px-3 py-1 bg-blue-50 text-[#0095FF] text-xs font-bold rounded-lg">{tag}</span>
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

export function ChartLoading({ height = 300, text = "Memuat data..." }: { height?: number; text?: string }) {
  return (
    <div style={{ height }} className="flex items-center justify-center text-gray-300 text-sm font-semibold">
      {text}
    </div>
  );
}
