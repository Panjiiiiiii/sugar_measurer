"use client";

import { scaleReasonMessage } from "@/lib/scale";
import type { ScaleFieldStatus } from "@/lib/scaleFieldController";

const fmt = (n: number) => n.toLocaleString("id-ID");

/** Small, non-blocking status line under a Bruto/Tara field. */
export function ScaleStatus({ status, onRetry }: { status: ScaleFieldStatus; onRetry: () => void }) {
  if (status.phase === "idle") return null;

  let text: string;
  let tone = "text-gray-500";
  if (status.phase === "waiting") {
    text = "Menunggu timbangan stabil...";
    if (status.live !== null) text += ` Terbaca ${fmt(status.live)} kg`;
    if (status.reason && status.reason !== "not_stable") text += ` (${scaleReasonMessage(status.reason)})`;
  } else if (status.phase === "accepted") {
    text = `${scaleReasonMessage(null)}.`;
    tone = "text-emerald-600";
  } else if (status.phase === "edited") {
    text = "Diisi manual.";
  } else {
    text = `${scaleReasonMessage(status.reason)}. Isi/periksa manual.`;
    tone = "text-amber-600";
  }

  return (
    <div className={`flex items-center gap-2 text-[11px] leading-tight ${tone}`} role="status" aria-live="polite">
      <span>{text}</span>
      {status.phase !== "waiting" && status.phase !== "accepted" && (
        <button type="button" onClick={onRetry} className="font-bold text-[#00A3FF] hover:underline shrink-0">
          Ambil ulang
        </button>
      )}
    </div>
  );
}
