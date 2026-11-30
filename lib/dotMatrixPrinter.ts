import fs from "fs";
import { PAPER_HEIGHT_MM, sanitizeForPrinter } from "@/lib/receipt";

const ESC = 0x1b;

/**
 * ESC C NUL n: page length in whole inches (Epson ESC/P, 9-pin and 24-pin).
 * The form feed at the end of a receipt advances by this length, so it must
 * match the continuous form (11 in for 9.5 x 11). A 9.5 x 5.5 form is not a
 * whole number of inches: that needs ESC C n in lines (n = 33) instead.
 *
 * Replaces the previous ESC ( C (ESC/P2 framing was missing nH, so ESC/P2
 * printers swallowed the receipt) and the ESC/POS GS ( W / GS V commands,
 * which ESC/P printers print as stray characters.
 */
function buildPageLengthCommand(): Buffer {
  const inches = Math.min(22, Math.max(1, Math.round(PAPER_HEIGHT_MM / 25.4)));
  return Buffer.from([ESC, 0x43, 0x00, inches]);
}

export function buildEscPosPayload(text: string): Buffer {
  const sanitized = sanitizeForPrinter(text);
  const init = Buffer.from([ESC, 0x40]);
  const pageLength = buildPageLengthCommand();
  const charset = Buffer.from([ESC, 0x74, 0x00]);
  const content = Buffer.from(sanitized.replace(/\n/g, "\r\n"), "latin1");
  const formFeed = Buffer.from([0x0c]);

  return Buffer.concat([init, pageLength, charset, content, formFeed]);
}

function resolvePrinterPath(): string {
  const configured = process.env.PRINTER_PORT?.trim();
  if (!configured) return "\\\\.\\LPT1";
  if (configured.startsWith("\\\\.\\")) return configured;
  return `\\\\.\\${configured}`;
}

export async function sendToDotMatrixPrinter(payload: Buffer): Promise<void> {
  const printerPath = resolvePrinterPath();

  await fs.promises.writeFile(printerPath, payload);
}
