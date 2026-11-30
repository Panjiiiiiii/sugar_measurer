# Dot-matrix receipt printing — audit and test report

Branch `test/print-dotmatrix` (from `origin/main` 98efc44) · 2026-11-30
Target: Epson LX-series 9-pin, ESC/P, 80 columns, continuous tractor form, 3-ply carbon/NCR, Windows PC with the Epson driver.

> **Update 2 (approved fixes applied).** Sections 1–7 below are the original audit; where they say FAIL for the items listed here, those are now fixed and covered by normal passing tests (117 tests, 0 `it.fails`).
>
> | Item | Now |
> |---|---|
> | Access | `/api/print` allowed for **operator only** in `middleware.ts`, plus `requireRole(PRINT_ROLES)` in the route (re-reads role and status from the DB). manager/finance/admin → 403. Operator is the only role whose navigation reaches `ReceiptModal` (sidebar → Timbangan → add/antrian/edit). Other roles can open those pages only by typing the URL (the `[role]` route also matches `/admin/...`, `/finance/timbangan/edit/...`); printing from there now returns 403. To allow managers: add `"manager"` to `PRINT_ROLES` and `"/api/print"` to the manager entry in `ROLE_PREFIX_MAP`. |
> | Byte stream | `ESC @`, page length, `ESC x 0` (draft), `ESC P` (10 cpi), `ESC t 0`, `ESC G` (double-strike, whole receipt), `ESC E`/`ESC F` around NETTO and NILAI, then `ESC F`, `ESC H`, `FF`. |
> | Form length | `FORM_LENGTH_IN` in `lib/receipt.ts` (default 11; 5.5 supported); server override `PRINT_FORM_LENGTH_IN=5.5`. 11 in → `ESC C NUL 11`, 5.5 in → `ESC C 33`. On 5.5 in forms one receipt now uses exactly one form. |
> | Dates | The receipt prints the transaction's own date. `GET /api/branch/transaction/[id]` and `GET /api/history/transaction/[id]` now also return `loading_in_date` / `loading_out_date` (DD-MM-YYYY, WIB; additive fields). add: today; antrian: entry date from the API, exit = today unless already saved; edit: both from the API. |
> | Long text | Customer and plate wrap to a second line; anything still too long ends with `~`. Long operator names end with `~` inside the parentheses. |
> | Numbers | Right-aligned to one column; id-ID format (`15.230`, `123.456,78`, `Rp 12.637.500`). |
> | Weight unit | **One unit: kg** for BRUTO, TARA and NETTO, price `/kg`. Current logic (unchanged): the pages compute netto in kuintal = (bruto − tara) / 100 (shown on screen as "Output Netto(kw)"), the price is per kg, and nilai = netto kuintal × 100 × price = netto kg × price. The receipt now shows the same netto in kg (pages pass the exact kg value; the kuintal value × 100 is the fallback), so `NETTO × HARGA = NILAI` can be checked on paper. |
> | Scale fallback | `kg*` after a weight whose last scale read fell back to 5 kg and still holds 5, plus the line `* Berat default: timbangan offline`. |
> | Characters | `“ ” ‘ ’ – — …` and NBSP are converted to ASCII before printing (and in the on-screen preview). |
> | Port | `PRINTER_PORT` starting with `\\` is used as is (`\\localhost\EpsonLX`, `\\.\LPT2`); unset = `\\.\LPT1`. |
>
> Still open: delivery from a cloud-hosted app (out of scope), edit page prints operator `SYSTEM`, and the questions in section 7.

## 1. How printing works today

**Approach (c): raw ESC/P bytes, written by the Next.js server to a local port.** There is no browser printing (no `window.print`, `@media print`, `@page`, `react-to-print`), no PDF, and no QZ Tray / WebUSB / WebSerial.

```
timbangan page (browser)                         Next.js server
  receiptData from form state                      app/api/print/receipt/route.ts
  -> ReceiptModal: formatReceipt() 40-col text  ->   buildEscPosPayload(text)     (lib/dotMatrixPrinter.ts)
     "Cetak Struk" POST /api/print/receipt {text}    fs.writeFile("\\.\LPT1", bytes)
```

