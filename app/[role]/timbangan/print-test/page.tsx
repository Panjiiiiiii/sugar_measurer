import { notFound } from "next/navigation";
import { connection } from "next/server";
import { buildEscPosPayload } from "@/lib/dotMatrixPrinter";
import { formatReceipt, PAPER_WIDTH_MM, toReceiptFormatData } from "@/lib/receipt";
import { MOCK_CASES, multiPageText } from "@/lib/printTest/mockCases";
import { annotatedDump, pagesAsText, simulateEscP } from "@/lib/printTest/escpSimulator";
import { buildCalibration } from "@/lib/printTest/calibration";

/**
 * Dot-matrix print test page (mock data only, never prints).
 *
 * Disabled unless ENABLE_PRINT_TEST=true is set on the server; auth and role
 * checks are the same middleware rules as every other /[role]/ page.
 * The receipt text comes from the production template (formatReceipt), shown
 * with the same <pre> styling as components/dashboard/ReceiptModal, and the
 * byte stream from the production buildEscPosPayload.
 */
export default async function PrintTestPage() {
  await connection(); // read the flag at request time, not at build time
  if (process.env.ENABLE_PRINT_TEST !== "true") notFound();

  const cases = [
    ...MOCK_CASES.map((c) => ({ id: c.id, title: c.title, note: c.note, text: formatReceipt(toReceiptFormatData(c.data)) })),
    { id: "multi-page", title: "Text longer than one form", note: "80 lines sent through the API `text` field.", text: multiPageText(80) },
  ];

  const calibrations = [
    { id: "calibration-11in", label: "Calibration 9.5 x 11 in (66 lines)", bytes: buildCalibration({ linesPerPage: 66, sample: MOCK_CASES[0].data }) },
    { id: "calibration-5.5in", label: "Calibration 9.5 x 5.5 in (33 lines)", bytes: buildCalibration({ linesPerPage: 33, sample: MOCK_CASES[0].data }) },
  ];

  const download = (bytes: Buffer) => `data:application/octet-stream;base64,${bytes.toString("base64")}`;

  return (
    <div className="flex flex-col gap-8 w-full max-w-full pb-10">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold text-gray-900 tracking-tight">Print Test (dot-matrix)</h1>
        <p className="text-sm text-gray-500">
          Mock data only. Nothing on this page sends to a printer. Simulation model: Epson LX 9-pin ESC/P,
          80 columns at 10 cpi, page length from the stream.
        </p>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-bold text-gray-900">Calibration page (for the physical printer)</h2>
        <p className="text-sm text-gray-600">
          Download the raw ESC/P file and send it unchanged, e.g. <code>copy /b calibration-11in.bin LPT1</code> or{" "}
          <code>copy /b calibration-11in.bin \\localhost\EpsonLX</code>. See PRINT_TEST_REPORT.md.
        </p>
        <div className="flex flex-wrap gap-3">
          {calibrations.map((c) => (
            <a
              key={c.id}
              href={download(c.bytes)}
              download={`${c.id}.bin`}
              className="px-4 py-2 rounded-xl border border-gray-200 bg-white text-sm font-semibold text-gray-800 hover:bg-gray-50"
            >
              {c.label} ({c.bytes.length} bytes)
            </a>
          ))}
        </div>
        <pre className="w-full font-mono text-[10px] leading-4 text-gray-800 whitespace-pre overflow-x-auto bg-gray-50 border border-gray-100 rounded-xl p-4">
          {pagesAsText(simulateEscP(calibrations[0].bytes))
            .map((lines, i) => `===== form ${i + 1} =====\n${lines.join("\n")}`)
            .join("\n")}
        </pre>
      </section>

      {cases.map((c) => {
        const bytes = buildEscPosPayload(c.text);
        const sim = simulateEscP(bytes);
        const paper = pagesAsText(sim);
        return (
          <section key={c.id} id={c.id} className="flex flex-col gap-3 border-t border-gray-200 pt-6">
            <div className="flex flex-wrap items-baseline gap-3">
              <h2 className="text-lg font-bold text-gray-900">{c.title}</h2>
              <span className="text-xs text-gray-500">{c.note}</span>
              <a href={download(bytes)} download={`${c.id}.bin`} className="text-xs font-semibold text-[#009262] hover:underline">
                download .bin ({bytes.length} bytes)
              </a>
            </div>
            <p className={`text-xs font-semibold ${sim.issues.length ? "text-red-600" : "text-[#009262]"}`}>
              {sim.issues.length ? `${sim.issues.length} printer issue(s)` : "No printer issues"} · {sim.pages.length} form(s) ·
              {" "}{sim.wrappedLines} wrapped line(s) · ends at top-of-form: {sim.endsAtTopOfForm ? "yes" : "no"}
            </p>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-gray-500">Screen preview (same as ReceiptModal)</span>
                <pre
                  className="w-full font-mono text-[10px] leading-4 text-gray-800 whitespace-pre overflow-x-auto bg-gray-50 border border-gray-100 rounded-xl p-4"
                  style={{ maxWidth: `${PAPER_WIDTH_MM}mm` }}
                >
                  {c.text}
                </pre>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-gray-500">Simulated paper (after sanitize + ESC/P)</span>
                <pre className="w-full font-mono text-[10px] leading-4 text-gray-800 whitespace-pre overflow-x-auto bg-white border border-gray-200 rounded-xl p-4">
                  {paper.map((lines, i) => `===== form ${i + 1} =====\n${lines.join("\n")}`).join("\n")}
                </pre>
              </div>
            </div>
            {sim.issues.length > 0 && (
              <ul className="text-xs text-red-600 list-disc pl-5">
                {sim.issues.map((issue) => <li key={issue}>{issue}</li>)}
              </ul>
            )}
            <details>
              <summary className="text-xs font-semibold text-gray-600 cursor-pointer">Annotated byte dump</summary>
              <pre className="mt-2 font-mono text-[10px] leading-4 text-gray-700 whitespace-pre overflow-x-auto bg-gray-50 rounded-xl p-4">
                {annotatedDump(bytes)}
              </pre>
            </details>
          </section>
        );
      })}
    </div>
  );
}
