"use client";

import React from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { ChartLoading } from "@/components/dashboard/ChartCard";

// Previously a static mock (unused). Now the real "Total Tonase" bar chart,
// fed by /api/finance/dashboard chart.data; shared by the finance/manager and
// admin dashboards.

export interface TonasePoint {
  label: string;
  tonase: number;
  isPeak?: boolean;
}

function CustomBar(props: {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  payload?: TonasePoint;
}) {
  const { x, y, width, height, payload } = props;
  const isPeak = payload?.isPeak || payload?.label === "18:00";
  return (
    <g className="group cursor-pointer">
      <rect x={x} y={y} width={width} height={height} fill="var(--chart-bar-bg)" rx={6} />
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        fill="#0095FF"
        rx={6}
        className={`transition-all duration-500 ease-in-out ${isPeak ? "[clip-path:inset(0%_0_0_0)]" : "[clip-path:inset(100%_0_0_0)]"} group-hover:[clip-path:inset(0%_0_0_0)]`}
      />
    </g>
  );
}

export default function TonaseChart({ data, isLoading }: { data: TonasePoint[]; isLoading: boolean }) {
  return (
    <div className="h-[300px] w-full">
      {isLoading ? (
        <ChartLoading />
      ) : (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 0, right: 0, left: -20, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--chart-grid)" />
            <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: "#9CA3AF", fontSize: 12 }} dy={10} />
            <YAxis axisLine={false} tickLine={false} tick={{ fill: "#9CA3AF", fontSize: 12 }} />
            <Tooltip
              cursor={false}
              contentStyle={{
                borderRadius: "16px",
                border: "none",
                boxShadow: "0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)",
                padding: "12px 16px",
              }}
              labelStyle={{ color: "#111827", fontWeight: "800", fontSize: "12px", display: "block", marginBottom: "4px" }}
              itemStyle={{ color: "#0095FF", fontWeight: "800", fontSize: "14px", padding: "0" }}
              formatter={(value) => [
                `${(Number(value || 0) / 100).toLocaleString("id-ID", { maximumFractionDigits: 2 })} Kw`,
                "Tonase",
              ]}
            />
            <Bar dataKey="tonase" barSize={24} isAnimationActive={false} shape={<CustomBar />} />
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