**Text mode or graphics?** Neither of the two Windows paths: the bytes **bypass the Windows driver and spooler** and go straight to the port as printer-resident text. That is the best case for an LX: draft 10 cpi text is the fastest mode, every character is a full-strength impact (darkest 3rd copy), and columns are exact because the printer's own font is used. The catch is *where* it runs: `fs.writeFile("\\.\LPT1")` executes on the machine running the Next.js server, so it only works when the server runs on the weighing PC and the printer is reachable as `LPT1` (parallel port, or a USB printer redirected to LPT1). On a cloud deployment (e.g. Vercel) it cannot reach the printer.

Callers: `ReceiptModal` is used by `app/[role]/timbangan/add/page.tsx`, `antrian/[id]/page.tsx` and `edit/[id]/page.tsx`. `app/api/branch/transaction/print-struck/route.ts` returns receipt JSON but nothing calls it. `BuktiTransferReceiptModal` only shows a transfer-proof image (not printing).

### Config values

| Value | Setting | Where |
|---|---|---|
| Characters per line | `RECEIPT_WIDTH = 40` | `lib/receipt.ts:1` |
| Paper width | `PAPER_WIDTH_MM = 241` (9.49 in) — used only for the on-screen preview `maxWidth`; was sent as an ESC/POS command before the fix | `lib/receipt.ts:2`, `components/dashboard/ReceiptModal.tsx:57` |
| Paper height / page length | `PAPER_HEIGHT_MM = 280` (11.02 in; 11 in = 279.4 mm) → `ESC C NUL 11` after the fix | `lib/receipt.ts:3`, `lib/dotMatrixPrinter.ts` |
| Signature space | `SIGNATURE_BLANK_LINES = 5` | `lib/receipt.ts:4` |
| Character table | `ESC t 0` (italic table; only matters for bytes ≥ 0x80, which are stripped) | `lib/dotMatrixPrinter.ts` |
| Port | `PRINTER_PORT` env, default `\\.\LPT1` (any value is prefixed with `\\.\`) | `lib/dotMatrixPrinter.ts` `resolvePrinterPath` |
| Dry run | `PRINT_DRY_RUN=true` returns the text instead of printing | `app/api/print/receipt/route.ts:18` |
| Font, pitch (cpi), draft/NLQ, line spacing, margins, orientation | **not set** — printer panel defaults apply (normally 10 cpi, 1/6 in, draft/NLQ per panel) | — |
| Copies | **not set** — one pass; correct for 3-ply (the carbon makes the copies) | — |
| Printer name | none (port only) | — |
| Receipt length | 26 lines (fixed) | `formatReceipt` |

### Printed fields and their source

| Field | Printed as | Source |
|---|---|---|
| Header | `UD. FADJAR`, address, `BUKTI PENIMBANGAN/NOTA PEMBAYARAN` | hard-coded in `formatReceipt` |
| Customer | upper-case, cut to fit | owner name / form `customer` |
| No. urut, kode, no. rec | always `-` | never passed by any page |
| Material | `TEBU` | default |
| No. polisi | upper-case | truck plate / form |
| Masuk / Keluar | `DD-MM-YYYY HH:MM` | time from form; **date is always today** (browser clock), pages never pass the transaction date |
| Bruto, Tara | raw form string + ` kg` (e.g. `15230 kg`, `123456.78 kg`) | form inputs (scale or manual; scale fallback = 5) |
| Netto | `kw` (kuintal), `toFixed(2)` → `101.10 kw` | computed in page |
| Harga | `Rp. 1.250/kg` (id-ID) | form `harga` |
| Nilai | `Rp. 12.637.500` (Intl IDR, `Rp`+NBSP stripped) | computed in page |
| Operator | name; edit page prints `SYSTEM` | `authUserName` / hard-coded |

## 2. What was built (no printer needed)

- `lib/printTest/escpSimulator.ts` — a small Epson 9-pin ESC/P interpreter: page length, LF/FF/CR, wrap at 80 columns, bold/double-strike, pitch; flags stray control codes, unknown or ESC/P2-only commands, non-ASCII bytes; annotated hex dump. Two profiles for unknown `ESC (` commands: `lx-9pin` (bytes print as data) and `esc-p2` (declared parameter bytes are swallowed).
- `lib/printTest/mockCases.ts` — normal, long text, large numbers/decimals, zero, negative, scale fallback 5, missing fields, non-ASCII, and an 80-line multi-page text. Values are built with a copy of the page's own `receiptData` logic.
- `lib/printTest/calibration.ts` — the physical test page (section 6).
- `tests/print/*.test.ts` — vitest, 68 tests.
- `scripts/print-test/render.ts` (`npm run print:render`) — writes `print-test-output/`: `.bin` streams, `.hex.txt` annotated dumps, `.paper.txt` simulated paper, and `.pdf` / `.png` previews on 241×280 mm, 9.5×11 in and 9.5×5.5 in forms (headless Edge via playwright-core). Output is git-ignored; rerun to regenerate.
- `app/[role]/timbangan/print-test` — preview page, `ENABLE_PRINT_TEST=true` required (404 otherwise), same middleware auth as other role pages. Shows the production template, the simulated paper, issues, byte dump and `.bin` downloads. It has no print button.

## 3. Results

`it.fails` tests state the desired behaviour of a KNOWN DEFECT and are counted as FAIL below.

| # | Check | Result | Reason |
|---|---|---|---|
| 1 | Print button can reach the API | **FAIL** | `/api/print` is in no role's `ROLE_PREFIX_MAP` / `SHARED_API` → every role gets **403 Forbidden** (verified at runtime with an operator token). Printing cannot work at all today. |
| 2 | Byte stream: printer init `ESC @` | PASS | first two bytes |
| 3 | Byte stream: no ESC/POS commands | **FAIL → fixed** | `GS ( W` (print width) and `GS V 1` (paper **cut**) are thermal-printer ESC/POS. On the LX: `(W` + junk printed on line 1, a BEL **beep**, and a stray **`V` at the top of the next form** (see `normal.BEFORE-FIX.9.5x11in.png`). |
| 4 | Byte stream: valid page length | **FAIL → fixed** | `ESC ( C` was missing the `nH` byte and used a non-ESC/P unit (0.125 mm). An ESC/P2-style parser reads it as a **49,154-byte** command: the receipt **and the next jobs are swallowed** (blank form). `ESC ( C` is not in the 9-pin set anyway. Now `ESC C NUL 11`. |
| 5 | Form feed at the end, next form starts at top-of-form | **FAIL → fixed** | the trailing `GS V 1` printed after the FF. Now PASS. |
| 6 | No stray control codes / non-ASCII bytes in the stream (all 8 cases) | **FAIL → fixed** | 10 issues per receipt before; 0 after. |
| 7 | Encoding: 7-bit ASCII only on the wire | PASS | `sanitizeForPrinter` strips everything outside `\t\n\r` 0x20–0x7E; accents transliterate (Ö→O). |
| 8 | Unsupported characters in the template output | PASS (with loss) | Found in the non-ASCII case: `Ö “ ” — ’` and emoji. All removed before printing, but curly quotes / dashes are **dropped**, not converted (`“Tebu” — CV` → `Tebu  CV`). The on-screen preview still shows them. |
| 9 | No line exceeds characters-per-line | PASS | every line ≤ 40; 40 ≤ 80 columns at 10 cpi; no printer wrap in any case. |
| 10 | Columns aligned (fixed-width) | PASS / **FAIL** | label colons align (PASS); weight numbers are left-aligned so units digits do not line up (`15230 kg` / `5120 kg`) (FAIL). |
| 11 | Long text never clipped silently | **FAIL** | customer, plate and operator are cut at the line end without any marker; the long plate loses half its text. |
| 12 | Number formatting correct and stable | PASS / **FAIL** | money uses id-ID (`Rp. 12.637.500`) PASS; weights do not (`15230`, `123456.78`, `101.10`) — mixed decimal conventions on one receipt; bruto/tara in **kg**, netto in **kw** under a price **/kg**. Large numbers (Rp 15.432.035.000) fit. Zero/negative/missing print no NaN; negative bruto prints as `-100 kg`. |
| 13 | Scale fallback value 5 identifiable | **FAIL** | prints as a normal `5 kg`. |
| 14 | Date in WIB | PASS | `DD-MM-YYYY` from the browser clock; correct across midnight when the browser is in WIB. |
| 15 | Date of the transaction | **FAIL** | today's date is printed even for an antrian/edit re-print of an older transaction. |
| 16 | Page fit | PASS | 26 lines: fits a 66-line (11 in) and a 33-line (5.5 in) form. 80-line text spills to a second form and the FF ends at top-of-form. |
| 17 | Page length matches the paper | PASS for 9.5×11 / **FAIL for 9.5×5.5** | stream sets 11 in; on 5.5 in forms every receipt feeds one **blank form** (`*.9.5x5.5in.png`). |
| 18 | 10 cpi / draft selected explicitly | **FAIL** | depends on panel settings; NLQ on the panel = slower, and 12 cpi on the panel = narrower receipt. |
| 19 | Bold / double-strike for 3-ply | **FAIL** | none used. |
| 20 | Backgrounds, grey fills, thin lines, images, non-printer fonts | N/A (PASS) | raw text only; separators are `-` characters. The browser preview is screen-only. |
| 21 | Content cut off at the paper edge | PASS (model) | 40 columns = 4.0 in of the 8.0 in printable width. |
| 22 | Transport reaches the printer | **CANNOT VERIFY WITHOUT PRINTER** | depends on where the server runs and whether `\\.\LPT1` exists (see section 8). |
| 23 | Exact LX reaction to the old malformed bytes | **CANNOT VERIFY WITHOUT PRINTER** | both modelled outcomes are wrong (garbage + `V`, or swallowed receipt); the fix removes them. |
| 24 | Darkness of copy 3, line spacing on paper, top-of-form position | **CANNOT VERIFY WITHOUT PRINTER** | use the calibration page. |

Tests: **68 passed** (59 normal + 9 `it.fails` known defects). Before the fix: **16 failed** (all byte-stream tests).

## 4. Verdict

**Not ready.** Even with the byte-stream fix, **printing cannot work today** because the API is blocked by the middleware for every role, and the server-side `\\.\LPT1` write only works if the app's server runs on the weighing PC with the printer on LPT1. The receipt text itself is sound for an 80-column 9-pin printer (narrow, ASCII, 26 lines), so once delivery works it will likely print legibly.

Top risks, ranked:
1. `/api/print` returns 403 for every role → nothing prints.
2. Delivery: the server writes to its own `LPT1`. If the app is hosted in the cloud, the printer is unreachable; a USB LX is not `LPT1` unless redirected; `PRINTER_PORT` cannot point to a shared printer (`\\PC\EpsonLX`) because `\\.\` is always prepended.
3. (Fixed) ESC/POS bytes and the malformed page-length command → garbage, beeps, stray `V` or a swallowed receipt.
4. Faint 3rd copy: no double-strike/bold, and quality depends on panel settings.
5. Wrong form length if the forms are 9.5×5.5 in (blank form per receipt).
6. Content: wrong date on re-prints, silent truncation, mixed kg/kw and number formats, scale fallback not marked, edit page prints `SYSTEM`.

## 5. Fixes

### Applied (safe, minimal)
- `lib/dotMatrixPrinter.ts`: removed the ESC/POS `GS ( W` and `GS V 1` commands; replaced the malformed `ESC ( C` with `ESC C NUL n` (n = `PAPER_HEIGHT_MM` rounded to whole inches = 11). The receipt text and everything else are unchanged.

### Recommended (need your approval)
1. **Access:** add `/api/print` to the roles that use the timbangan pages (`operator`, and `manager` if managers print), or move printing to the client (option 3 below), which makes the route unnecessary.
2. **Explicit printer state** at the start of each job: `ESC x 0` (draft), `ESC P` (10 cpi), `ESC 2` (1/6 in), `ESC t 1` (PC437 table).
3. **3-ply darkness:** wrap the receipt in `ESC G … ESC H` (double-strike), and `ESC E … ESC F` (bold) for NETTO and NILAI. Double-strike costs about one extra pass per line (a few seconds for 26 lines).
4. **Form length:** make it a setting (lines per form) and send `ESC C n` (lines), so 9.5×5.5 (33) and 9.5×11 (66) both work; set `PAPER_HEIGHT_MM` to 279.4 if it stays in mm.
5. **Content:** pass the transaction date (`tglMasuk`, `tglKeluar`) from antrian/edit; mark truncated text with `~` or wrap long names onto a second line; right-align numbers; format weights with id-ID (`15.230 kg`, `101,10 kw`) and decide kg vs kw; print `*MANUAL` next to a fallback weight; use the real operator on the edit page; transliterate `“ ” ‘ ’ — –` to `" ' -` in `sanitizeForPrinter`; preview the sanitized text in `ReceiptModal`.
6. **Port:** let `PRINTER_PORT` accept a UNC printer share (`\\localhost\EpsonLX`) as-is, so a USB LX shared in Windows can be used without LPT1 redirection (Windows passes a raw write to a printer share through the spooler as RAW).

### Options for the delivery path

| | (1) Browser print + CSS | (2) Plain text, 80 col / 10 cpi draft | (3) Raw ESC/P via local bridge (QZ Tray or small local agent) |
|---|---|---|---|
| How | `window.print`, `@page`, monospace font, Windows Epson driver | Same text as today, printed as text through a Generic/Text-Only or Epson queue | Browser sends the bytes this repo already builds to a program on the weighing PC, which writes them RAW to the Epson queue |
| What the LX receives | **graphics** (the driver rasterizes the page) | text | text + ESC/P |
| Speed | slowest (graphics passes) | fast | fastest (draft text) |
| 3rd copy darkness | weakest (single-pass dots, no double-strike control) | good | best (double-strike/bold available) |
| Alignment | depends on driver margins, browser scale, headers/footers; drifts | good, but no control over form length/TOF | exact: page length, FF, columns under your control |
| Works with a cloud-hosted app | yes | awkward (needs a manual print step) | yes (bridge runs on the PC) |
| Effort | low code, high tuning on every PC | low code, manual workflow | medium: install QZ Tray (its free mode asks the operator to allow the site; silent printing needs a signing certificate — check qz.io) or write a ~50-line local agent; reuse `formatReceipt` + `buildEscPosPayload` on the client |

**Recommendation for a small weighing office: (3).** Keep the current text template and the fixed ESC/P stream, and deliver it through a local bridge on the weighing PC to the Windows Epson queue as RAW. It gives the fastest printing, the darkest 3rd copy and exact form positioning, and it works whether the app runs locally or in the cloud. If the Next.js server is *always* run on the weighing PC, the existing server route plus recommendations 1 and 6 is a smaller step. Not implemented pending your decision.

## 6. Physical test checklist (Epson LX, 3-ply)

Files: run `npm run print:render`, then use `print-test-output/calibration-11in.bin` (9.5×11 in forms) or `calibration-5.5in.bin` (9.5×5.5 in). Also available from `/operator/timbangan/print-test` with `ENABLE_PRINT_TEST=true`.

**A. Windows setup**
1. Install the Epson driver for your exact model (e.g. "EPSON LX-310 ESC/P" or "LX-300+II ESC/P") from Epson's support site or Windows Update. Print a Windows test page to confirm the queue works.
2. Share the printer (Printer properties → Sharing → share name `EpsonLX`). This allows raw printing to `\\localhost\EpsonLX`.
3. Paper size (used by Windows/driver printing; raw jobs use the size set in the stream): Start → "Print management" or Devices and Printers → select the printer → **Print server properties** → *Create a new form* → name `Form 9.5x11`, width 24.13 cm, height 27.94 cm (or 13.97 cm for 9.5×5.5), margins 0 → Save. Then Printing Preferences → Advanced → Paper size = that form, **Paper source = Tractor**.
4. Printing Preferences → **Print quality = Draft** (or 120×72 / "Draft" in Graphics → Print Quality). On the panel/default-setting mode, select **Draft** and **10 cpi** as defaults.
5. In the printer's **Default Setting mode** (see the manual for the button combination): page length for tractor = your form (11 in or 5.5 in), **skip over perforation = Off** (the stream handles it), **auto tear-off = On** if you tear at the tear bar, character table = PC437.

**B. Paper and printer**
1. Load the 3-ply continuous form on the push tractor with the holes on both sprockets; lock the tractors so the paper is taut, not bowed.
2. **Paper thickness lever:** move it to the multi-part position for 3-part forms given in your model's manual (on LX models typically 1–2 positions above single-sheet). Faint 3rd copy → one position thinner. Smudging, ribbon snagging or the paper tearing → one position thicker.
3. Set **top-of-form**: feed a form to the loading position, then use the micro-adjust (hold Pause + LF/FF) so the first print line sits where you want line 1 on the form; this position is remembered.
4. Use a fresh ribbon for the test; an old ribbon is the most common cause of a faint 3rd copy.

**C. Print the calibration page (raw, nothing else in between)**
- Parallel port: `copy /b calibration-11in.bin LPT1`
- Shared USB printer: `copy /b calibration-11in.bin \\localhost\EpsonLX`

Do **not** open the `.bin` in Notepad or print it from a browser; that would print the bytes as text or graphics.

**D. Print a real receipt from the app (after the access fix)**
- With raw delivery, browser print settings are irrelevant. If you ever test option (1), use: scale 100 %, margins None, headers and footers Off, background graphics Off, paper = the custom form.

**E. How to read the result (check copy 3 first, it is the faintest)**

| Symptom on paper | Meaning | Adjust |
|---|---|---|
| Ruler shows fewer than 80 digits per line at 10 cpi, or the box's right `|` is missing | printable width or pitch differs | panel pitch to 10 cpi; check the tractor position; keep `RECEIPT_WIDTH ≤ 80` |
| 12 cpi ruler shorter than 96 digits | 12 cpi not available or a different typeface | use 10 cpi only |
| `L66 LAST LINE` not just above the perforation, or page 2's first line not at the same place as page 1's | page length ≠ form length | set the form length on the panel and in the stream (`PAPER_HEIGHT_MM` / lines per form); re-set top-of-form |
| Every receipt is followed by a blank form | form is 5.5 in but the page length is 11 in | use 33 lines (`ESC C 33`) |
| Lines too close or far apart | line spacing not 1/6 in | panel default spacing; recommended `ESC 2` in the stream |
| Odd characters in the ASCII line (e.g. `#` → `£`, `\` → `¥`) | international character set ≠ USA | panel: international set USA, table PC437 |
| Copy 3 hard to read in NORMAL but fine in DOUBLE / BOLD | impact too light for 3-ply | thickness lever one step thinner, new ribbon, then apply recommendation 3 |
| Columns shifted to the right on all lines | left tractor position / left margin | move the left tractor; optionally `ESC l n` |
| Text starts on a sprocket hole or the tear-off strip | form not aligned to the tractors | reload the paper; set left margin |

## 7. Questions only the real setup can answer
1. Exact printer model (LX-310, LX-300+II, LX-350…) and its firmware emulation setting (ESC/P vs IBM).
2. Interface: parallel (LPT1), USB, or network? Is it shared in Windows, and under what name?
3. Where does the Next.js server run in production: on the weighing PC, a local server, or the cloud (Vercel)? This decides between fixing the server route and a local bridge.
4. Form size: 9.5×11 in or 9.5×5.5 in? Is it pre-printed (so fields must land on fixed positions)?
5. Which roles print receipts (operator only, or manager too)?
6. Is the uncommitted dot-matrix work in `git stash@{0}` (`lib/dotMatrix/*`, `DotMatrixPrintModal`) the intended replacement for this implementation?
7. Should NETTO really be in kuintal (kw) while the price is per kg?
