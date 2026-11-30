/**
 * Minimal Epson ESC/P (9-pin, LX series) interpreter for testing byte
 * streams WITHOUT a printer. It is a model, not the firmware: it covers the
 * commands this project uses or should use, and flags everything else.
 *
 * Assumptions (stated so the report can be checked on the real printer):
 * - Printable width 8.0 in (80 columns at 10 cpi) — LX narrow carriage.
 * - Vertical motion in 1/216 in units; default line spacing 1/6 in (36/216).
 * - Default page length 11 in (66 lines) unless ESC C sets it.
 * - Text past the right margin wraps to the next line (Epson default).
 * - Unused control codes (e.g. GS 0x1D) are ignored by the printer, and the
 *   bytes that follow them print as ordinary characters.
 * - `profile: "lx-9pin"`: ESC ( <x> (ESC/P2 extended commands) are not in the
 *   9-pin command set; ESC and the next byte are dropped and the parameter
 *   bytes print as data. `profile: "esc-p2"` instead consumes the declared
 *   parameter length, as a 24-pin ESC/P2 printer would.
 */

export type TokenKind = "text" | "control" | "command" | "stray" | "unknown" | "high";

export interface Token {
  offset: number;
  bytes: number[];
  kind: TokenKind;
  meaning: string;
  issue?: string;
}

export interface Segment {
  text: string;
  cpi: number;
  bold: boolean;
  doubleStrike: boolean;
}

export interface Line {
  /** Vertical position from top of form, in 1/216 inch. */
  y: number;
  segments: Segment[];
}

export interface Page {
  lines: Line[];
}

export interface SimOptions {
  profile?: "lx-9pin" | "esc-p2";
  printableWidthIn?: number;
  defaultPageLengthIn?: number;
}

export interface SimResult {
  tokens: Token[];
  pages: Page[];
  issues: string[];
  beeps: number;
  pageLengthUnits: number;
  autoPageBreaks: number;
  wrappedLines: number;
  /** True when the last thing done was a form feed and nothing printed after it. */
  endsAtTopOfForm: boolean;
  /** Bytes an ESC/P2 printer would still be waiting for (swallowed command). */
  pendingSwallow: number;
}

const ESC = 0x1b;
const UNITS_PER_INCH = 216;

const hex = (b: number) => b.toString(16).padStart(2, "0").toUpperCase();
const printable = (b: number) => b >= 0x20 && b <= 0x7e;

/** Plain text of a line (segments concatenated). */
export function lineText(line: Line): string {
  return line.segments.map((s) => s.text).join("");
}

/** Plain text pages, one string per printed line (blank lines kept by position). */
export function pagesAsText(result: SimResult): string[][] {
  return result.pages.map((page) => {
    const spacing = 36;
    const out: string[] = [];
    for (const line of page.lines) {
      const row = Math.round(line.y / spacing);
      while (out.length < row) out.push("");
      out[row] = (out[row] ?? "") + lineText(line);
    }
    return out;
  });
}

