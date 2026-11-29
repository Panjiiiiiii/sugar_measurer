"use client";

import React from "react";
import axios from "@/lib/axios";
import { SummaryCard } from "@/components/dashboard/SummaryCard";
import { DashboardDropdown } from "@/components/dashboard/DashboardDropdown";
import { ChartCard } from "@/components/dashboard/ChartCard";
import TonaseChart from "@/components/dashboard/TonaseChart";
import SugarPriceChart from "@/components/dashboard/SugarPriceChart";
import {
  FILTER_OPTIONS,
  filterLabel as getFilterLabel,
  formatKw,
  formatRupiah,
  type DashboardData,
  type FilterType,
} from "@/lib/dashboard";

/**
 * Admin dashboard: same filter controls, KPI row and chart cards as the
 * finance/manager dashboard (shared components), across all locations.
 * The date filter and the location dropdown drive both charts.
 */
export default function AdminDashboardPage() {
  const [filter, setFilter] = React.useState<FilterType>("today");
  const [locationId, setLocationId] = React.useState<string | null>(null);
  const [data, setData] = React.useState<DashboardData | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);

  React.useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    const params: Record<string, string> = { filter };
    if (locationId) params.location_id = locationId;

    axios
      .get("/api/finance/dashboard", { params })
      .then((res) => { if (!cancelled) setData(res.data.data); })
      .catch((err) => console.error("Failed to fetch dashboard:", err))
      .finally(() => { if (!cancelled) setIsLoading(false); });

    return () => { cancelled = true; };
  }, [filter, locationId]);

  // Keep the location list from the last response so the dropdown does not
  // empty while a new filter loads.
  const [locations, setLocations] = React.useState<{ id: string; name: string }[]>([]);
  React.useEffect(() => {
    if (data?.locations) setLocations(data.locations.map((l) => ({ id: l.id, name: l.name })));
  }, [data]);

  const filterLabel = getFilterLabel(filter);
  const locationOptions: { label: string; value: string | null }[] = [
    { label: "Semua Lokasi", value: null },
    ...locations.map((l) => ({ label: l.name, value: l.id })),
  ];
  const locationOrder = React.useMemo(() => locations.map((l) => l.id), [locations]);
  const locationAction = (
    <DashboardDropdown
      variant="chart"
      align="right"
      value={locationId}
      options={locationOptions}
      onChange={setLocationId}
    />
  );

  return (
    <div className="space-y-8">
      {/* Date Filter */}
      <div className="relative z-20">
        <DashboardDropdown value={filter} options={FILTER_OPTIONS} onChange={setFilter} />
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        <SummaryCard
          label="Total Kas"
          value={isLoading ? "—" : formatRupiah(data?.kpi.total_kas ?? 0)}
          tag={filterLabel}
          isLoading={isLoading}
        />
        <SummaryCard
          label="Total Tonase"
          value={isLoading ? "—" : formatKw(data?.kpi.total_tonase ?? 0)}
          tag={filterLabel}
          isLoading={isLoading}
        />
        <SummaryCard
          label="Total Transaksi Keluar"
          value={isLoading ? "—" : formatRupiah(data?.kpi.total_transaksi_keluar ?? 0)}
          tag={filterLabel}
          isLoading={isLoading}
        />
      </div>

      {/* Price chart above the tonase chart */}
      <ChartCard title="Harga Tebu" tag={filterLabel} action={locationAction}>
        <SugarPriceChart filter={filter} locationId={locationId} locationOrder={locationOrder} />
      </ChartCard>

      <ChartCard title="Total Tonase" tag={filterLabel} action={locationAction}>
        <TonaseChart data={data?.chart.data ?? []} isLoading={isLoading} />
      </ChartCard>
    </div>
  );
}
