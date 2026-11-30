/**
 * Byte-stream tests for lib/dotMatrixPrinter.ts, run through the ESC/P
 * simulator (lib/printTest/escpSimulator.ts). Nothing is sent to a printer.
 */
import { describe, expect, it } from "vitest";
import { buildEscPosPayload } from "@/lib/dotMatrixPrinter";
import { formatReceipt, PAPER_HEIGHT_MM, toReceiptFormatData } from "@/lib/receipt";
import { MOCK_CASES, multiPageText } from "@/lib/printTest/mockCases";
import { pagesAsText, simulateEscP } from "@/lib/printTest/escpSimulator";
import { ALL_ASCII, buildCalibration, ruler } from "@/lib/printTest/calibration";

const ESC = 0x1b;
const payloadFor = (id: string) => {
  const c = MOCK_CASES.find((m) => m.id === id)!;
  return buildEscPosPayload(formatReceipt(toReceiptFormatData(c.data)));
};

describe("receipt byte stream (production buildEscPosPayload)", () => {
  it("starts with ESC @ (initialize)", () => {
    const p = payloadFor("normal");
    expect([p[0], p[1]]).toEqual([ESC, 0x40]);
  });

  it.each(MOCK_CASES.map((c) => [c.id]))("%s: no stray control codes, unknown commands or non-ASCII bytes", (id) => {
    const sim = simulateEscP(payloadFor(id));
    expect(sim.issues).toEqual([]);
  });

  it("contains no ESC/POS (thermal) GS commands", () => {
    expect(payloadFor("normal").includes(0x1d)).toBe(false);
  });

  it("sets the page length with a valid 9-pin ESC/P command matching the configured paper", () => {
    const sim = simulateEscP(payloadFor("normal"));
    const expectedIn = Math.round(PAPER_HEIGHT_MM / 25.4);
    expect(sim.pageLengthUnits).toBe(expectedIn * 216);
    expect(sim.tokens.some((t) => t.meaning.startsWith("ESC C NUL"))).toBe(true);
  });

  it("an ESC/P2-capable printer would not swallow the receipt either", () => {
    const sim = simulateEscP(payloadFor("normal"), { profile: "esc-p2" });
    expect(sim.pendingSwallow).toBe(0);
    expect(sim.issues).toEqual([]);
  });

  it("ends with a form feed and nothing printed after it (next form starts at top-of-form)", () => {
    const p = payloadFor("normal");
    expect(p[p.length - 1]).toBe(0x0c);
    expect(simulateEscP(p).endsAtTopOfForm).toBe(true);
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
    const printed = pagesAsText(sim)[0].map((l) => l.trimEnd());
    expect(printed[1].trim()).toBe("UD. FADJAR");
  });

  it("no character is lost between the text and the simulated paper", () => {
    const text = formatReceipt(toReceiptFormatData(MOCK_CASES[0].data));
    const printed = pagesAsText(simulateEscP(buildEscPosPayload(text)))[0];
    expect(printed.map((l) => l.trimEnd())).toEqual(text.split("\n").map((l) => l.trimEnd()));
  });

  it.fails("KNOWN DEFECT: stream selects 10 cpi and draft explicitly (does not depend on panel settings)", () => {
    const meanings = simulateEscP(payloadFor("normal")).tokens.map((t) => t.meaning);
    expect(meanings.some((m) => m.startsWith("ESC P"))).toBe(true);
    expect(meanings.some((m) => m.startsWith("ESC x 0"))).toBe(true);
  });

  it.fails("KNOWN DEFECT: key amounts use double-strike/bold for the 3rd carbon copy", () => {
    const sim = simulateEscP(payloadFor("normal"));
    const nettoSegment = sim.pages[0].lines
      .flatMap((l) => l.segments)
      .find((s) => s.text.includes("NETTO"));
    expect(nettoSegment?.doubleStrike || nettoSegment?.bold).toBe(true);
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