export function simulateEscP(input: Uint8Array, options: SimOptions = {}): SimResult {
  const profile = options.profile ?? "lx-9pin";
  const printableWidthIn = options.printableWidthIn ?? 8.0;
  const tokens: Token[] = [];
  const issues: string[] = [];

  let pageLengthUnits = Math.round((options.defaultPageLengthIn ?? 11) * UNITS_PER_INCH);
  let lineSpacing = 36;
  let cpi = 10;
  let condensed = false;
  let bold = false;
  let doubleStrike = false;
  let doubleWidth = false;
  let leftMarginCols = 0;

  const pages: Page[] = [{ lines: [] }];
  let y = 0;
  let x = 0; // inches from left edge of printable area
  let current: Line | null = null;
  let printedSinceFormFeed = false;
  let lastWasFormFeed = false;
  let beeps = 0;
  let autoPageBreaks = 0;
  let wrappedLines = 0;
  let pendingSwallow = 0;

  const effectiveCpi = () => (condensed ? (cpi === 10 ? 17.14 : cpi === 12 ? 20 : cpi) : cpi);
  const charWidth = () => (1 / effectiveCpi()) * (doubleWidth ? 2 : 1);
  const page = () => pages[pages.length - 1];

  const newPage = () => {
    pages.push({ lines: [] });
    y = 0;
    current = null;
  };

  const lineFeed = (units = lineSpacing) => {
    current = null;
    y += units;
    if (y >= pageLengthUnits) {
      // No skip-perforation set: printing simply continues on the next form.
      autoPageBreaks++;
      newPage();
      y = 0;
    }
  };

  const putChar = (ch: string) => {
    const w = charWidth();
    if (x + w > printableWidthIn + 1e-6) {
      wrappedLines++;
      x = 0;
      lineFeed();
    }
    if (!current) {
      current = { y, segments: [] };
      page().lines.push(current);
      if (x > 0) current.segments.push({ text: " ".repeat(Math.round(x * cpi)), cpi, bold: false, doubleStrike: false });
    }
    const seg = current.segments[current.segments.length - 1];
    const cpiNow = Math.round(effectiveCpi() * 100) / 100;
    if (seg && seg.cpi === cpiNow && seg.bold === bold && seg.doubleStrike === doubleStrike) {
      seg.text += ch;
    } else {
      current.segments.push({ text: ch, cpi: cpiNow, bold, doubleStrike });
    }
    x += w;
    printedSinceFormFeed = true;
    lastWasFormFeed = false;
  };

  let i = 0;
  let textStart = -1;
  let textBytes: number[] = [];
  const flushText = () => {
    if (textBytes.length) {
      tokens.push({
        offset: textStart,
        bytes: textBytes,
        kind: "text",
        meaning: JSON.stringify(String.fromCharCode(...textBytes)),
      });
      textBytes = [];
      textStart = -1;
    }
  };
  const push = (t: Token) => {
    flushText();
    tokens.push(t);
    if (t.issue) issues.push(`@${t.offset} ${t.issue}`);
  };

  while (i < input.length) {
    const b = input[i];

    if (pendingSwallow > 0) {
      const n = Math.min(pendingSwallow, input.length - i);
      push({ offset: i, bytes: Array.from(input.slice(i, i + n)), kind: "unknown", meaning: `${n} byte(s) swallowed as command parameters` });
      pendingSwallow -= n;
      i += n;
      continue;
    }

    if (printable(b)) {
      if (textStart < 0) textStart = i;
      textBytes.push(b);
      putChar(String.fromCharCode(b));
      i++;
      continue;
    }

    if (b >= 0x80) {
      push({ offset: i, bytes: [b], kind: "high", meaning: `byte 0x${hex(b)} printed from the selected character table`, issue: `non-ASCII byte 0x${hex(b)} prints a table-dependent glyph` });
      putChar("�");
      i++;
      continue;
    }

    if (b !== ESC) {
      switch (b) {
        case 0x0d:
          push({ offset: i, bytes: [b], kind: "control", meaning: "CR carriage return" });
          x = 0;
          current = null;
          break;
        case 0x0a:
          push({ offset: i, bytes: [b], kind: "control", meaning: "LF line feed" });
          x = 0;
          lineFeed();
          break;
        case 0x0c:
          push({ offset: i, bytes: [b], kind: "control", meaning: "FF form feed -> next top-of-form" });
          x = 0;
          newPage();
          printedSinceFormFeed = false;
          lastWasFormFeed = true;
          break;
        case 0x0b:
          push({ offset: i, bytes: [b], kind: "control", meaning: "VT vertical tab (no tabs set: acts as LF)" });
          x = 0;
          lineFeed();
          break;
        case 0x09:
          push({ offset: i, bytes: [b], kind: "control", meaning: "HT horizontal tab (8 columns)" });
          x = Math.min(printableWidthIn, (Math.floor(x * cpi / 8) + 1) * 8 / cpi);
          break;
        case 0x0f:
          push({ offset: i, bytes: [b], kind: "control", meaning: "SI condensed on" });
          condensed = true;
          break;
        case 0x12:
          push({ offset: i, bytes: [b], kind: "control", meaning: "DC2 condensed off" });
          condensed = false;
          break;
        case 0x0e:
          push({ offset: i, bytes: [b], kind: "control", meaning: "SO double width (one line)" });
          doubleWidth = true;
          break;
        case 0x14:
          push({ offset: i, bytes: [b], kind: "control", meaning: "DC4 double width off" });
          doubleWidth = false;
          break;
        case 0x07:
          push({ offset: i, bytes: [b], kind: "stray", meaning: "BEL beeper", issue: "BEL 0x07 makes the printer beep" });
          beeps++;
          break;
        case 0x00:
          push({ offset: i, bytes: [b], kind: "stray", meaning: "NUL ignored", issue: "stray NUL" });
          break;
        default:
          push({
            offset: i,
            bytes: [b],
            kind: "stray",
            meaning: `control 0x${hex(b)} not used by ESC/P (ignored)`,
            issue: `stray control code 0x${hex(b)}${b === 0x1d ? " (GS = ESC/POS thermal-printer prefix, not ESC/P)" : ""}`,
          });
      }
      i++;
      continue;
    }

    // ESC sequences
    const c = input[i + 1];
    const p1 = input[i + 2];
    const take = (n: number) => Array.from(input.slice(i, i + n));
    const cmd = (n: number, meaning: string, issue?: string) => {
      push({ offset: i, bytes: take(n), kind: "command", meaning, issue });
      i += n;
    };

    if (c === undefined) {
      push({ offset: i, bytes: [b], kind: "unknown", meaning: "ESC at end of stream", issue: "dangling ESC at end of stream" });
      i++;
      continue;
    }

    switch (c) {
      case 0x40:
        cmd(2, "ESC @ initialize printer");
        pageLengthUnits = Math.round((options.defaultPageLengthIn ?? 11) * UNITS_PER_INCH);
        lineSpacing = 36;
        cpi = 10;
        condensed = bold = doubleStrike = doubleWidth = false;
        leftMarginCols = 0;
        break;
      case 0x43: // ESC C
        if (p1 === 0) {
          const inches = input[i + 3];
          const bad = !(inches >= 1 && inches <= 22);
          cmd(4, `ESC C NUL ${inches} page length ${inches} in`, bad ? `page length ${inches} in outside 1-22` : undefined);
          if (!bad) pageLengthUnits = inches * UNITS_PER_INCH;
        } else {
          const bad = !(p1 >= 1 && p1 <= 127);
          cmd(3, `ESC C ${p1} page length ${p1} lines`, bad ? `page length ${p1} lines outside 1-127` : undefined);
          if (!bad) pageLengthUnits = p1 * lineSpacing;
        }
        y = 0; // setting page length makes the current position top-of-form
        break;
      case 0x4e:
        cmd(3, `ESC N ${p1} skip-over-perforation ${p1} lines`);
        break;
      case 0x4f:
        cmd(2, "ESC O cancel skip-over-perforation");
        break;
      case 0x74:
        cmd(3, `ESC t ${p1} character table ${p1 === 0 ? "italic" : p1 === 1 ? "PC437 graphics" : p1}`);
        break;
      case 0x45: cmd(2, "ESC E bold on"); bold = true; break;
      case 0x46: cmd(2, "ESC F bold off"); bold = false; break;
      case 0x47: cmd(2, "ESC G double-strike on"); doubleStrike = true; break;
      case 0x48: cmd(2, "ESC H double-strike off"); doubleStrike = false; break;
      case 0x78: cmd(3, `ESC x ${p1} ${p1 ? "NLQ" : "draft"} quality`); break;
      case 0x50: cmd(2, "ESC P 10 cpi (pica)"); cpi = 10; break;
      case 0x4d: cmd(2, "ESC M 12 cpi (elite)"); cpi = 12; break;
      case 0x67: cmd(2, "ESC g 15 cpi"); cpi = 15; break;
      case 0x30: cmd(2, "ESC 0 line spacing 1/8 in"); lineSpacing = 27; break;
      case 0x32: cmd(2, "ESC 2 line spacing 1/6 in"); lineSpacing = 36; break;
      case 0x31: cmd(2, "ESC 1 line spacing 7/72 in"); lineSpacing = 21; break;
      case 0x33: cmd(3, `ESC 3 ${p1} line spacing ${p1}/216 in`); lineSpacing = p1; break;
      case 0x41: cmd(3, `ESC A ${p1} line spacing ${p1}/72 in`); lineSpacing = p1 * 3; break;
      case 0x4a:
        cmd(3, `ESC J ${p1} feed ${p1}/216 in`);
        x = 0;
        lineFeed(p1);
        break;
      case 0x6c: cmd(3, `ESC l ${p1} left margin ${p1} columns`); leftMarginCols = p1; void leftMarginCols; break;
      case 0x51: cmd(3, `ESC Q ${p1} right margin ${p1} columns`); break;
      case 0x57: cmd(3, `ESC W ${p1} double width ${p1 & 1 ? "on" : "off"}`); doubleWidth = (p1 & 1) === 1; break;
      case 0x2d: cmd(3, `ESC - ${p1} underline ${p1 & 1 ? "on" : "off"}`); break;
      case 0x34: cmd(2, "ESC 4 italic on"); break;
      case 0x35: cmd(2, "ESC 5 italic off"); break;
      case 0x21: cmd(3, `ESC ! ${p1} master select`); bold = (p1 & 8) !== 0; doubleStrike = (p1 & 16) !== 0; condensed = (p1 & 4) !== 0; cpi = p1 & 1 ? 12 : 10; break;
      case 0x6b: cmd(3, `ESC k ${p1} typeface`); break;
      case 0x55: cmd(3, `ESC U ${p1} unidirectional ${p1 & 1 ? "on" : "off"}`); break;
      case 0x28: {
        // ESC ( x nL nH data... : ESC/P2 extended command.
        const sub = input[i + 2];
        const nL = input[i + 3] ?? 0;
        const nH = input[i + 4] ?? 0;
        const declared = nL + nH * 256;
        const name = `ESC ( ${sub !== undefined ? String.fromCharCode(sub) : "?"}`;
        if (profile === "esc-p2") {
          const available = Math.max(0, input.length - (i + 5));
          const consumed = Math.min(declared, available);
          push({
            offset: i,
            bytes: take(5 + consumed),
            kind: "command",
            meaning: `${name} nL=${nL} nH=${nH}: ESC/P2 reads ${declared} parameter byte(s)`,
            issue: declared > 4 ? `${name} declares ${declared} parameter bytes: an ESC/P2 printer swallows the following data` : undefined,
          });
          i += 5 + consumed;
          pendingSwallow = declared - consumed;
        } else {
          push({
            offset: i,
            bytes: take(2),
            kind: "unknown",
            meaning: `${name}: ESC/P2 extended command, not in the 9-pin ESC/P set`,
            issue: `${name} is not a 9-pin ESC/P command; its parameter bytes print as data or control codes`,
          });
          i += 2;
        }
        break;
      }
      default:
        push({
          offset: i,
          bytes: take(2),
          kind: "unknown",
          meaning: `ESC 0x${hex(c)} unknown`,
          issue: `unknown ESC sequence ESC 0x${hex(c)}`,
        });
        i += 2;
    }
  }
  flushText();

  // A trailing empty page created by the final FF is the "next form", not output.
  const endsAtTopOfForm = lastWasFormFeed && !printedSinceFormFeed;
  if (pages.length > 1 && page().lines.length === 0) pages.pop();

  if (pendingSwallow > 0) {
    issues.push(`stream ended while the printer still expects ${pendingSwallow} parameter byte(s): the NEXT print job would be swallowed`);
  }

  return {
    tokens,
    pages,
    issues,
    beeps,
    pageLengthUnits,
    autoPageBreaks,
    wrappedLines,
    endsAtTopOfForm,
    pendingSwallow,
  };
}

/** Human-readable annotated hex dump of a byte stream. */
export function annotatedDump(input: Uint8Array, options: SimOptions = {}): string {
  const { tokens, issues } = simulateEscP(input, options);
  const rows = tokens.map((t) => {
    const bytes = t.bytes.length > 24 ? `${t.bytes.slice(0, 24).map(hex).join(" ")} ...(+${t.bytes.length - 24})` : t.bytes.map(hex).join(" ");
    const flag = t.issue ? `  !! ${t.issue}` : "";
    return `${String(t.offset).padStart(6, "0")}  ${t.kind.padEnd(7)}  ${bytes.padEnd(40)}  ${t.meaning}${flag}`;
  });
  return [
    `# ${input.length} bytes, profile ${options.profile ?? "lx-9pin"}`,
    "# offset  kind     bytes                                     meaning",
    ...rows,
    "",
    `# issues (${issues.length})`,
    ...issues.map((s) => `- ${s}`),
    "",
  ].join("\n");
}
