"use client";

import React, { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Export } from "@phosphor-icons/react";
import axios from "@/lib/axios";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { AntrianTable } from "@/components/dashboard/AntrianTable";
import { RiwayatTimbanganTable } from "@/components/dashboard/RiwayatTimbanganTable";
import TimbanganFilterModal from "@/components/dashboard/TimbanganFilterModal";
import { StatCard } from "@/components/ui/StatCard";
import { LocationSelect } from "@/components/admin/TransaksiTabs";
import type { LocationOption } from "@/components/admin/types";
import {
  exportTimbanganXlsx,
  timbanganFilterParams,
  type TimbanganHistoryItem,
} from "@/lib/exports/timbangan";

interface ApiAntrianItem {
  id: string; tanggal_transaksi: string; loading_in: string;
  no_pol_truck: string; nama_driver: string; type_ownership: string | null;
  nama_petani: string; bruto: number; location?: string;
}

interface TimbanganHistoryResponse {
  statusCode: number;
  kpi: { paid: number; unpaid: number; inqueue: number };
  data: { inQueue: ApiAntrianItem[]; history: TimbanganHistoryItem[] };
  page?: { number_page: number; total_page: number; total_data: number; per_page: number };
}

const RIWAYAT_LIMIT = 10;

function formatCurrency(value: number) {
  return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value || 0);
}

/**
 * Read-only copy of the branch weighing page (app/[role]/timbangan) across
 * all locations: same KPI cards, queue + history tables, filter modal and export.
 */
