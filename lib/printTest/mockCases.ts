/**
 * Deterministic mock receipts for the dot-matrix print test page, the
 * automated tests and the preview renderer. Mock data only.
 *
 * `fromTimbanganForm` replicates exactly how app/[role]/timbangan/add and
 * antrian/[id] build `receiptData` from form state (that logic is inline in
 * those pages and not exported), so the cases exercise the same formatting
 * the operator's browser produces.
 */
import type { ReceiptData } from "@/lib/receipt";
import { SCALE_FALLBACK_WEIGHT } from "@/lib/scale";

export interface TimbanganFormInput {
  customer: string;
  nopol: string;
  masuk: string;
  keluar: string;
  bruto: string;
  tara: string;
  harga: string;
  operator: string;
  /** The last scale read for that field returned the fallback (scale offline). */
  brutoScaleFallback?: boolean;
  taraScaleFallback?: boolean;
  tglMasuk?: string;
  tglKeluar?: string;
}

/** Copy of the receiptData computation in app/[role]/timbangan/add/page.tsx. */
export function fromTimbanganForm(form: TimbanganFormInput): ReceiptData {
  const brutoVal = parseFloat(form.bruto) || 0;
  const taraVal = parseFloat(form.tara) || 0;
  const nettoKw = Math.max(0, brutoVal - taraVal) / 100;
  const hargaVal = parseFloat(form.harga.replace(/[^0-9]/g, "")) || 0;
  const totalHarga = nettoKw * 100 * hargaVal;
  const totalHargaDisplay = new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: 0,
  }).format(totalHarga);

  return {
    customer: form.customer,
    nopol: form.nopol,
    masuk: form.masuk,
    keluar: form.keluar,
    bruto: form.bruto,
    tara: form.tara,
    netto: nettoKw.toFixed(2),
    hargaPerKw: hargaVal.toLocaleString("id-ID"),
    total: totalHargaDisplay,
    operator: form.operator || "-",
    tglMasuk: form.tglMasuk,
    tglKeluar: form.tglKeluar,
    nettoKg: String(Math.max(0, brutoVal - taraVal)),
    brutoFallback: (form.brutoScaleFallback ?? false) && brutoVal === SCALE_FALLBACK_WEIGHT,
    taraFallback: (form.taraScaleFallback ?? false) && taraVal === SCALE_FALLBACK_WEIGHT,
  };
}

export interface MockCase {
  id: string;
  title: string;
  note: string;
  data: ReceiptData;
}

export const MOCK_CASES: MockCase[] = [
  {
    id: "normal",
    title: "Normal",
    note: "Typical truck: 15.230 kg bruto, 5.120 kg tara, Rp 1.250/kg.",
    data: fromTimbanganForm({
      customer: "Budi Santoso",
      nopol: "n 1234 ab",
      masuk: "08:15",
      keluar: "09:02",
      bruto: "15230",
      tara: "5120",
      harga: "1250",
      operator: "Siti Aminah",
    }),
  },
  {
    id: "long-text",
    title: "Very long customer / plate / operator",
    note: "Text longer than the 40-column receipt width.",
    data: fromTimbanganForm({
      customer: "PT. Koperasi Petani Tebu Rakyat Sumber Makmur Sejahtera Abadi",
      nopol: "N 1234 ABCDEFGHIJ (TRUK GANDENG 2) XYZ-LONG",
      masuk: "23:59:59",
      keluar: "00:00:01",
      bruto: "15230",
      tara: "5120",
      harga: "1250",
      operator: "Muhammad Abdurrahman Wahid Kusumanegara Putra",
    }),
  },
  {
    id: "large-numbers",
    title: "Large numbers and decimals",
    note: "Bruto 123,456.78 kg; price Rp 125.000/kg.",
    data: fromTimbanganForm({
      customer: "CV Maju Jaya",
      nopol: "L 9999 ZZ",
      masuk: "07:00",
      keluar: "07:45",
      bruto: "123456.78",
      tara: "0.5",
      harga: "125000",
      operator: "Andi",
    }),
  },
  {
    id: "zero",
    title: "Zero weights",
    note: "Scale returned 0 for both weighings.",
    data: fromTimbanganForm({
      customer: "Test Nol",
      nopol: "AG 1 A",
      masuk: "10:00",
      keluar: "10:05",
      bruto: "0",
      tara: "0",
      harga: "1250",
      operator: "Andi",
    }),
  },
  {
    id: "negative",
    title: "Negative-looking values",
    note: "Tara heavier than bruto, and a typed negative bruto.",
    data: fromTimbanganForm({
      customer: "Salah Input",
      nopol: "N 5 X",
      masuk: "11:00",
      keluar: "11:10",
      bruto: "-100",
      tara: "7000",
      harga: "1250",
      operator: "Andi",
    }),
  },
  {
    id: "fallback-5",
    title: "Scale fallback value 5",
    note: "lib/scale.ts returns 5 kg when the scale is unreachable.",
    data: fromTimbanganForm({
      customer: "Timbangan Offline",
      nopol: "N 7 Y",
      masuk: "12:00",
      keluar: "12:01",
      bruto: "5",
      tara: "5",
      harga: "1250",
      operator: "Andi",
      brutoScaleFallback: true,
      taraScaleFallback: true,
    }),
  },
  {
    id: "missing-fields",
    title: "Missing / empty optional fields",
    note: "No customer, plate, exit time or operator.",
    data: fromTimbanganForm({
      customer: "",
      nopol: "",
      masuk: "",
      keluar: "",
      bruto: "8000",
      tara: "",
      harga: "",
      operator: "",
    }),
  },
  {
    id: "non-ascii",
    title: "Non-ASCII input",
    note: "Accents, curly quotes, em dash, emoji, NBSP from Intl currency.",
    data: fromTimbanganForm({
      customer: "Bapak Jöko “Tebu” — CV Maju \u{1F69A}",
      nopol: "N 1234 AB",
      masuk: "08:00",
      keluar: "08:30",
      bruto: "15230",
      tara: "5120",
      harga: "1250",
      operator: "Siti ’Aisyah",
    }),
  },
];

/** Plain text longer than one 11-inch form, sent through the API's `text` field. */
export function multiPageText(lines = 80): string {
  return Array.from({ length: lines }, (_, i) => `BARIS ${String(i + 1).padStart(3, "0")}`).join("\n");
}
