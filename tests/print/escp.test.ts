/**
 * Byte-stream tests for lib/dotMatrixPrinter.ts, run through the ESC/P
 * simulator (lib/printTest/escpSimulator.ts). Nothing is sent to a printer.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  buildEscPosPayload,
  pageLengthCommand,
  resolveFormLengthIn,
  resolvePrinterPath,
} from "@/lib/dotMatrixPrinter";
import { formatReceipt, toReceiptFormatData } from "@/lib/receipt";
import { MOCK_CASES, multiPageText } from "@/lib/printTest/mockCases";
import { pagesAsText, simulateEscP } from "@/lib/printTest/escpSimulator";
import { ALL_ASCII, buildCalibration, ruler } from "@/lib/printTest/calibration";

const ESC = 0x1b;
const receiptText = (id: string) => {
  const c = MOCK_CASES.find((m) => m.id === id)!;
  return formatReceipt(toReceiptFormatData(c.data));
};
const payloadFor = (id: string, formLengthIn?: number) =>
  buildEscPosPayload(receiptText(id), formLengthIn ? { formLengthIn } : {});
const meanings = (bytes: Uint8Array) => simulateEscP(bytes).tokens.map((t) => t.meaning);
const segmentsWith = (bytes: Uint8Array, needle: string) =>
  simulateEscP(bytes).pages.flatMap((p) => p.lines).flatMap((l) => l.segments).filter((s) => s.text.includes(needle));

afterEach(() => {
  delete process.env.PRINT_FORM_LENGTH_IN;
  delete process.env.PRINTER_PORT;
});

describe("receipt byte stream (production buildEscPosPayload)", () => {
  it("starts with ESC @ then page length, draft, 10 cpi, char table, double-strike", () => {
    const p = payloadFor("normal");
    expect(Array.from(p.subarray(0, 17))).toEqual([
      ESC, 0x40, // ESC @
      ESC, 0x43, 0x00, 11, // ESC C NUL 11
      ESC, 0x78, 0x00, // ESC x 0 draft
      ESC, 0x50, // ESC P 10 cpi
      ESC, 0x74, 0x00, // ESC t 0
      ESC, 0x47, // ESC G double-strike
      0x2d, // first receipt character "-"
    ].slice(0, 17));
  });

  it.each(MOCK_CASES.map((c) => [c.id]))("%s: no stray control codes, unknown commands or non-ASCII bytes", (id) => {
    expect(simulateEscP(payloadFor(id)).issues).toEqual([]);
    expect(simulateEscP(payloadFor(id, 5.5)).issues).toEqual([]);
  });

  it("contains no ESC/POS (thermal) GS commands", () => {
    expect(payloadFor("normal").includes(0x1d)).toBe(false);
  });

  it("selects draft and 10 cpi explicitly (does not depend on panel settings)", () => {
    const m = meanings(payloadFor("normal"));
    expect(m).toContain("ESC x 0 draft quality");
    expect(m).toContain("ESC P 10 cpi (pica)");
  });

  it("the whole receipt is double-struck for the 3rd carbon copy", () => {
    const sim = simulateEscP(payloadFor("normal"));
    const segs = sim.pages.flatMap((p) => p.lines).flatMap((l) => l.segments).filter((s) => s.text.trim());
    expect(segs.length).toBeGreaterThan(10);
    expect(segs.every((s) => s.doubleStrike)).toBe(true);
  });

  it("NETTO and NILAI lines are bold; other lines are not", () => {
    const p = payloadFor("normal");
    expect(segmentsWith(p, "NETTO").every((s) => s.bold)).toBe(true);
    expect(segmentsWith(p, "NILAI").every((s) => s.bold)).toBe(true);
    for (const label of ["BRUTO", "TARA", "HARGA", "CUSTOMER", "UD. FADJAR"]) {
      expect(segmentsWith(p, label).some((s) => s.bold), label).toBe(false);
    }
  });

  it("resets bold and double-strike at the end, then form feed as the very last byte", () => {
    const p = payloadFor("normal");
    expect(Array.from(p.subarray(p.length - 5))).toEqual([ESC, 0x46, ESC, 0x48, 0x0c]);
    expect(simulateEscP(p).endsAtTopOfForm).toBe(true);
  });

  it("an ESC/P2-capable printer would not swallow the receipt either", () => {
    const sim = simulateEscP(payloadFor("normal"), { profile: "esc-p2" });
    expect(sim.pendingSwallow).toBe(0);
    expect(sim.issues).toEqual([]);
  });

  it("uses CR LF line endings", () => {
    const text = payloadFor("normal").toString("latin1");
    expect(text).toContain("\r\n");
    expect(/[^\r]\n/.test(text)).toBe(false);
  });

  it("prints exactly one form with the receipt lines in order and no wrapping", () => {
    const sim = simulateEscP(payloadFor("long-text"));
    expect(sim.pages).toHaveLength(1);
    expect(sim.wrappedLines).toBe(0);
    expect(sim.autoPageBreaks).toBe(0);
    expect(pagesAsText(sim)[0][1].trim()).toBe("UD. FADJAR");
  });

  it("no character is lost between the text and the simulated paper", () => {
    const text = receiptText("normal");
    const printed = pagesAsText(simulateEscP(buildEscPosPayload(text)))[0];
    expect(printed.map((l) => l.trimEnd())).toEqual(text.split("\n").map((l) => l.trimEnd()));
  });
});

describe("form length setting", () => {
  it("11 in (default): ESC C NUL 11, page = 11 in", () => {
    expect(Array.from(pageLengthCommand(11))).toEqual([ESC, 0x43, 0x00, 11]);
    expect(simulateEscP(payloadFor("normal")).pageLengthUnits).toBe(11 * 216);
  });

  it("5.5 in: ESC C 33 (lines), page = 5.5 in", () => {
    expect(Array.from(pageLengthCommand(5.5))).toEqual([ESC, 0x43, 33]);
    expect(simulateEscP(payloadFor("normal", 5.5)).pageLengthUnits).toBe(5.5 * 216);
  });

  it.each(MOCK_CASES.map((c) => [c.id]))("%s on 5.5 in: one form, form feed stops at the next form (no blank form)", (id) => {
    const sim = simulateEscP(payloadFor(id, 5.5));
    expect(sim.pages).toHaveLength(1);
    expect(sim.autoPageBreaks).toBe(0);
    expect(sim.endsAtTopOfForm).toBe(true);
    // FF advances exactly one 5.5 in form
    expect(sim.pages.length * sim.pageLengthUnits).toBe(5.5 * 216);
  });

  it("PRINT_FORM_LENGTH_IN overrides the default when valid", () => {
    expect(resolveFormLengthIn()).toBe(11);
    process.env.PRINT_FORM_LENGTH_IN = "5.5";
    expect(resolveFormLengthIn()).toBe(5.5);
    expect(Array.from(buildEscPosPayload("X").subarray(2, 5))).toEqual([ESC, 0x43, 33]);
  });

  it("an invalid PRINT_FORM_LENGTH_IN falls back to 11 in", () => {
    process.env.PRINT_FORM_LENGTH_IN = "7.3";
    expect(resolveFormLengthIn()).toBe(11);
  });

  it("an invalid explicit form length is rejected", () => {
    expect(() => pageLengthCommand(0)).toThrow();
    expect(() => pageLengthCommand(30)).toThrow();
    expect(() => pageLengthCommand(5.55)).toThrow();
  });
});

describe("PRINTER_PORT", () => {
  it.each([
    [undefined, "\\\\.\\LPT1"],
    ["", "\\\\.\\LPT1"],
    ["LPT2", "\\\\.\\LPT2"],
    ["COM1", "\\\\.\\COM1"],
    ["\\\\.\\LPT3", "\\\\.\\LPT3"],
    ["\\\\localhost\\EpsonLX", "\\\\localhost\\EpsonLX"],
    ["\\\\KASIR-PC\\Epson LX-310", "\\\\KASIR-PC\\Epson LX-310"],
    ["  \\\\localhost\\EpsonLX  ", "\\\\localhost\\EpsonLX"],
  ])("%j -> %j", (input, expected) => {
    expect(resolvePrinterPath(input)).toBe(expected);
  });

  it("reads PRINTER_PORT from the environment by default", () => {
    process.env.PRINTER_PORT = "\\\\localhost\\EpsonLX";
    expect(resolvePrinterPath()).toBe("\\\\localhost\\EpsonLX");
  });
});

describe("multi-page text through the API `text` field", () => {
  it("80 lines spill over the 66-line form and the final FF ejects the second form", () => {
    const sim = simulateEscP(buildEscPosPayload(multiPageText(80)));
    expect(sim.pages).toHaveLength(2);
    expect(sim.autoPageBreaks).toBe(1);
    expect(pagesAsText(sim)[0]).toHaveLength(66);
    expect(pagesAsText(sim)[1][0]).toBe("BARIS 067");
    expect(sim.endsAtTopOfForm).toBe(true);
  });

  it("exactly 66 lines stay on one form (the LF after line 66 does not create an empty form)", () => {
    const sim = simulateEscP(buildEscPosPayload(multiPageText(66)));
    expect(sim.pages).toHaveLength(1);
    expect(sim.endsAtTopOfForm).toBe(true);
  });
});

describe("calibration page", () => {
  const sample = MOCK_CASES[0].data;

  it.each([[66], [33]])("%i lines/form: page 1 is exactly one form, page 2 starts at top-of-form", (linesPerPage) => {
    const sim = simulateEscP(buildCalibration({ linesPerPage, sample }));
    expect(sim.issues).toEqual([]);
    expect(sim.autoPageBreaks).toBe(0);
    expect(sim.wrappedLines).toBe(0);
    expect(sim.pages).toHaveLength(2);
    const [p1, p2] = pagesAsText(sim);
    expect(p1).toHaveLength(linesPerPage);
    expect(p1[linesPerPage - 1]).toMatch(/LAST LINE OF FORM 1/);
    expect(p2[0]).toMatch(/^L01 PAGE 2 FIRST LINE/);
    expect(sim.endsAtTopOfForm).toBe(true);
  });

  it("contains the 80 and 96 column rulers, all printable ASCII and bold/double-strike samples", () => {
    const sim = simulateEscP(buildCalibration({ linesPerPage: 66, sample }));
    const all = pagesAsText(sim).flat().join("\n");
    expect(all).toContain(ruler(80)[1]);
    expect(all).toContain(ruler(96)[1]);
    expect(all).toContain(ALL_ASCII);
    const segs = sim.pages[0].lines.flatMap((l) => l.segments);
    expect(segs.some((s) => s.bold && s.text.startsWith("BOLD ESC E"))).toBe(true);
    expect(segs.some((s) => s.doubleStrike && s.text.startsWith("DOUBLE ESC G"))).toBe(true);
    expect(segs.some((s) => s.cpi === 12 && s.text === ruler(96)[1])).toBe(true);
  });
});