export function AdminTimbanganTab({
  locations,
  tabBar,
  onLocationChange,
}: {
  locations: LocationOption[];
  tabBar: React.ReactNode;
  onLocationChange: (locationId: string) => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const locationId = searchParams.get("location_id") ?? "";
  const currentPage = Number(searchParams.get("page") || 1);

  const [isLoading, setIsLoading] = useState(true);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [antrian, setAntrian] = useState<React.ComponentProps<typeof AntrianTable>["data"]>([]);
  const [riwayat, setRiwayat] = useState<React.ComponentProps<typeof RiwayatTimbanganTable>["data"]>([]);
  const [summary, setSummary] = useState({ inQueue: 0, paid: 0, unpaid: 0 });
  const [pagination, setPagination] = useState({ per_page: RIWAYAT_LIMIT, number_page: 1, total_page: 1, total_data: 0 });

  const selectedLocation = locations.find((l) => l.id === locationId);
  const isAll = !locationId;

  // Harga patokan: one location → its price; all → range across locations.
  const prices = locations.map((l) => l.sugar_price ?? 0).filter((p) => p > 0);
  const priceValue = selectedLocation
    ? formatCurrency(selectedLocation.sugar_price ?? 0)
    : prices.length === 0
      ? "Rp 0"
      : Math.min(...prices) === Math.max(...prices)
        ? formatCurrency(prices[0])
        : `${formatCurrency(Math.min(...prices))} – ${formatCurrency(Math.max(...prices))}`;

  useEffect(() => {
    let cancelled = false;
    const base = locationId ? { location_id: locationId } : {};

    (async () => {
      setIsLoading(true);
      try {
        const [antrianRes, riwayatRes] = await Promise.all([
          axios.get<TimbanganHistoryResponse>("/api/history/transaction", { params: { limit: 10, ...base } }),
          axios.get<TimbanganHistoryResponse>("/api/history/transaction", {
            params: { page: currentPage, limit: RIWAYAT_LIMIT, ...base, ...timbanganFilterParams(searchParams) },
          }),
        ]);
        if (cancelled) return;

        setSummary({
          inQueue: Number(antrianRes.data?.kpi?.inqueue ?? 0),
          paid: Number(antrianRes.data?.kpi?.paid ?? 0),
          unpaid: Number(antrianRes.data?.kpi?.unpaid ?? 0),
        });
        setAntrian((antrianRes.data?.data?.inQueue ?? []).map((item) => ({
          id: item.id, transaction_date: item.tanggal_transaksi, loading_in: item.loading_in,
          license_plate: item.no_pol_truck, driver_name: item.nama_driver,
          ownership_type: item.type_ownership ?? "", customer_name: item.nama_petani,
          bruto_weight: item.bruto, location: item.location,
        })));
        setRiwayat((riwayatRes.data?.data?.history ?? []).map((item) => ({
          id: item.id, transaction_date: item.tanggal_transaksi, loading_in: item.loading_in,
          loading_out: item.loading_out, license_plate: item.no_pol_truck, driver_name: item.nama_driver,
          ownership_type: item.type_ownership ?? "", customer_name: item.nama_petani,
          bruto_weight: item.bruto, tarra_weight: item.tara, netto_weight: item.netto,
          total_price: item.amount, payment_method: item.payment_method,
          status: item.status as "paid" | "unpaid", location: item.location,
        })));
        const page = riwayatRes.data?.page;
        setPagination({
          per_page: RIWAYAT_LIMIT,
          number_page: page?.number_page || currentPage,
          total_page: page?.total_page || 1,
          total_data: page?.total_data || 0,
        });
      } catch (error) {
        if (cancelled) return;
        console.error("Error fetching timbangan data:", error);
        setAntrian([]); setRiwayat([]); setSummary({ inQueue: 0, paid: 0, unpaid: 0 });
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [searchParams, currentPage, locationId]);

  const pushParams = (next: URLSearchParams) => router.push(`${pathname}?${next.toString()}`);

  const handlePageChange = (page: number) => {
    const next = new URLSearchParams(searchParams.toString());
    if (page > 1) next.set("page", String(page));
    else next.delete("page");
    pushParams(next);
  };

  const handleExport = async () => {
    try {
      const response = await axios.get<TimbanganHistoryResponse>("/api/history/transaction", {
        params: {
          page: 1,
          limit: pagination.total_data || 1000,
          ...(locationId ? { location_id: locationId } : {}),
          ...timbanganFilterParams(searchParams),
        },
      });
      exportTimbanganXlsx(response.data?.data?.history ?? [], searchParams, {
        scope: selectedLocation?.name ?? "Semua Lokasi",
      });
    } catch (error) {
      console.error("Error exporting timbangan data:", error);
    }
  };

  return (
    <div className="flex flex-col w-full max-w-full pb-10 gap-8">
      <div className="flex flex-col gap-4">
        <PageHeader
          title="Data Transaksi"
          extraActions={<LocationSelect value={locationId} locations={locations} onChange={onLocationChange} />}
          thirdAction={{ label: "Export", onClick: handleExport, icon: <Export size={18} weight="bold" />, variant: "white" }}
          secondaryAction={{ label: "Filter", onClick: () => setIsFilterOpen(true) }}
        />
        {tabBar}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <StatCard label="Today" value={`${summary.inQueue} Truk`} title="Dalam Antrian" />
        <StatCard label="Today" value={formatCurrency(summary.paid)} title="Dibayar" />
        <StatCard label="Today" value={formatCurrency(summary.unpaid)} title="Belum Dibayar" />
        <StatCard label="Harga Patokan" value={priceValue} title={isAll ? "Harga tebu (semua lokasi)" : "Harga tebu"} />
      </div>

      <div className="flex flex-col gap-8">
        <AntrianTable data={antrian} isLoading={isLoading} role="admin" readOnly showLocation={isAll} />
        <RiwayatTimbanganTable
          data={riwayat}
          isLoading={isLoading}
          readOnly
          showLocation={isAll}
          pagination={pagination}
          onPageChange={handlePageChange}
        />
      </div>

      <TimbanganFilterModal
        isOpen={isFilterOpen}
        onClose={() => setIsFilterOpen(false)}
        initialValues={{
          startDate: searchParams.get("start_date") ?? "",
          endDate: searchParams.get("end_date") ?? "",
          customer: searchParams.get("customer") ?? "",
          ownership_type: (searchParams.get("ownership_type") ?? "") as "farmer" | "private" | "",
          status: (searchParams.get("status") ?? "") as "paid" | "unpaid" | "",
        }}
        onApply={(f) => {
          const next = new URLSearchParams();
          next.set("tab", "timbangan");
          if (locationId) next.set("location_id", locationId);
          if (f.startDate) next.set("start_date", f.startDate);
          if (f.endDate) next.set("end_date", f.endDate);
          if (f.customer) next.set("customer", f.customer);
          if (f.ownership_type) next.set("ownership_type", f.ownership_type);
          if (f.status) next.set("status", f.status);
          pushParams(next);
          setIsFilterOpen(false);
        }}
      />
    </div>
  );
}
