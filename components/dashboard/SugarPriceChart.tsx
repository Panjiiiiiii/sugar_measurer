"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTheme } from "@/components/ThemeProvider";
import { ChartLoading } from "@/components/dashboard/ChartCard";
import { filterStartDate, formatRupiah, type FilterType } from "@/lib/dashboard";

/**
 * "Harga Tebu" step-line chart from GET /api/finance/sugar-log/chart.
 * One line per location when locationId is null ("Semua Lokasi").
 * Follows the dashboard date filter (start of the period → now).
 */

interface ApiSeries {
  location_id: string;
  location_name: string;
  points: { date: string; price: number }[];
}

// Categorical slots in fixed order (validated: scripts/validate_palette.js, light + dark).
// Color follows the location (its index in `locationOrder`, the full location list), never its rank.
const SERIES_LIGHT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const SERIES_DARK = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];

type Row = { t: number } & Record<string, number | null>;

/** Merge per-location step series onto one time axis, forward-filling each price. */
function mergeSeries(series: ApiSeries[]): Row[] {
  const times = new Set<number>();
  for (const s of series) for (const p of s.points) times.add(new Date(p.date).getTime());
  const sorted = [...times].sort((a, b) => a - b);

  const cursors = series.map(() => 0);
  const last: (number | null)[] = series.map(() => null);

  return sorted.map((t) => {
    const row: Row = { t };
    series.forEach((s, i) => {
      while (cursors[i] < s.points.length && new Date(s.points[cursors[i]].date).getTime() <= t) {
        last[i] = s.points[cursors[i]].price;
        cursors[i]++;
      }
      row[s.location_id] = last[i];
    });
    return row;
  });
}

function tickFormatter(filter: FilterType) {
  const fmt =
    filter === "today"
      ? new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" })
      : filter === "week" || filter === "month"
        ? new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "Asia/Jakarta" })
        : new Intl.DateTimeFormat("id-ID", { month: "short", year: "2-digit", timeZone: "Asia/Jakarta" });
  return (t: number) => fmt.format(new Date(t));
}

const tooltipDate = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

const compactRupiah = (v: number) =>
  "Rp " + new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 }).format(v);

export default function SugarPriceChart({
  filter,
  locationId,
  locationOrder,
}: {
  filter: FilterType;
  /** null = all locations */
  locationId: string | null;
  /** All location ids in a stable order; a location keeps its color when filtered. */
  locationOrder: string[];
}) {
  const { theme } = useTheme();
  const palette = theme === "dark" ? SERIES_DARK : SERIES_LIGHT;

  // Loading is derived: the result belongs to a request key; a new key means loading.
  const requestKey = `${filter}|${locationId ?? ""}`;
  const [result, setResult] = useState<{ key: string; series: ApiSeries[]; error: string | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams();
    const start = filterStartDate(filter);
    if (start) params.set("start", start.toISOString());
    if (locationId) params.set("location_id", locationId);

    fetch(`/api/finance/sugar-log/chart?${params}`, { credentials: "include" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Gagal memuat data harga");
        return res.json();
      })
      .then((json) => {
        if (!cancelled) setResult({ key: requestKey, series: json.data ?? [], error: null });
      })
      .catch((err: Error) => {
        if (!cancelled) setResult({ key: requestKey, series: [], error: err.message });
      });

    return () => { cancelled = true; };
  }, [filter, locationId, requestKey]);

  const isLoading = result?.key !== requestKey;
  const series = useMemo(() => (isLoading ? [] : result?.series ?? []), [isLoading, result]);
  const error = isLoading ? null : result?.error ?? null;

  const visible = useMemo(() => series.filter((s) => s.points.length > 0), [series]);
  const rows = useMemo(() => mergeSeries(visible), [visible]);
  const colorOf = (id: string, fallback: number) => {
    const idx = locationOrder.indexOf(id);
    return palette[(idx >= 0 ? idx : fallback) % palette.length];
  };

  if (isLoading) return <ChartLoading />;
  if (error) return <ChartLoading text={error} />;
  if (rows.length === 0) return <ChartLoading text="Belum ada data harga pada periode ini" />;

  return (
    <div className="flex flex-col gap-4">
      <div className="h-[300px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--chart-grid)" />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={["dataMin", "dataMax"]}
              tickFormatter={tickFormatter(filter)}
              axisLine={false}
              tickLine={false}
              tick={{ fill: "#9CA3AF", fontSize: 12 }}
              dy={10}
              minTickGap={24}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              tick={{ fill: "#9CA3AF", fontSize: 12 }}
              tickFormatter={compactRupiah}
              width={72}
              domain={["auto", "auto"]}
            />
            <Tooltip
              cursor={{ stroke: "#9CA3AF", strokeDasharray: "3 3" }}
              contentStyle={{
                borderRadius: "16px",
                border: "none",
                boxShadow: "0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)",
                padding: "12px 16px",
              }}
              labelStyle={{ color: "#111827", fontWeight: "800", fontSize: "12px", marginBottom: "4px" }}
              itemStyle={{ color: "#111827", fontWeight: "700", fontSize: "13px", padding: "0" }}
              labelFormatter={(t) => tooltipDate.format(new Date(Number(t)))}
              formatter={(value, name) => [
                value == null ? "-" : `${formatRupiah(Number(value))}/kg`,
                visible.find((s) => s.location_id === name)?.location_name ?? String(name),
              ]}
            />
            {visible.map((s, i) => (
              <Line
                key={s.location_id}
                dataKey={s.location_id}
                name={s.location_id}
                type="stepAfter"
                stroke={colorOf(s.location_id, i)}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--background, #fff)" }}
                connectNulls={false}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* Legend: names in text color, so identity never relies on line color alone */}
      {visible.length > 1 && (
        <ul className="flex flex-wrap items-center gap-x-6 gap-y-2 pl-2">
          {visible.map((s, i) => (
            <li key={s.location_id} className="flex items-center gap-2 text-xs font-semibold text-gray-600">
              <span className="w-4 h-[2px] rounded-full" style={{ background: colorOf(s.location_id, i) }} />
              {s.location_name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
