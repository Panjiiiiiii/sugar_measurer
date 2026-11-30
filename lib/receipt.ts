export const RECEIPT_WIDTH = 40;
export const PAPER_WIDTH_MM = 241;
export const SIGNATURE_BLANK_LINES = 5;

/**
 * Continuous-form length (the distance between perforations) in inches.
 * 11 = 9.5 x 11 in form (66 lines), 5.5 = 9.5 x 5.5 in form (33 lines).
 * The printer is told this length at the start of every job, so the form
 * feed after a receipt lands exactly on the top of the next form.
 * The server can override it with PRINT_FORM_LENGTH_IN (see dotMatrixPrinter).
 */
export const FORM_LENGTH_IN = 11;
export const SUPPORTED_FORM_LENGTHS_IN = [11, 5.5] as const;
/** Default ESC/P line spacing after ESC @ is 1/6 in. */
export const LINES_PER_INCH = 6;
/** Kept for existing imports; derived from FORM_LENGTH_IN (11 in = 279.4 mm). */
export const PAPER_HEIGHT_MM = FORM_LENGTH_IN * 25.4;

export function linesPerForm(formLengthIn: number = FORM_LENGTH_IN): number {
  return Math.round(formLengthIn * LINES_PER_INCH);
}

/** True for a form length the printer can be told exactly (whole lines, 1-22 in). */
export function isValidFormLength(formLengthIn: number): boolean {
  return (
    Number.isFinite(formLengthIn) &&
    formLengthIn >= 1 &&
    formLengthIn <= 22 &&
    Math.abs(formLengthIn * LINES_PER_INCH - Math.round(formLengthIn * LINES_PER_INCH)) < 1e-9
  );
}

/** Lines printed in bold (in addition to double-strike) by the ESC/P builder. */
export const BOLD_LINE_PREFIXES = ["NETTO", "NILAI"] as const;

/** Marker appended to a value that had to be shortened to fit the receipt. */
export const TRUNCATION_MARKER = "~";
/** Marker after a weight that came from the scale fallback (scale offline). */
export const FALLBACK_MARKER = "*";
export const FALLBACK_FOOTNOTE = "* Berat default: timbangan offline";

export interface ReceiptFormatData {
  customer: string;
  noUrut: string;
  material: string;
  kode: string;
  noRec: string;
  noPol: string;
  tglMasuk: string;
  jamMasuk: string;
  tglKeluar: string;
  jamKeluar: string;
  /** Display strings in id-ID format, without unit. */
  bruto: string;
  tara: string;
  netto: string;
  harga: string;
  rafaksi: string;
  nilai: string;
  operator: string;
  brutoFallback: boolean;
  taraFallback: boolean;
}

export interface ReceiptData {
  customer: string;
  nopol: string;
  /** Entry time "HH:MM" or "HH:MM:SS". */
  masuk: string;
  /** Exit time "HH:MM" or "HH:MM:SS"; empty when the truck has not left. */
  keluar: string;
  /** Weights in kg as typed/returned (JS number format, "." decimal). */
  bruto: string;
  tara: string;
  /** Netto in kuintal (kg / 100), as the timbangan pages compute it. */
  netto: string;
  /** Exact netto in kg; used instead of `netto` * 100 when given. */
  nettoKg?: string;
  /** Price per kg, id-ID formatted (e.g. "1.250"). */
  hargaPerKw: string;
  /** Total, id-ID currency (e.g. "Rp 12.637.500"). */
  total: string;
  operator: string;
  noUrut?: string;
  kode?: string;
  noRec?: string;
  rafaksi?: string;
  /** Transaction dates: "DD-MM-YYYY", "YYYY-MM-DD" or an ISO timestamp. Default: today (WIB). */
  tglMasuk?: string;
  tglKeluar?: string;
  material?: string;
  /** True when that weight came from the scale fallback (lib/scale.ts). */
  brutoFallback?: boolean;
  taraFallback?: boolean;
}

const SEPARATOR = "-".repeat(RECEIPT_WIDTH);

// ── Text helpers ─────────────────────────────────────────────────────────────

function center(text: string, width = RECEIPT_WIDTH): string {
  const trimmed = text.length > width ? text.slice(0, width - 1) + TRUNCATION_MARKER : text;
  const padding = Math.max(0, width - trimmed.length);
  const left = Math.floor(padding / 2);
  return " ".repeat(left) + trimmed + " ".repeat(padding - left);
}

