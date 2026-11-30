/**
 * Calibration page for the physical Epson LX (9-pin ESC/P) test.
 * Produces a raw ESC/P byte stream to send with `copy /b file.bin <port>`.
 * Pure ASCII, 10 cpi draft unless a sample line says otherwise.
 */
import { BOLD_LINE_PREFIXES, formatReceipt, toReceiptFormatData, type ReceiptData } from "@/lib/receipt";

const ESC = 0x1b;
const CR_LF = "\r\n";

type Part = string | number[];

function bytes(parts: Part[]): Buffer {
  return Buffer.concat(
    parts.map((p) => (typeof p === "string" ? Buffer.from(p, "latin1") : Buffer.from(p))),
  );
}

/** "         1         2 ..." tens markers and "1234567890..." units for `cols` columns. */
export function ruler(cols: number): [string, string] {
  let tens = "";
  let units = "";
  for (let c = 1; c <= cols; c++) {
    tens += c % 10 === 0 ? String((c / 10) % 10) : " ";
    units += String(c % 10);
  }
  return [tens, units];
}

/** Every printable ASCII character 0x20..0x7E. */
export const ALL_ASCII = Array.from({ length: 0x7f - 0x20 }, (_, i) => String.fromCharCode(0x20 + i)).join("");

export interface CalibrationOptions {
  /** Lines per form at 1/6 in spacing: 66 for 11 in, 33 for 5.5 in. */
  linesPerPage: number;
  sample: ReceiptData;
}

/**
 * Builds the calibration stream. Every page is filled to exactly
 * `linesPerPage` lines with numbered rows, so on paper the last numbered
 * row must sit just above the perforation and page 2 must start exactly at
 * the top of the next form.
 */
export function buildCalibration({ linesPerPage, sample }: CalibrationOptions): Buffer {
  const inches = linesPerPage / 6;
  const pageLengthCmd: Part =
    Number.isInteger(inches) ? [ESC, 0x43, 0x00, inches] : [ESC, 0x43, linesPerPage];

  const lines: Part[][] = [];
  const add = (...parts: Part[]) => lines.push(parts);

  const [t80, u80] = ruler(80);
  const [t96, u96] = ruler(96);

  add(`CALIBRATION sugar_measurer  ${linesPerPage} lines/form  10cpi DRAFT  1/6in`);
  add(t80);
  add(u80);
  add("+" + "-".repeat(78) + "+");
  add("|" + " PRINTABLE AREA BOX: all four edges and both corners must be visible".padEnd(78) + "|");
  add("|" + "         |         |         |         |         |         |         |       ".slice(0, 78) + "|");
  add("+" + "-".repeat(78) + "+");
  add([ESC, 0x4d], "12 CPI (96 col):", [ESC, 0x50]);
  add([ESC, 0x4d], t96, [ESC, 0x50]);
  add([ESC, 0x4d], u96, [ESC, 0x50]);
  add("ASCII 10cpi: " + ALL_ASCII.slice(0, 67));
  add("             " + ALL_ASCII.slice(67) + "   (next line: same at 12cpi)");
  add([ESC, 0x4d], ALL_ASCII, [ESC, 0x50]);
  add("NORMAL      : NETTO 101.10 kw  Rp. 12.637.500  0123456789");
  add([ESC, 0x45], "BOLD ESC E  : NETTO 101.10 kw  Rp. 12.637.500  0123456789", [ESC, 0x46]);
  add([ESC, 0x47], "DOUBLE ESC G: NETTO 101.10 kw  Rp. 12.637.500  0123456789", [ESC, 0x48]);
  add([ESC, 0x45, ESC, 0x47], "BOLD+DOUBLE : NETTO 101.10 kw  Rp. 12.637.500  0123456789", [ESC, 0x48, ESC, 0x46]);
  add([ESC, 0x78, 0x01], "NLQ ESC x 1 : NETTO 101.10 kw  Rp. 12.637.500  0123456789", [ESC, 0x78, 0x00]);

  const receipt = formatReceipt(toReceiptFormatData(sample)).split("\n");
  const fitsOnPage1 = lines.length + 1 + receipt.length + 1 <= linesPerPage;
  // Same styling as lib/dotMatrixPrinter.ts: double-strike, NETTO/NILAI bold.
  const receiptBlock: Part[][] = [
    ["SAMPLE RECEIPT (production formatReceipt, double-strike, bold NETTO/NILAI):"],
    ...receipt.map((l): Part[] => {
      const bold = BOLD_LINE_PREFIXES.some((p) => l.startsWith(p));
      return bold
        ? [[ESC, 0x47, ESC, 0x45], l, [ESC, 0x46, ESC, 0x48]]
        : [[ESC, 0x47], l, [ESC, 0x48]];
    }),
  ];
  if (fitsOnPage1) lines.push(...receiptBlock);

  // Fill the rest of the form with numbered rows; the last one names itself.
  while (lines.length < linesPerPage - 1) {
    const n = lines.length + 1;
    add(`L${String(n).padStart(2, "0")}`);
  }
  add(`L${String(linesPerPage).padStart(2, "0")} LAST LINE OF FORM 1 - must be just above the perforation`);

  const page2: Part[][] = [
    ["L01 PAGE 2 FIRST LINE - must be at the same top-of-form position as page 1"],
  ];
  if (!fitsOnPage1) page2.push(...receiptBlock);

  const body: Part[] = [];
  lines.forEach((parts, idx) => {
    body.push(...parts);
    // No line feed after the last line of a form: the FF does the advance,
    // otherwise the LF would already move to the next form.
    if (idx < lines.length - 1) body.push(CR_LF);
  });

  const body2: Part[] = [];
  page2.forEach((parts, idx) => {
    body2.push(...parts);
    if (idx < page2.length - 1) body2.push(CR_LF);
  });

  return bytes([
    [ESC, 0x40], // initialize
    pageLengthCmd, // page length = one form
    [ESC, 0x4f], // no skip-over-perforation (we fill the form ourselves)
    [ESC, 0x78, 0x00], // draft
    [ESC, 0x50], // 10 cpi
    [ESC, 0x32], // 1/6 in line spacing
    [ESC, 0x74, 0x01], // PC437 table (only ASCII is sent anyway)
    ...body,
    "\r",
    [0x0c],
    ...body2,
    "\r",
    [0x0c],
  ]);
}
