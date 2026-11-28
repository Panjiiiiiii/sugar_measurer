"use client";

import React, { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CaretDown, Export, Eye } from "@phosphor-icons/react";
import axios from "@/lib/axios";
import { Badge, Button, Card, Pagination, Select, StatCard } from "@/components/ui";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { DateFilterModal } from "@/components/dashboard/DateFilterModal";
import { BuktiTransaksiModal } from "@/components/dashboard/BuktiTransaksiModal";
import { BuktiTransferReceiptModal } from "@/components/dashboard/BuktiTransferReceiptModal";
import { LocationSelect } from "@/components/admin/TransaksiTabs";
import type { LocationOption } from "@/components/admin/types";
import {
  exportTransferXlsx,
  normalizeTransferRange,
  transferRangeLabel,
  transferRangeRequestValue,
  type TransferHistoryItem,
} from "@/lib/exports/transfer";

interface ApiPaginationMeta {
  number_page: number;
  total_page: number;
  total_data: number;
}

interface TransferHistoryResponse {
  statusCode: number;
  data: {
    transaction_in: number;
    transaction_out: number;
    count_out_transaction: number;
    account_balance: number;
    transfer_history: TransferHistoryItem[];
    page: ApiPaginationMeta;
  };
}

type TransactionDetail = React.ComponentProps<typeof BuktiTransaksiModal>["data"];

const PAGE_SIZE = 10;

function formatRupiah(value: number) {
  return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value || 0);
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("id-ID").format(value || 0);
}

function formatDisplayDate(value: string) {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "long", year: "numeric" }).format(date);
}

/**
 * Read-only transfer history across locations, with the same filters, KPI
 * cards and export as the finance transfer view (app/[role]/transaksi/[location]).
 * Real data from /api/history/transfer. No top up / edit.
 */
