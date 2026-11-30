/**
 * Text-layout tests for lib/receipt.ts (the 40-column receipt template the
 * dot-matrix printer receives).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FALLBACK_FOOTNOTE,
  formatReceipt,
  linesPerForm,
  RECEIPT_WIDTH,
  sanitizeForPrinter,
  SUPPORTED_FORM_LENGTHS_IN,
  toReceiptFormatData,
  wrapText,
  type ReceiptData,
} from "@/lib/receipt";
import { MOCK_CASES, fromTimbanganForm } from "@/lib/printTest/mockCases";

const PRINTER_COLUMNS_10CPI = 80;
const caseData = (id: string): ReceiptData => {
  const c = MOCK_CASES.find((m) => m.id === id);
  if (!c) throw new Error(`no mock case ${id}`);
  return c.data;
};
const render = (id: string, extra: Partial<ReceiptData> = {}) =>
  formatReceipt(toReceiptFormatData({ ...caseData(id), ...extra }));
const lineStarting = (text: string, prefix: string) =>
  text.split("\n").find((l) => l.startsWith(prefix)) ?? "";
const trimmed = (text: string, prefix: string) => lineStarting(text, prefix).trimEnd();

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

  it.each(["normal", "large-numbers", "zero", "negative", "fallback-5"])(
    "%s: all numbers are right-aligned to the same column",
    (id) => {
      const text = render(id);
      // last digit of each amount
      const end = (prefix: string) => {
        const line = lineStarting(text, prefix);
        const m = /\d(?=\D*$)/.exec(line.replace(/ (kg|\/kg)\*?\s*$/, "").trimEnd());
        return m ? m.index : -1;
      };
      const cols = ["BRUTO", "TARA", "NETTO", "HARGA", "NILAI"].map(end);
      expect(new Set(cols).size, `${id}: ${cols.join(",")}`).toBe(1);
    },
  );
});

describe("long text", () => {
  it("long customer, plate and operator never push a line past the width", () => {
    for (const line of render("long-text").split("\n")) {
      expect(line.length).toBeLessThanOrEqual(RECEIPT_WIDTH);
    }
  });

  it("a customer name that does not fit in two lines ends with the visible marker '~'", () => {
    const lines = render("long-text").split("\n");
    const start = lines.findIndex((l) => l.startsWith("CUSTOMER"));
    expect(lines[start + 1].trimEnd()).toMatch(/~$/);
    expect(lines[start + 1].startsWith(" ".repeat("CUSTOMER : ".length))).toBe(true);
  });

  it("the full plate number is printed (wrapped, not cut)", () => {
    const text = render("long-text");
    expect(text.replace(/\s+/g, " ")).toContain("N 1234 ABCDEFGHIJ (TRUK GANDENG 2) XYZ-LONG");
  });

  it("a long operator name is shortened with '~' inside the parentheses", () => {
    expect(render("long-text")).toMatch(/\(Muhammad [^)]*~\)/);
  });

  it("wrapText splits words longer than a line and never loses text silently", () => {
    expect(wrapText("ABCDEFGHIJKL", 5, 5, 3)).toEqual(["ABCDE", "FGHIJ", "KL"]);
    expect(wrapText("ABCDEFGHIJKL", 5, 5, 2)).toEqual(["ABCDE", "FGHI~"]);
    expect(wrapText("AA BB CC", 5, 5, 1)).toEqual(["AA B~"]);
    expect(wrapText("AA BB", 5, 5, 1)).toEqual(["AA BB"]);
  });
});

describe("printer character set", () => {
  const unsupported = /[^\x09\x0A\x0D\x20-\x7E]/gu;

  it.each(MOCK_CASES.map((c) => [c.id]))("%s: receipt text is 7-bit printable ASCII only", (id) => {
    expect(render(id)).not.toMatch(unsupported);
  });

  it("accented letters are transliterated, not dropped", () => {
    expect(sanitizeForPrinter("JÖKO")).toBe("JOKO");
  });

  it("curly quotes and dashes become ASCII quotes/hyphen instead of disappearing", () => {
    expect(sanitizeForPrinter("“Tebu” — CV ‘A’ – B…")).toBe('"Tebu" - CV \'A\' - B...');
    expect(lineStarting(render("non-ascii"), "CUSTOMER")).toContain('"TEBU" - CV');
    expect(render("non-ascii")).toContain("(Siti 'Aisyah)");
  });

  it("the Intl NBSP in 'Rp\\u00a0' never reaches the printer", () => {
    expect(render("normal")).not.toContain(" ");
  });
});

describe("number and date formatting", () => {
  it("normal case: Indonesian separators, one weight unit (kg), right-aligned", () => {
    const text = render("normal");
    expect(trimmed(text, "BRUTO")).toBe("BRUTO  :            15.230 kg");
    expect(trimmed(text, "TARA")).toBe("TARA   :             5.120 kg");
    expect(trimmed(text, "NETTO")).toBe("NETTO  :            10.110 kg");
    expect(trimmed(text, "HARGA")).toBe("HARGA  : Rp          1.250 /kg");
    expect(trimmed(text, "NILAI")).toBe("NILAI  : Rp     12.637.500");
  });

  it("only kg is used as weight unit on the receipt", () => {
    const text = render("normal");
    expect(text).not.toMatch(/\bkw\b|kuintal/i);
    for (const p of ["BRUTO", "TARA", "NETTO"]) expect(lineStarting(text, p)).toMatch(/ kg\b/);
  });

  it("decimals use ',' and thousands '.'; netto stays exact in kg", () => {
    const text = render("large-numbers"); // bruto 123456.78, tara 0.5
    expect(trimmed(text, "BRUTO")).toBe("BRUTO  :        123.456,78 kg");
    expect(trimmed(text, "TARA")).toBe("TARA   :               0,5 kg");
    expect(trimmed(text, "NETTO")).toBe("NETTO  :        123.456,28 kg");
    expect(trimmed(text, "HARGA")).toBe("HARGA  : Rp        125.000 /kg");
    expect(trimmed(text, "NILAI")).toBe("NILAI  : Rp 15.432.035.000");
  });

  it("without nettoKg the netto (kuintal) is converted to kg for display", () => {
    const data = { ...caseData("normal"), nettoKg: undefined };
    expect(trimmed(formatReceipt(toReceiptFormatData(data)), "NETTO")).toBe("NETTO  :            10.110 kg");
  });

  it("zero, fallback, missing and negative cases print without NaN", () => {
    for (const id of ["zero", "fallback-5", "missing-fields", "negative"]) {
      expect(render(id)).not.toMatch(/NaN|undefined|null|Infinity/);
    }
  });

  it("negative input clamps netto and nilai to 0 but prints the raw negative bruto", () => {
    const text = render("negative");
    expect(trimmed(text, "BRUTO")).toBe("BRUTO  :              -100 kg");
    expect(trimmed(text, "NETTO")).toBe("NETTO  :                 0 kg");
    expect(trimmed(text, "NILAI")).toBe("NILAI  : Rp              0");
  });

  it("a scale-fallback weight is marked with '*' and a footnote", () => {
    const text = render("fallback-5");
    expect(trimmed(text, "BRUTO")).toBe("BRUTO  :                 5 kg*");
    expect(trimmed(text, "TARA")).toBe("TARA   :                 5 kg*");
    expect(text).toContain(FALLBACK_FOOTNOTE);
  });

  it("no marker or footnote when the fallback was not used", () => {
    const text = render("normal");
    expect(text).not.toContain("*");
    expect(text).not.toContain(FALLBACK_FOOTNOTE);
  });

  it("a manually typed 5 after a successful scale read is not marked", () => {
    const data = fromTimbanganForm({
      customer: "X", nopol: "N 1", masuk: "08:00", keluar: "09:00",
      bruto: "5", tara: "5", harga: "1", operator: "A",
      brutoScaleFallback: false, taraScaleFallback: false,
    });
    expect(formatReceipt(toReceiptFormatData(data))).not.toContain("*");
  });

  it("missing fields fall back to '-' / 0", () => {
    const text = render("missing-fields");
    expect(lineStarting(text, "CUSTOMER")).toMatch(/^CUSTOMER : -/);
    expect(trimmed(text, "NO POL")).toBe("NO POL   : -");
    expect(trimmed(text, "Keluar")).toBe("Keluar : - -");
    expect(trimmed(text, "TARA")).toBe("TARA   :                 0 kg");
    expect(text).toContain("(-)");
  });

  it("default date (new transaction) is today in WIB across midnight (17:30 UTC = 00:30 WIB)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T17:30:00Z"));
    expect(trimmed(render("normal"), "Masuk")).toBe("Masuk  : 01-12-2026 08:15");
  });

  it("a past transaction prints its own dates, not today's", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T03:00:00Z"));
    const text = render("normal", { tglMasuk: "28-11-2026", tglKeluar: "2026-11-29" });
    expect(trimmed(text, "Masuk")).toBe("Masuk  : 28-11-2026 08:15");
    expect(trimmed(text, "Keluar")).toBe("Keluar : 29-11-2026 09:02");
  });

  it("an ISO timestamp is converted to the WIB calendar date", () => {
    const text = render("normal", { tglMasuk: "2026-11-27T18:00:00Z" }); // 01:00 WIB on the 28th
    expect(trimmed(text, "Masuk")).toBe("Masuk  : 28-11-2026 08:15");
  });

  it("formatting is deterministic for the same input and clock", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T03:00:00Z"));
    expect(render("normal")).toBe(render("normal"));
  });
});

describe("page fit", () => {
  it("supported form lengths: 11 in = 66 lines, 5.5 in = 33 lines", () => {
    expect(SUPPORTED_FORM_LENGTHS_IN).toEqual([11, 5.5]);
    expect(linesPerForm(11)).toBe(66);
    expect(linesPerForm(5.5)).toBe(33);
  });

  it.each(MOCK_CASES.map((c) => [c.id]))("%s: one receipt fits one 11 in and one 5.5 in form", (id) => {
    const lines = render(id).split("\n").length;
    expect(lines).toBeLessThanOrEqual(linesPerForm(11));
    expect(lines).toBeLessThanOrEqual(linesPerForm(5.5));
  });

  it("worst case (2-line customer, 2-line plate, fallback footnote) still fits 5.5 in", () => {
    const text = render("long-text", { bruto: "5", tara: "5", brutoFallback: true, taraFallback: true });
    expect(text.split("\n").length).toBeLessThanOrEqual(linesPerForm(5.5));
  });
});
