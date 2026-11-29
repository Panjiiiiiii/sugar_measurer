import * as XLSX from "xlsx";

/** Row shape of /api/history/transaction data.history. */
export interface TimbanganHistoryItem {
  id: string;
  tanggal_transaksi: string;
  loading_in: string;
  loading_out: string;
  no_pol_truck: string;
  nama_driver: string;
  type_ownership: string | null;
  nama_petani: string;
  bruto: number;
  tara: number;
  netto: number;
  amount: number;
  payment_method: string;
  status: string;
  location?: string;
}

/** Filter query params the timbangan pages pass to /api/history/transaction. */
export const TIMBANGAN_FILTER_KEYS = ["start_date", "end_date", "ownership_type", "status", "customer"] as const;

export function timbanganFilterParams(searchParams: URLSearchParams) {
  const params: Record<string, string> = {};
  for (const key of TIMBANGAN_FILTER_KEYS) {
    const value = searchParams.get(key);
    if (value) params[key] = value;
  }
  return params;
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value || 0);
}

function formatKw(value: number) {
  return `${new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format((value || 0) / 100)} kw`;
}

function formatExportDateLabel(value: string) {
  if (!value) return "ALL";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", year: "numeric" }).format(parsed);
}

/** "(...)" part of the export file name, derived from the active filters. */
export function timbanganExportRangeLabel(searchParams: URLSearchParams) {
  const startDate = searchParams.get("start_date") || "";
  const endDate = searchParams.get("end_date") || "";
  if (startDate && endDate) {
    return startDate === endDate
      ? formatExportDateLabel(startDate)
      : `${formatExportDateLabel(startDate)} s.d ${formatExportDateLabel(endDate)}`;
  }
  const ownershipType = searchParams.get("ownership_type") || "";
  const status = searchParams.get("status") || "";
  const customer = searchParams.get("customer") || "";
  if (ownershipType || status || customer) return [ownershipType, status, customer].filter(Boolean).join(" - ");
  return "ALL";
}

/**
 * Writes the "Riwayat Timbangan" workbook. Shared by the branch weighing page
 * and the admin Data Transaksi page.
 * `scope` (e.g. a location name or "Semua Lokasi") adds a Lokasi column and
 * goes into the file name.
 */
export function exportTimbanganXlsx(
  items: TimbanganHistoryItem[],
  searchParams: URLSearchParams,
  options: { scope?: string } = {}
) {
  const rows = items.map((item) => ({
    Tanggal: item.tanggal_transaksi,
    ...(options.scope ? { Lokasi: item.location ?? "" } : {}),
    Masuk: item.loading_in,
    Keluar: item.loading_out,
    Nopol: item.no_pol_truck,
    Supir: item.nama_driver,
    Ownership: item.type_ownership ?? "",
    Customer: item.nama_petani,
    Bruto: formatKw(item.bruto),
    Tarre: formatKw(item.tara),
    Netto: formatKw(item.netto),
    Amount: formatCurrency(item.amount),
    Payment: item.payment_method,
    Status: item.status,
  }));

  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(workbook, worksheet, "Riwayat Timbangan");

  const scope = options.scope ? ` - ${options.scope}` : "";
  XLSX.writeFile(
    workbook,
    `MUSLA_TRANS_UTAMA - TIMBANGAN${scope} - (${timbanganExportRangeLabel(searchParams)}).xlsx`
  );
}
