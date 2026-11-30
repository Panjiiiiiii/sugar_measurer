/**
 * Text-layout tests for lib/receipt.ts (the 40-column receipt template the
 * dot-matrix printer receives). `it.fails` marks a KNOWN DEFECT documented in
 * PRINT_TEST_REPORT.md: the assertion states the desired behaviour and is
 * expected to fail until the defect is fixed.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatReceipt,
  RECEIPT_WIDTH,
  sanitizeForPrinter,
  toReceiptFormatData,
} from "@/lib/receipt";
import { MOCK_CASES, fromTimbanganForm } from "@/lib/printTest/mockCases";

const PRINTER_COLUMNS_10CPI = 80;
const render = (id: string) => {
  const c = MOCK_CASES.find((m) => m.id === id);
  if (!c) throw new Error(`no mock case ${id}`);
  return formatReceipt(toReceiptFormatData(c.data));
};
const lineStarting = (text: string, prefix: string) =>
  text.split("\n").find((l) => l.startsWith(prefix)) ?? "";

afterEach(() => {
  vi.useRealTimers();
});

describe("line width", () => {
  it.each(MOCK_CASES.map((c) => [c.id]))("%s: no line exceeds RECEIPT_WIDTH (40)", (id) => {
    for (const line of render(id).split("\n")) {
      expect(line.length).toBeLessThanOrEqual(RECEIPT_WIDTH);
    }
  });

  it("RECEIPT_WIDTH fits the 80-column carriage at 10 cpi", () => {
    expect(RECEIPT_WIDTH).toBeLessThanOrEqual(PRINTER_COLUMNS_10CPI);
  });

  it("every non-empty line is padded to exactly RECEIPT_WIDTH (stable right edge)", () => {
    for (const line of render("normal").split("\n")) {
      if (line) expect(line.length).toBe(RECEIPT_WIDTH);
    }
  });
});

describe("column alignment (fixed-width font)", () => {
  it("label colons line up inside each block", () => {
    const text = render("normal");
    const col = (prefix: string) => lineStarting(text, prefix).indexOf(":");
    expect(new Set([col("CUSTOMER"), col("MATERIAL"), col("NO POL")]).size).toBe(1);
    expect(new Set([col("Masuk"), col("Keluar"), col("BRUTO"), col("TARA"), col("NETTO"), col("HARGA"), col("NILAI")]).size).toBe(1);
  });

  it.fails("KNOWN DEFECT: weight values are right-aligned so the units digits line up", () => {
    const text = render("normal"); // bruto 15230, tara 5120
    const unitsCol = (prefix: string) => lineStarting(text, prefix).indexOf(" kg") - 1;
    expect(unitsCol("BRUTO")).toBe(unitsCol("TARA"));
  });
});

describe("long text", () => {
  it("long customer, plate and operator never push a line past the width", () => {
    for (const line of render("long-text").split("\n")) {
      expect(line.length).toBeLessThanOrEqual(RECEIPT_WIDTH);
    }
  });

  it.fails("KNOWN DEFECT: a truncated value is marked (e.g. trailing '~') instead of clipped silently", () => {
    const customerLine = lineStarting(render("long-text"), "CUSTOMER");
    expect(customerLine.trimEnd()).toMatch(/~$/);
  });

  it.fails("KNOWN DEFECT: the full plate number is printed (wrapped, not cut)", () => {
    const text = render("long-text");
    expect(text.replace(/\s+/g, " ")).toContain("N 1234 ABCDEFGHIJ (TRUK GANDENG 2) XYZ-LONG");
  });
});

describe("printer character set", () => {
  const unsupported = /[^\x09\x0A\x0D\x20-\x7E]/gu;

  it("formatReceipt output for the non-ASCII case contains characters the LX cannot print (found list)", () => {
    const found = Array.from(new Set(render("non-ascii").match(unsupported) ?? []));
    // Documented in the report; sanitizeForPrinter must remove all of them.
    expect(found).toEqual(expect.arrayContaining(["Ö", "“", "”", "—", "’"]));
  });

  it.each(MOCK_CASES.map((c) => [c.id]))("%s: sanitized text is 7-bit printable ASCII only", (id) => {
    expect(sanitizeForPrinter(render(id))).not.toMatch(unsupported);
  });

  it("accented letters are transliterated, not dropped", () => {
    expect(sanitizeForPrinter("JÖKO")).toBe("JOKO");
  });

  it.fails("KNOWN DEFECT: curly quotes and dashes become ASCII quotes/hyphen instead of disappearing", () => {
    expect(sanitizeForPrinter("“Tebu” — CV")).toBe('"Tebu" - CV');
  });

  it("the Intl NBSP in 'Rp\\u00a0' never reaches the printer", () => {
    const text = render("normal");
    expect(text).not.toContain(" ");
  });
});

describe("number and date formatting", () => {
  it("normal case values", () => {
    const text = render("normal");
    expect(lineStarting(text, "BRUTO").trimEnd()).toBe("BRUTO  : 15230 kg");
    expect(lineStarting(text, "TARA").trimEnd()).toBe("TARA   : 5120 kg");
    expect(lineStarting(text, "NETTO").trimEnd()).toBe("NETTO  : 101.10 kw");
    expect(lineStarting(text, "HARGA").trimEnd()).toBe("HARGA  : Rp. 1.250/kg");
    expect(lineStarting(text, "NILAI").trimEnd()).toBe("NILAI  : Rp. 12.637.500");
  });

  it("large numbers stay within the line and keep id-ID thousand separators on money", () => {
    const text = render("large-numbers");
    expect(lineStarting(text, "NILAI").trimEnd()).toBe("NILAI  : Rp. 15.432.035.000");
    expect(lineStarting(text, "HARGA").trimEnd()).toBe("HARGA  : Rp. 125.000/kg");
  });

  it.fails("KNOWN DEFECT: weights use Indonesian separators (15.230 kg, 101,10 kw)", () => {
    const text = render("normal");
    expect(lineStarting(text, "BRUTO")).toContain("15.230 kg");
    expect(lineStarting(text, "NETTO")).toContain("101,10 kw");
  });

  it("zero and fallback-5 cases print without NaN", () => {
    for (const id of ["zero", "fallback-5", "missing-fields", "negative"]) {
      expect(render(id)).not.toMatch(/NaN|undefined|null|Infinity/);
    }
  });

  it("negative input clamps netto and nilai to 0 but prints the raw negative bruto", () => {
    const text = render("negative");
    expect(lineStarting(text, "BRUTO").trimEnd()).toBe("BRUTO  : -100 kg");
    expect(lineStarting(text, "NETTO").trimEnd()).toBe("NETTO  : 0.00 kw");
    expect(lineStarting(text, "NILAI").trimEnd()).toBe("NILAI  : Rp. 0");
  });

  it.fails("KNOWN DEFECT: a scale-fallback weight (5 kg) is marked on the receipt", () => {
    expect(render("fallback-5")).toMatch(/MANUAL|FALLBACK|\*/);
  });

  it("missing fields fall back to '-' / 0", () => {
    const text = render("missing-fields");
    expect(lineStarting(text, "CUSTOMER")).toMatch(/^CUSTOMER : -/);
    expect(lineStarting(text, "NO POL").trimEnd()).toBe("NO POL   : -");
    expect(lineStarting(text, "Keluar").trimEnd()).toBe("Keluar : - -");
    expect(lineStarting(text, "TARA").trimEnd()).toBe("TARA   : 0 kg");
    expect(text).toContain("(-)");
  });

  it("date is DD-MM-YYYY in WIB at a day boundary (17:30 UTC = 00:30 WIB next day)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T17:30:00Z"));
    const text = render("normal");
    expect(lineStarting(text, "Masuk").trimEnd()).toBe("Masuk  : 01-12-2026 08:15");
  });

  it.fails("KNOWN DEFECT: a past transaction prints its own date, not today's", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T03:00:00Z"));
    // antrian/edit pages never pass tglMasuk, so today's date is printed.
    const data = fromTimbanganForm({
      customer: "X", nopol: "N 1", masuk: "08:00", keluar: "09:00",
      bruto: "100", tara: "50", harga: "1", operator: "A",
    });
    const text = formatReceipt(toReceiptFormatData(data));
    expect(lineStarting(text, "Masuk")).toContain("28-11-2026");
  });

  it("formatting is deterministic for the same input and clock", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T03:00:00Z"));
    expect(render("normal")).toBe(render("normal"));
  });
});

describe("page fit", () => {
  const LINES_PER_PAGE_11IN = 66;
  const LINES_PER_PAGE_5_5IN = 33;

  it.each(MOCK_CASES.map((c) => [c.id]))("%s: one receipt fits one 11 in form and one 5.5 in form", (id) => {
    const lines = render(id).split("\n").length;
    expect(lines).toBeLessThanOrEqual(LINES_PER_PAGE_11IN);
    expect(lines).toBeLessThanOrEqual(LINES_PER_PAGE_5_5IN);
  });
});
