/**
 * Generates print-test-output/: ESC/P byte streams (.bin), annotated hex
 * dumps, simulated paper text, and PDF/PNG previews of what the Epson LX
 * would put on the continuous form. Never sends anything to a printer.
 *
 *   npm run print:render
 *
 * Uses the system Microsoft Edge through playwright-core (no browser download).
 * Set PRINT_TEST_BROWSER=chrome to use Google Chrome instead.
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { buildEscPosPayload } from "@/lib/dotMatrixPrinter";
import { formatReceipt, PAPER_WIDTH_MM, sanitizeForPrinter, toReceiptFormatData } from "@/lib/receipt";
import { MOCK_CASES, multiPageText } from "@/lib/printTest/mockCases";
import { annotatedDump, pagesAsText, simulateEscP, type SimResult } from "@/lib/printTest/escpSimulator";
import { buildCalibration } from "@/lib/printTest/calibration";

process.env.TZ = "Asia/Jakarta";
const OUT = path.resolve("print-test-output");
const UNITS = 216; // 1/216 in
const PRINTABLE_WIDTH_IN = 8;

/** Byte stream exactly as lib/dotMatrixPrinter.ts built it on origin/main before the fix (for comparison). */
function legacyPayload(text: string): Buffer {
  const ESC = 0x1b, GS = 0x1d, UNIT_MM = 0.125;
  const PAPER_HEIGHT_MM = 280; // the old config value
  const pl = Math.round(PAPER_HEIGHT_MM / UNIT_MM);
  const pw = Math.round(PAPER_WIDTH_MM / UNIT_MM);
  return Buffer.concat([
    Buffer.from([ESC, 0x40]),
    Buffer.from([ESC, 0x28, 0x43, 0x02, pl & 0xff, (pl >> 8) & 0xff]),
    Buffer.from([GS, 0x28, 0x57, 0x02, pw & 0xff, (pw >> 8) & 0xff]),
    Buffer.from([ESC, 0x74, 0x00]),
    Buffer.from(sanitizeForPrinter(text).replace(/\n/g, "\r\n"), "latin1"),
    Buffer.from([0x0c]),
    Buffer.from([0x1d, 0x56, 0x01]),
  ]);
}

interface Paper {
  id: string;
  label: string;
  widthIn: number;
  heightIn: number;
}

const PAPERS: Paper[] = [
  { id: "config-241x280mm", label: `old config ${PAPER_WIDTH_MM} x 280 mm`, widthIn: PAPER_WIDTH_MM / 25.4, heightIn: 280 / 25.4 },
  { id: "9.5x11in", label: "9.5 x 11 in continuous form", widthIn: 9.5, heightIn: 11 },
  { id: "9.5x5.5in", label: "9.5 x 5.5 in continuous form (half page)", widthIn: 9.5, heightIn: 5.5 },
];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

interface FormCheck {
  forms: number;
  blankForms: number;
  linesOnPerforation: number;
  maxRightIn: number;
  clippedRight: boolean;
}

/**
 * Lays the simulated output onto physical forms of `paper.heightIn`.
 * The printer advances by ITS page length (set in the stream); the paper
 * perforations are every `paper.heightIn`. A mismatch shows up as content on
 * the wrong form, blank forms, or lines printed across a perforation.
 */
