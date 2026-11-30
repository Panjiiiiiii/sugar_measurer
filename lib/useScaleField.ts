"use client";

import { useEffect, useState } from "react";
import { createScaleFieldController, IDLE_STATUS, type ScaleFieldResult, type ScaleFieldStatus } from "./scaleFieldController";

/**
 * React wrapper around createScaleFieldController(): one instance per field
 * (Bruto, Tara). Polling stops automatically on unmount.
 */
export function useScaleField(onResult: (r: ScaleFieldResult) => void) {
  const [status, setStatus] = useState<ScaleFieldStatus>(IDLE_STATUS);
  const [controller] = useState(() => createScaleFieldController({ onStatus: setStatus, onResult: () => {} }));

  // Keep the latest handler (it closes over the page's current state setters).
  useEffect(() => {
    controller.setOnResult(onResult);
  });
  useEffect(() => {
    controller.attach();
    return () => controller.dispose();
  }, [controller]);

  return {
    status,
    isWaiting: status.phase === "waiting",
    start: controller.start,
    cancel: controller.cancel,
    markEdited: controller.markEdited,
    markConfirmed: controller.markConfirmed,
  };
}
