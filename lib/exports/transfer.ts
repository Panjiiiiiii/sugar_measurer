import * as XLSX from "xlsx";

/** Row shape of /api/history/transfer data.transfer_history. */
export interface TransferHistoryItem {
  tanggal: string;
  waktu: string;
  bukti_tf: string | null;
  jumlah_nominal: number;
  location: string | null;
  transfer_status: "in" | "out";
  transaction_id: string | null;
}

export function normalizeTransferRange(value: string) {
  const normalized = value.toLowerCase();
  if (normalized === "all") return "all";
  if (["daily", "harian", "day"].includes(normalized)) return "daily";
  if (["weekly", "mingguan", "week"].includes(normalized)) return "weekly";
  if (["monthly", "bulanan", "month"].includes(normalized)) return "monthly";
  return "monthly";
}

/** "all" is sent as no range at all. */
export function transferRangeRequestValue(value: string) {
  if (!value || value === "all") return undefined;
  return value;
}

export function transferRangeLabel(range: string) {
  if (range === "daily") return "Hari ini";
  if (range === "weekly") return "Mingguan";
  if (range === "monthly") return "Bulanan";
  return "Semua";
}

/**
 * Writes the "Riwayat Transfer" workbook. Shared by the finance/manager
 * transfer view and the admin Data Transaksi page.
 */
export function exportTransferXlsx(
  items: TransferHistoryItem[],
  options: {
    /** Location name (or "Semua Lokasi") for the file name and the Lokasi fallback */
    scope: string;
    range: string;
    startDate?: string;
    endDate?: string;
  }
) {
  const rows = items.map((item) => ({
    Tanggal: item.tanggal,
    Waktu: item.waktu,
    "Jumlah Nominal": new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(Number(item.jumlah_nominal ?? 0)),
    Lokasi: item.location || options.scope,
    Status: item.transfer_status === "in" ? "Masuk" : "Keluar",
    "Transaction ID": item.transaction_id || "",
  }));

  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(workbook, worksheet, "Riwayat Transfer");

  const { startDate, endDate } = options;
  const rangeLabel =
    startDate && endDate
      ? startDate === endDate
        ? startDate
        : `${startDate} sd ${endDate}`
      : transferRangeLabel(options.range);

  XLSX.writeFile(
    workbook,
    `MUSLA_TRANS_UTAMA - TRANSFER - ${options.scope || "ALL"} - ${rangeLabel}.xlsx`
  );
}