function toHtml(title: string, sim: SimResult, paper: Paper): { html: string; check: FormCheck } {
  const leftIn = (paper.widthIn - PRINTABLE_WIDTH_IN) / 2;
  const formUnits = Math.round(paper.heightIn * UNITS);
  type Placed = { abs: number; html: string; rightIn: number };
  const placed: Placed[] = [];
  let maxAbs = 0;

  sim.pages.forEach((page, pi) => {
    for (const line of page.lines) {
      const abs = pi * sim.pageLengthUnits + line.y;
      let xIn = 0;
      const spans = line.segments.map((s) => {
        const charIn = 1 / s.cpi;
        const fontPt = (charIn / 0.6) * 72; // Courier advance = 0.6 em
        // Preview only: double-strike = heavier strokes; bold = heavier still (extra offset stroke).
        const weight = s.bold || s.doubleStrike ? "font-weight:700;" : "";
        const boldShadow = s.bold ? "text-shadow:0.9px 0 0 #111,0 0.4px 0 #111;" : "";
        const style = `left:${xIn}in;font-size:${fontPt}pt;letter-spacing:0;${weight}${boldShadow}`;
        xIn += s.text.length * charIn;
        const text = esc(s.text).replace(/�/g, '<b class="bad">█</b>');
        return `<span style="${style}">${text}</span>`;
      });
      placed.push({ abs, html: spans.join(""), rightIn: xIn });
      maxAbs = Math.max(maxAbs, abs);
    }
  });
  // The final FF moves the paper to the start of the printer's next page.
  const endAbs = sim.endsAtTopOfForm ? sim.pages.length * sim.pageLengthUnits : maxAbs + 36;
  const forms = Math.max(1, Math.ceil(endAbs / formUnits - 1e-9));

  const used = new Set<number>();
  let linesOnPerforation = 0;
  for (const p of placed) {
    const form = Math.floor(p.abs / formUnits);
    used.add(form);
    const posInForm = p.abs - form * formUnits;
    // A character cell is ~1/6 in high; within 1/6 in of the perforation counts.
    if (posInForm + 36 > formUnits) linesOnPerforation++;
  }
  const maxRightIn = Math.max(0, ...placed.map((p) => p.rightIn));

  const formDivs = Array.from({ length: forms }, (_, f) => {
    const lines = placed
      .filter((p) => Math.floor(p.abs / formUnits) === f)
      .map((p) => `<div class="line" style="top:${(p.abs - f * formUnits) / UNITS}in">${p.html}</div>`)
      .join("");
    return `<section class="form" style="width:${paper.widthIn}in;height:${paper.heightIn}in">
      <div class="sprocket l"></div><div class="sprocket r"></div>
      <div class="area" style="left:${leftIn}in;width:${PRINTABLE_WIDTH_IN}in">${lines}</div>
      <div class="tag">${esc(title)} · ${esc(paper.label)} · form ${f + 1}/${forms}${used.has(f) ? "" : " · BLANK (fed through)"}</div>
    </section>`;
  }).join("");

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: ${paper.widthIn}in ${paper.heightIn}in; margin: 0 }
    html,body { margin:0; padding:0; background:#fff }
    .form { position:relative; overflow:hidden; border-bottom:1px dashed #999; box-sizing:border-box; break-after:page }
    .sprocket { position:absolute; top:0; bottom:0; width:0.5in; background:radial-gradient(circle at 0.25in 0.25in, #ddd 0.08in, transparent 0.09in) 0 0/0.5in 0.5in repeat-y }
    .sprocket.l { left:0 } .sprocket.r { right:0 }
    .area { position:absolute; top:0; bottom:0; outline:1px dotted #9ab }
    .line { position:absolute; left:0; height:${36 / UNITS}in; white-space:pre; font-family:"Courier New",Courier,monospace; color:#111 }
    .line span { position:absolute; top:0; white-space:pre; line-height:1 }
    .bad { color:#d00 }
    .tag { position:absolute; right:0.6in; bottom:0.05in; font:9px sans-serif; color:#888 }
  </style></head><body>${formDivs}</body></html>`;

  return {
    html,
    check: {
      forms,
      blankForms: forms - used.size,
      linesOnPerforation,
      maxRightIn: Math.round(maxRightIn * 100) / 100,
      clippedRight: maxRightIn > PRINTABLE_WIDTH_IN + 1e-6 || sim.wrappedLines > 0,
    },
  };
}

interface Job {
  id: string;
  title: string;
  bytes: Buffer;
  papers: Paper[];
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });

  const jobs: Job[] = [];
  for (const c of MOCK_CASES) {
    const text = formatReceipt(toReceiptFormatData(c.data));
    // One stream per form length: the page length command differs (ESC C NUL 11 vs ESC C 33).
    jobs.push({ id: `${c.id}.11in`, title: `${c.title} (form 11 in)`, bytes: buildEscPosPayload(text, { formLengthIn: 11 }), papers: [PAPERS[1]] });
    jobs.push({ id: `${c.id}.5.5in`, title: `${c.title} (form 5.5 in)`, bytes: buildEscPosPayload(text, { formLengthIn: 5.5 }), papers: [PAPERS[2]] });
  }
  // Mismatch demo: an 11 in page length on 5.5 in forms feeds a blank form per receipt.
  jobs.push({ id: "normal.MISMATCH-11in-stream-on-5.5in-form", title: "Normal: 11 in stream on 5.5 in form", bytes: buildEscPosPayload(formatReceipt(toReceiptFormatData(MOCK_CASES[0].data)), { formLengthIn: 11 }), papers: [PAPERS[2]] });
  jobs.push({ id: "multi-page-80-lines", title: "80-line text via API text field", bytes: buildEscPosPayload(multiPageText(80), { formLengthIn: 11 }), papers: [PAPERS[1]] });
  jobs.push({ id: "normal.BEFORE-FIX", title: "Normal (byte stream before the fix)", bytes: legacyPayload(formatReceipt(toReceiptFormatData(MOCK_CASES[0].data))), papers: PAPERS.slice(0, 2) });
  jobs.push({ id: "calibration-11in", title: "Calibration 11 in (66 lines)", bytes: buildCalibration({ linesPerPage: 66, sample: MOCK_CASES[0].data }), papers: [PAPERS[1]] });
  jobs.push({ id: "calibration-5.5in", title: "Calibration 5.5 in (33 lines)", bytes: buildCalibration({ linesPerPage: 33, sample: MOCK_CASES[0].data }), papers: [PAPERS[2]] });

  const browser = await chromium.launch({ channel: process.env.PRINT_TEST_BROWSER === "chrome" ? "chrome" : "msedge" });
  const summary: Record<string, unknown>[] = [];

  try {
    for (const job of jobs) {
      fs.writeFileSync(path.join(OUT, `${job.id}.bin`), job.bytes);
      fs.writeFileSync(path.join(OUT, `${job.id}.hex.txt`), annotatedDump(job.bytes));
      if (job.id.endsWith("BEFORE-FIX")) {
        fs.writeFileSync(path.join(OUT, `${job.id}.esc-p2.hex.txt`), annotatedDump(job.bytes, { profile: "esc-p2" }));
      }
      const sim = simulateEscP(job.bytes);
      const pagesText = pagesAsText(sim)
        .map((lines, i) => `===== printer page ${i + 1} (${lines.length} lines) =====\n${lines.map((l, n) => `${String(n + 1).padStart(2, "0")}|${l}`).join("\n")}`)
        .join("\n");
      fs.writeFileSync(path.join(OUT, `${job.id}.paper.txt`), pagesText + "\n");

      for (const paper of job.papers) {
        const { html, check } = toHtml(job.title, sim, paper);
        const base = path.join(OUT, `${job.id}.${paper.id}`);
        fs.writeFileSync(`${base}.html`, html);
        const page = await browser.newPage({
          viewport: { width: Math.ceil(paper.widthIn * 96), height: Math.ceil(paper.heightIn * 96) },
          deviceScaleFactor: 2,
        });
        await page.setContent(html, { waitUntil: "load" });
        await page.pdf({ path: `${base}.pdf`, width: `${paper.widthIn}in`, height: `${paper.heightIn}in`, printBackground: true, margin: { top: "0", right: "0", bottom: "0", left: "0" } });
        await page.screenshot({ path: `${base}.png`, fullPage: true });
        await page.close();
        summary.push({
          job: job.id,
          paper: paper.id,
          bytes: job.bytes.length,
          printerPageIn: Math.round((sim.pageLengthUnits / UNITS) * 100) / 100,
          printerPages: sim.pages.length,
          issues: sim.issues.length,
          beeps: sim.beeps,
          wrapped: sim.wrappedLines,
          endsAtTopOfForm: sim.endsAtTopOfForm,
          ...check,
        });
      }
    }
  } finally {
    await browser.close();
  }

  fs.writeFileSync(path.join(OUT, "summary.json"), JSON.stringify(summary, null, 2));
  console.table(summary.map((s) => ({
    job: s.job, paper: s.paper, pageIn: s.printerPageIn, forms: s.forms, blank: s.blankForms,
    perf: s.linesOnPerforation, rightIn: s.maxRightIn, issues: s.issues, TOF: s.endsAtTopOfForm,
  })));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