export function AdminTransferTab({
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
  const currentRange = normalizeTransferRange(searchParams.get("range") || "monthly");
  const currentStatus = searchParams.get("status") || "";
  const currentStartDate = searchParams.get("start_date") || "";
  const currentEndDate = searchParams.get("end_date") || "";

  const locationName = locations.find((l) => l.id === locationId)?.name ?? "";
  const isAll = !locationId;

  const [isLoading, setIsLoading] = useState(true);
  const [rows, setRows] = useState<TransferHistoryItem[]>([]);
  const [pagination, setPagination] = useState<ApiPaginationMeta>({ number_page: 1, total_page: 1, total_data: 0 });
  const [summary, setSummary] = useState({ transactionIn: 0, transactionOut: 0, countOutTransaction: 0, accountBalance: 0 });
  const [isDateModalOpen, setIsDateModalOpen] = useState(false);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isDetailLoading, setIsDetailLoading] = useState(false);
  const [selectedDetail, setSelectedDetail] = useState<TransactionDetail>(null);
  const [receiptImage, setReceiptImage] = useState<string | null>(null);

  const requestParams = (page: number, limit: number) => ({
    page,
    limit,
    ...(locationId ? { location_id: locationId } : {}),
    range: transferRangeRequestValue(currentRange),
    status: currentStatus || undefined,
    start_date: currentStartDate || undefined,
    end_date: currentEndDate || undefined,
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setIsLoading(true);
      try {
        const response = await axios.get<TransferHistoryResponse>("/api/history/transfer", {
          params: requestParams(currentPage, PAGE_SIZE),
        });
        if (cancelled) return;
        const payload = response.data?.data;
        const history = payload?.transfer_history ?? [];
        setRows(history);
        setSummary({
          transactionIn: Number(payload?.transaction_in ?? 0),
          transactionOut: Number(payload?.transaction_out ?? 0),
          countOutTransaction: Number(payload?.count_out_transaction ?? 0),
          accountBalance: Number(payload?.account_balance ?? 0),
        });
        setPagination(payload?.page ?? { number_page: currentPage, total_page: 1, total_data: history.length });
      } catch (error) {
        if (cancelled) return;
        console.error("Error fetching transfer history:", error);
        setRows([]);
        setSummary({ transactionIn: 0, transactionOut: 0, countOutTransaction: 0, accountBalance: 0 });
        setPagination({ number_page: currentPage, total_page: 1, total_data: 0 });
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // requestParams is derived from these values
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage, currentRange, currentStatus, currentStartDate, currentEndDate, locationId]);

  const pushWith = (mutate: (p: URLSearchParams) => void) => {
    const next = new URLSearchParams(searchParams.toString());
    mutate(next);
    router.push(`${pathname}?${next.toString()}`);
  };

  const setParam = (key: string, value: string) =>
    pushWith((p) => {
      if (value) p.set(key, value);
      else p.delete(key);
      p.set("page", "1");
    });

  const handleExport = async () => {
    try {
      const response = await axios.get<TransferHistoryResponse>("/api/history/transfer", {
        params: requestParams(1, pagination.total_data || 1000),
      });
      exportTransferXlsx(response.data?.data?.transfer_history ?? [], {
        scope: locationName || "Semua Lokasi",
        range: currentRange,
        startDate: currentStartDate,
        endDate: currentEndDate,
      });
    } catch (error) {
      console.error("Error exporting transfer data:", error);
    }
  };

  const handleViewOutgoingDetail = async (transactionId: string | null) => {
    if (!transactionId) return;
    try {
      setIsDetailLoading(true);
      const response = await axios.get<{ data: TransactionDetail }>(`/api/history/transaction/${transactionId}`);
      setSelectedDetail(response.data?.data ?? null);
    } catch (error) {
      console.error("Error fetching transaction detail:", error);
      setSelectedDetail(null);
    } finally {
      setIsDetailModalOpen(true);
      setIsDetailLoading(false);
    }
  };

  const rangeLabel = transferRangeLabel(currentRange);
  const colCount = isAll ? 6 : 5;

  return (
    <div className="flex flex-col w-full max-w-full pb-10">
      <div className="flex flex-col gap-4 mb-8">
        <PageHeader
          title={locationName ? `Riwayat Transfer ${locationName}` : "Riwayat Transfer"}
          extraActions={
            <>
              <LocationSelect value={locationId} locations={locations} onChange={onLocationChange} />
              <div className="w-32">
                <Select
                  value={currentRange}
                  onChange={(e) => setParam("range", e.target.value)}
                  options={[
                    { value: "all", label: "Semua" },
                    { value: "monthly", label: "Bulanan" },
                    { value: "daily", label: "Hari ini" },
                  ]}
                />
              </div>
            </>
          }
        />
        {tabBar}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        <StatCard title="Uang Masuk" value={formatRupiah(summary.transactionIn)} label={rangeLabel} />
        <StatCard title="Uang Keluar" value={formatRupiah(summary.transactionOut)} label={rangeLabel} />
        <StatCard
          title={isAll ? "Sisa Uang (semua lokasi)" : "Sisa Uang"}
          value={formatRupiah(summary.accountBalance)}
          label={rangeLabel}
        />
        <StatCard title="Total Transaksi Keluar" value={formatNumber(summary.countOutTransaction)} label={rangeLabel} />
      </div>

      <Card
        title="Data Riwayat Transfer"
        noPadding
        headerAction={
          <div className="flex items-center gap-3">
            <Button
              variant="white"
              className="px-6 py-2 text-xs font-bold h-10 border-gray-100 min-w-30"
              icon={<Export size={18} weight="bold" />}
              onClick={handleExport}
            >
              Export
            </Button>
            <Button
              variant="white"
              className="px-6 py-2 text-xs font-bold h-10 border-gray-100 min-w-30"
              onClick={() => setIsDateModalOpen(true)}
              icon={<CaretDown size={14} weight="bold" />}
              iconPosition="right"
            >
              Tanggal
            </Button>
            <Select
              value={currentStatus}
              onChange={(e) => setParam("status", e.target.value)}
              options={[
                { value: "", label: "Semua" },
                { value: "in", label: "Masuk" },
                { value: "out", label: "Keluar" },
              ]}
              className="min-w-30"
            />
          </div>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-gray-50 text-[11px] font-semibold text-gray-400 uppercase tracking-wider">
                <th className="px-8 py-5">tanggal</th>
                <th className="px-4 py-5">Waktu</th>
                {isAll && <th className="px-4 py-5">Lokasi</th>}
                <th className="px-4 py-5">Jumlah Nominal</th>
                <th className="px-4 py-5">Status</th>
                <th className="px-8 py-5 text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {isLoading ? (
                Array(5).fill(0).map((_, index) => (
                  <tr key={index} className="animate-pulse">
                    <td colSpan={colCount} className="px-8 py-5">
                      <div className="h-4 bg-gray-100 rounded-lg w-full" />
                    </td>
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={colCount} className="px-8 py-10 text-center text-gray-400 text-sm">
                    Tidak ada transaksi
                  </td>
                </tr>
              ) : (
                rows.map((row, index) => {
                  const key = row.transaction_id || `${row.tanggal}-${row.waktu}-${index}`;
                  const isOut = row.transfer_status === "out";
                  return (
                    <tr key={key} className="group hover:bg-gray-50/50 transition-colors">
                      <td className="px-8 py-4 text-xs font-medium text-gray-600">{formatDisplayDate(row.tanggal)}</td>
                      <td className="px-4 py-4 text-xs font-medium text-gray-600">{row.waktu}</td>
                      {isAll && <td className="px-4 py-4 text-xs font-medium text-gray-600">{row.location ?? "-"}</td>}
                      <td className="px-4 py-4 text-xs font-medium text-gray-600">{formatRupiah(Number(row.jumlah_nominal ?? 0))}</td>
                      <td className="px-4 py-4">
                        <Badge variant={isOut ? "danger" : "success"} className="rounded-lg px-3 py-1 text-[10px] font-bold">
                          {isOut ? "Keluar" : "Masuk"}
                        </Badge>
                      </td>
                      <td className="px-8 py-4 text-center">
                        {/* View only: transaction detail (out) or transfer receipt (in) */}
                        {(isOut ? row.transaction_id : row.bukti_tf) ? (
                          <button
                            onClick={() =>
                              isOut ? void handleViewOutgoingDetail(row.transaction_id) : setReceiptImage(row.bukti_tf)
                            }
                            disabled={isOut && isDetailLoading}
                            title={isOut ? "Lihat detail transaksi" : "Lihat bukti transfer"}
                            className="p-2.5 text-gray-400 hover:text-gray-900 border border-gray-100 rounded-xl hover:bg-white transition-all inline-flex items-center justify-center shadow-sm cursor-pointer disabled:opacity-50"
                          >
                            <Eye size={18} weight="bold" />
                          </button>
                        ) : (
                          <span className="text-xs text-gray-300">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {!isLoading && rows.length > 0 && (
          <Pagination
            currentPage={pagination.number_page}
            totalPages={pagination.total_page}
            onPageChange={(page) => {
              if (page < 1 || page > pagination.total_page) return;
              pushWith((p) => p.set("page", String(page)));
            }}
            totalData={pagination.total_data}
            showingData={rows.length}
          />
        )}
      </Card>

      <DateFilterModal
        isOpen={isDateModalOpen}
        onClose={() => setIsDateModalOpen(false)}
        onApply={(dates: { start: string; end: string }) =>
          pushWith((p) => {
            if (dates.start) p.set("start_date", dates.start);
            else p.delete("start_date");
            if (dates.end) p.set("end_date", dates.end);
            else p.delete("end_date");
            p.set("page", "1");
          })
        }
        initialDates={{ start: currentStartDate, end: currentEndDate }}
      />

      <BuktiTransaksiModal
        isOpen={isDetailModalOpen}
        onClose={() => setIsDetailModalOpen(false)}
        isLoading={isDetailLoading}
        data={selectedDetail}
      />

      {/* The modal resolves Supabase URLs and legacy file names itself */}
      <BuktiTransferReceiptModal
        isOpen={receiptImage !== null}
        onClose={() => setReceiptImage(null)}
        imageSrc={receiptImage}
      />
    </div>
  );
}
