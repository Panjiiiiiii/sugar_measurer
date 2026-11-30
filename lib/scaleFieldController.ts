// lib/scaleFieldController.ts
//
// Per-field state machine for "read the scale into Bruto / Tara".
// Framework-free so it can be unit tested; useScaleField() wraps it for React.
//
// Rules:
//  - start() aborts any running poll and starts a new one (also used by "Ambil ulang").
//  - markEdited() (operator typed in the field) stops polling; a late result is ignored.
//  - A fallback never replaces a value the operator edited/confirmed or an accepted
//    scale value: onResult then gets keepValue = true.
//  - dispose() on unmount aborts everything; no callbacks afterwards.

import {
  SCALE_FALLBACK_WEIGHT,
  scaleReasonMessage,
  waitForStableWeight,
  type ScaleReason,
  type ScaleReading,
  type WaitOptions,
  type WaitResult,
} from "./scale";

export type ScaleFieldPhase = "idle" | "waiting" | "accepted" | "fallback" | "edited";

export interface ScaleFieldStatus {
  phase: ScaleFieldPhase;
  /** Last live weight seen while waiting (display only, never committed). */
  live: number | null;
  reason: ScaleReason | null;
}

export interface ScaleFieldResult extends WaitResult {
  /** true: do not change the field's value (operator edit / confirmed value wins). */
  keepValue: boolean;
}

export interface ScaleFieldControllerOptions {
  onStatus: (s: ScaleFieldStatus) => void;
  onResult: (r: ScaleFieldResult) => void;
  wait?: (opts: WaitOptions) => Promise<WaitResult>;
  waitOptions?: Omit<WaitOptions, "signal" | "onProgress">;
}

export const IDLE_STATUS: ScaleFieldStatus = { phase: "idle", live: null, reason: null };

/** Warning toast text for a fallback result. `label` e.g. "Berat" or "Tara". */
export function fallbackToastMessage(label: string, r: Pick<ScaleFieldResult, "reason" | "keepValue">): string {
  const why = scaleReasonMessage(r.reason);
  return r.keepValue
    ? `${why}. ${label} yang sudah diisi tidak diubah, mohon periksa manual.`
    : `${why}. ${label} diisi default ${SCALE_FALLBACK_WEIGHT} Kg, mohon periksa/ubah manual.`;
}

export interface ScaleFieldController {
  start(): void;
  cancel(): void;
  markEdited(): void;
  markConfirmed(): void;
  /** Replace the result handler (React: latest closure, set from an effect). */
  setOnResult(fn: (r: ScaleFieldResult) => void): void;
  attach(): void;
  dispose(): void;
  readonly isWaiting: boolean;
}

export function createScaleFieldController(opts: ScaleFieldControllerOptions): ScaleFieldController {
  const wait = opts.wait ?? waitForStableWeight;
  let onResult = opts.onResult;
  let run = 0;
  let ctrl: AbortController | null = null;
  let disposed = false;
  /** The field holds a value we must not replace with the fallback. */
  let trusted = false;

  const status = (s: ScaleFieldStatus) => {
    if (!disposed) opts.onStatus(s);
  };

  const stop = () => {
    run++;
    ctrl?.abort();
    ctrl = null;
  };

  return {
    get isWaiting() {
      return ctrl !== null;
    },
    start() {
      if (disposed) return;
      stop();
      const myRun = run;
      const c = new AbortController();
      ctrl = c;
      status({ phase: "waiting", live: null, reason: null });
      wait({
        ...opts.waitOptions,
        signal: c.signal,
        onProgress: (r: ScaleReading) => {
          if (myRun === run && !disposed) status({ phase: "waiting", live: r.weight, reason: r.reason });
        },
      })
        .catch((): WaitResult => ({ weight: SCALE_FALLBACK_WEIGHT, isFallback: true, reason: "invalid_response" }))
        .then((result) => {
        if (myRun !== run || disposed || c.signal.aborted || result.reason === "aborted") return;
        ctrl = null;
        if (!result.isFallback) {
          trusted = true;
          onResult({ ...result, keepValue: false });
          status({ phase: "accepted", live: result.weight, reason: null });
        } else {
          onResult({ ...result, keepValue: trusted });
          status({ phase: "fallback", live: null, reason: result.reason });
        }
      });
    },
    cancel() {
      const wasWaiting = ctrl !== null;
      stop();
      if (wasWaiting) status(IDLE_STATUS);
    },
    markEdited() {
      trusted = true;
      if (ctrl !== null) {
        stop();
        status({ phase: "edited", live: null, reason: null });
      }
    },
    setOnResult(fn) {
      onResult = fn;
    },
    markConfirmed() {
      trusted = true;
    },
    attach() {
      disposed = false;
    },
    dispose() {
      stop();
      disposed = true;
    },
  };
}
