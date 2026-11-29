/** Shared by the finance/manager dashboard and the admin dashboard. */

export type FilterType = "today" | "week" | "month" | "year" | "all";

export const FILTER_OPTIONS: { label: string; value: FilterType }[] = [
  { label: "Today", value: "today" },
  { label: "Week", value: "week" },
  { label: "Month", value: "month" },
  { label: "Year", value: "year" },
  { label: "All", value: "all" },
];

export function filterLabel(filter: FilterType) {
  return FILTER_OPTIONS.find((o) => o.value === filter)?.label ?? "Today";
}

export interface DashboardLocationCard {
  id: string;
  name: string;
  sugar_price: number;
  account_balance: number;
  paid_tonase: number;
  queue_tonase: number;
  transaction_in: number;
  transaction_out: number;
}

/** Response shape of GET /api/finance/dashboard (data field). */
export interface DashboardData {
  filter: FilterType;
  kpi: {
    total_kas: number;
    total_tonase: number;
    total_transaksi_keluar: number;
  };
  chart: {
    location_id: string | null;
    data: { label: string; tonase: number }[];
  };
  locations: DashboardLocationCard[];
}

export function formatRupiah(value: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
}

/** Stored weight / 100 = kwintal, the same conversion the rest of the app uses. */
export function formatKw(value: number) {
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(value / 100) + " Kw";
}

/**
 * Start of the dashboard filter period, mirroring getDateRange() in
 * /api/finance/dashboard (week starts Monday). null for "all".
 */
export function filterStartDate(filter: FilterType, now = new Date()): Date | null {
  const start = new Date(now);
  switch (filter) {
    case "today":
      start.setHours(0, 0, 0, 0);
      return start;
    case "week": {
      const day = now.getDay();
      start.setDate(now.getDate() - (day === 0 ? 6 : day - 1));
      start.setHours(0, 0, 0, 0);
      return start;
    }
    case "month":
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
      return start;
    case "year":
      start.setMonth(0, 1);
      start.setHours(0, 0, 0, 0);
      return start;
    case "all":
      return null;
  }
}