function leftRight(left: string, right: string, width = RECEIPT_WIDTH): string {
  const rightPart = right.slice(0, width);
  return left.padEnd(width - rightPart.length) + rightPart;
}

/** Cuts `text` to `max` characters, ending with the truncation marker when cut. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max - 1)) + TRUNCATION_MARKER;
}

/**
 * Word-wraps `text` into at most `maxLines` lines: the first line holds
 * `firstWidth` characters, the others `nextWidth`. Words longer than a line
 * are split. Text that still does not fit ends with the truncation marker.
 */
export function wrapText(text: string, firstWidth: number, nextWidth: number, maxLines: number): string[] {
  const widthAt = (index: number) => (index === 0 ? firstWidth : nextWidth);
  const queue = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";

  while (queue.length > 0) {
    const word = queue.shift()!;
    const width = widthAt(lines.length);
    if (!current) {
      if (word.length <= width) {
        current = word;
      } else {
        // A word longer than a whole line is split across lines.
        lines.push(word.slice(0, width));
        queue.unshift(word.slice(width));
      }
    } else if (current.length + 1 + word.length <= width) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = "";
      queue.unshift(word);
    }
  }
  if (current) lines.push(current);
  if (lines.length <= maxLines) return lines;

  // More text than lines: keep maxLines and mark the last one as shortened.
  const kept = lines.slice(0, maxLines);
  const last = maxLines - 1;
  const width = widthAt(last);
  kept[last] =
    kept[last].length + 1 <= width
      ? kept[last] + TRUNCATION_MARKER
      : kept[last].slice(0, width - 1) + TRUNCATION_MARKER;
  return kept;
}

// ── Number and date formatting ───────────────────────────────────────────────

const ID_NUMBER = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const ID_INTEGER = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

/** Parses a weight as typed in a number input or returned by the API ("15230", "123456.78"). */
function parseWeight(value: string | undefined): number {
  const n = Number.parseFloat(String(value ?? "").trim());
  return Number.isFinite(n) ? n : 0;
}

