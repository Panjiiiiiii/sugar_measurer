import fs from "fs";
import {
  BOLD_LINE_PREFIXES,
  FORM_LENGTH_IN,
  isValidFormLength,
  linesPerForm,
  sanitizeForPrinter,
} from "@/lib/receipt";

const ESC = 0x1b;
const FF = 0x0c;

const CMD = {
  init: [ESC, 0x40], // ESC @
  draft: [ESC, 0x78, 0x00], // ESC x 0: draft quality (fastest, full-strength dots)
  pica10cpi: [ESC, 0x50], // ESC P: 10 cpi
  charTable: [ESC, 0x74, 0x00], // ESC t 0 (unchanged; only ASCII is sent)
  doubleStrikeOn: [ESC, 0x47], // ESC G: each line printed twice, darker on carbon copies
  doubleStrikeOff: [ESC, 0x48], // ESC H
  boldOn: [ESC, 0x45], // ESC E
  boldOff: [ESC, 0x46], // ESC F
} as const;

/**
 * Form length for this server: PRINT_FORM_LENGTH_IN (e.g. "5.5") when it is a
 * valid length, otherwise FORM_LENGTH_IN from lib/receipt.ts.
 */
export function resolveFormLengthIn(): number {
  const raw = process.env.PRINT_FORM_LENGTH_IN?.trim();
  if (raw) {
    const value = Number(raw);
    if (isValidFormLength(value)) return value;
    console.warn(`PRINT_FORM_LENGTH_IN=${raw} is not a valid form length; using ${FORM_LENGTH_IN} in`);
  }
  return FORM_LENGTH_IN;
}

/**
 * Page length = one continuous form, so the form feed at the end of a receipt
 * stops at the top of the next form.
 * Whole inches: ESC C NUL n (inches). Otherwise ESC C n (lines at 1/6 in),
 * e.g. 5.5 in = 33 lines.
 */
export function pageLengthCommand(formLengthIn: number): Buffer {
  if (!isValidFormLength(formLengthIn)) {
    throw new Error(`Invalid form length ${formLengthIn} in`);
  }
  if (Number.isInteger(formLengthIn)) {
    return Buffer.from([ESC, 0x43, 0x00, formLengthIn]);
  }
  return Buffer.from([ESC, 0x43, linesPerForm(formLengthIn)]);
}

export interface PayloadOptions {
  /** Defaults to resolveFormLengthIn(). */
  formLengthIn?: number;
}

/**
 * Raw Epson ESC/P (9-pin) job for one receipt:
 * init, page length, draft, 10 cpi, char table, double-strike on;
 * NETTO and NILAI lines in bold; double-strike and bold off; form feed.
 */
export function buildEscPosPayload(text: string, options: PayloadOptions = {}): Buffer {
  const formLengthIn = options.formLengthIn ?? resolveFormLengthIn();
  const lines = sanitizeForPrinter(text).replace(/\r\n?/g, "\n").split("\n");

  const body: Buffer[] = [];
  lines.forEach((line, index) => {
    const bold = BOLD_LINE_PREFIXES.some((prefix) => line.startsWith(prefix));
    if (bold) body.push(Buffer.from(CMD.boldOn));
    body.push(Buffer.from(line, "latin1"));
    if (bold) body.push(Buffer.from(CMD.boldOff));
    if (index < lines.length - 1) body.push(Buffer.from("\r\n", "latin1"));
  });

  return Buffer.concat([
    Buffer.from(CMD.init),
    pageLengthCommand(formLengthIn),
    Buffer.from(CMD.draft),
    Buffer.from(CMD.pica10cpi),
    Buffer.from(CMD.charTable),
    Buffer.from(CMD.doubleStrikeOn),
    ...body,
    Buffer.from(CMD.boldOff),
    Buffer.from(CMD.doubleStrikeOff),
    Buffer.from([FF]),
  ]);
}

/**
 * PRINTER_PORT → path for fs.writeFile.
 * - unset: \\.\LPT1
 * - starts with "\\" (device path \\.\LPT2 or printer share \\localhost\EpsonLX): used as is
 * - anything else (LPT2, COM1): prefixed with \\.\
 */
export function resolvePrinterPath(configured: string | undefined = process.env.PRINTER_PORT): string {
  const value = configured?.trim();
  if (!value) return "\\\\.\\LPT1";
  if (value.startsWith("\\\\")) return value;
  return `\\\\.\\${value}`;
}

export async function sendToDotMatrixPrinter(payload: Buffer): Promise<void> {
  const printerPath = resolvePrinterPath();

  await fs.promises.writeFile(printerPath, payload);
}