/** Parses an id-ID money string ("Rp 12.637.500", "1.250", "1.234,5"). */
export function parseIdMoney(value: string | undefined): number {
  const cleaned = String(value ?? "")
    .replace(/Rp\.?/gi, "")
    .replace(/[\s ]/g, "")
    .replace(/\./g, "")
    .replace(",", ".");
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

/** id-ID number: "." thousands, "," decimals, up to 2 decimals ("123.456,78"). */
export function formatIdNumber(n: number): string {
  return ID_NUMBER.format(n).replace(/ /g, " ");
}

/** Whole Rupiah, id-ID thousands ("12.637.500"). */
export function formatIdMoney(n: number): string {
  return ID_INTEGER.format(Math.round(n)).replace(/ /g, " ");
}

/** "DD-MM-YYYY" in WIB (Asia/Jakarta), independent of the machine's time zone. */
export function formatDateWib(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("day")}-${get("month")}-${get("year")}`;
}

/** Normalizes a transaction date to "DD-MM-YYYY"; empty/invalid falls back to today (WIB). */
function normalizeDate(value: string | undefined): string {
  const v = String(value ?? "").trim();
  if (/^\d{2}-\d{2}-\d{4}$/.test(v)) return v;
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (ymd) return `${ymd[3]}-${ymd[2]}-${ymd[1]}`;
  if (v) {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) return formatDateWib(d);
  }
  return formatDateWib(new Date());
}

function normalizeTime(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "00:00";
  return trimmed.slice(0, 5);
}

// ── Template ─────────────────────────────────────────────────────────────────

export function toReceiptFormatData(data: ReceiptData): ReceiptFormatData {
  const s = (v: string | undefined) => sanitizeForPrinter(String(v ?? "")).trim();
  const bruto = parseWeight(data.bruto);
  const tara = parseWeight(data.tara);
  const nettoKg = data.nettoKg !== undefined && data.nettoKg !== ""
    ? parseWeight(data.nettoKg)
    : Math.round(parseWeight(data.netto) * 100 * 100) / 100;

  return {
    customer: (s(data.customer) || "-").toUpperCase(),
    noUrut: s(data.noUrut) || "-",
    material: (s(data.material) || "TEBU").toUpperCase(),
    kode: s(data.kode) || "-",
    noRec: s(data.noRec) || "-",
    noPol: (s(data.nopol) || "-").toUpperCase(),
    tglMasuk: normalizeDate(data.tglMasuk),
    jamMasuk: normalizeTime(data.masuk || "00:00"),
    tglKeluar: data.keluar ? normalizeDate(data.tglKeluar) : "-",
    jamKeluar: data.keluar ? normalizeTime(data.keluar) : "-",
    bruto: formatIdNumber(bruto),
    tara: formatIdNumber(tara),
    netto: formatIdNumber(nettoKg),
    harga: formatIdMoney(parseIdMoney(data.hargaPerKw)),
    rafaksi: s(data.rafaksi) || "0",
    nilai: formatIdMoney(parseIdMoney(data.total)),
    operator: s(data.operator) || "-",
    brutoFallback: data.brutoFallback === true,
    taraFallback: data.taraFallback === true,
  };
}

/** Column (1-based) where every number ends, so the units digits line up. */
const NUMBER_END_COL = 26;

/** "LABEL  :" + [prefix] + number right-aligned to NUMBER_END_COL + suffix. */
function amountLine(label: string, prefix: string, value: string, suffix: string): string {
  const head = `${label}: ${prefix}`;
  const numberWidth = Math.max(value.length, NUMBER_END_COL - head.length);
  const line = head + value.padStart(numberWidth) + suffix;
  // Never cut a number silently: shorten and mark if it ever overflows.
  return clip(line, RECEIPT_WIDTH);
}

export function formatReceipt(data: ReceiptFormatData): string {
  const fieldIndent = "CUSTOMER : ".length;
  const customerLines = wrapText(
    data.customer,
    RECEIPT_WIDTH - fieldIndent - data.noUrut.length - 1,
    RECEIPT_WIDTH - fieldIndent,
    2,
  );
  const plateLines = wrapText(data.noPol, RECEIPT_WIDTH - fieldIndent, RECEIPT_WIDTH - fieldIndent, 2);
  const cont = (line: string) => " ".repeat(fieldIndent) + line;
  const usedFallback = data.brutoFallback || data.taraFallback;

  const lines = [
    SEPARATOR,
    center("UD. FADJAR"),
    "Dsn. Bandarangin, Kec. Pagak",
    "Kab. Malang",
    "BUKTI PENIMBANGAN/NOTA PEMBAYARAN",
    SEPARATOR,
    leftRight(`CUSTOMER : ${customerLines[0] ?? "-"}`, data.noUrut),
    ...customerLines.slice(1).map(cont),
    leftRight(`MATERIAL : ${clip(data.material, RECEIPT_WIDTH - fieldIndent - data.kode.length - 1)}`, data.kode),
    `NO POL   : ${plateLines[0] ?? "-"}`,
    ...plateLines.slice(1).map(cont),
    "",
    `Masuk  : ${data.tglMasuk} ${data.jamMasuk}`,
    `Keluar : ${data.tglKeluar} ${data.jamKeluar}`,
    SEPARATOR,
    amountLine("BRUTO  ", "", data.bruto, ` kg${data.brutoFallback ? FALLBACK_MARKER : ""}`),
    amountLine("TARA   ", "", data.tara, ` kg${data.taraFallback ? FALLBACK_MARKER : ""}`),
    SEPARATOR,
    amountLine("NETTO  ", "", data.netto, " kg"),
    amountLine("HARGA  ", "Rp ", data.harga, " /kg"),
    amountLine("NILAI  ", "Rp ", data.nilai, ""),
    SEPARATOR,
    ...(usedFallback ? [FALLBACK_FOOTNOTE] : []),
    ...Array.from({ length: SIGNATURE_BLANK_LINES }, () => ""),
    center("Operator"),
    center(`(${clip(data.operator, RECEIPT_WIDTH - 2)})`),
    SEPARATOR,
  ];

  return lines
    .map((line) => {
      if (!line) return "";
      return clip(line, RECEIPT_WIDTH).padEnd(RECEIPT_WIDTH, " ");
    })
    .join("\n");
}

/** Typographic characters an impact printer cannot print, mapped to ASCII. */
const ASCII_REPLACEMENTS: [RegExp, string][] = [
  [/[‘’‚‛′ʼ]/g, "'"],
  [/[“”„‟″]/g, '"'],
  [/[‐‑‒–—―−]/g, "-"],
  [/…/g, "..."],
  [/[   ]/g, " "],
];

export function sanitizeForPrinter(text: string): string {
  let out = text;
  for (const [pattern, replacement] of ASCII_REPLACEMENTS) out = out.replace(pattern, replacement);
  return out
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, "");
}
