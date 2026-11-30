"use client";

import React, { useEffect, useRef, useState } from "react";
import { GOOGLE_CLIENT_ID } from "@/components/auth/authClient";

const GSI_SRC = "https://accounts.google.com/gsi/client";

type GsiId = {
  initialize: (config: {
    client_id: string;
    callback: (response: { credential?: string }) => void;
    ux_mode?: "popup" | "redirect";
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
    context?: "signin" | "signup" | "use";
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: {
      type?: "standard" | "icon";
      theme?: "outline" | "filled_blue" | "filled_black";
      size?: "large" | "medium" | "small";
      text?: "signin_with" | "signup_with" | "continue_with" | "signin";
      shape?: "rectangular" | "pill" | "circle" | "square";
      logo_alignment?: "left" | "center";
      width?: number;
      locale?: string;
    }
  ) => void;
};

function getGsi(): GsiId | undefined {
  return (window as unknown as { google?: { accounts?: { id?: GsiId } } }).google?.accounts?.id;
}

let gsiPromise: Promise<GsiId> | null = null;

/** Loads the Google Identity Services script once per page. */
function loadGsi(): Promise<GsiId> {
  const existing = getGsi();
  if (existing) return Promise.resolve(existing);
  if (gsiPromise) return gsiPromise;

  gsiPromise = new Promise<GsiId>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = GSI_SRC;
    script.async = true;
    script.defer = true;
    const fail = () => {
      gsiPromise = null;
      script.remove();
      reject(new Error("Google Identity Services failed to load"));
    };
    script.onload = () => {
      const gsi = getGsi();
      if (gsi) resolve(gsi);
      else fail();
    };
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return gsiPromise;
}

interface GoogleButtonProps {
  /** "signin_with" on the login page, "signup_with" on the register page. */
  text: "signin_with" | "signup_with";
  onCredential: (credential: string) => void;
  /** While true the button is covered and cannot be clicked (request in flight). */
  busy?: boolean;
}

/**
 * Official Google Identity Services button. Renders nothing when
 * NEXT_PUBLIC_GOOGLE_CLIENT_ID is not set, so the rest of the page still works.
 */
export default function GoogleButton({ text, onCredential, busy = false }: GoogleButtonProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const callbackRef = useRef(onCredential);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    callbackRef.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return;
    let cancelled = false;

    loadGsi()
      .then((gsi) => {
        if (cancelled || !containerRef.current) return;
        gsi.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: (response) => {
            if (response.credential) callbackRef.current(response.credential);
          },
          ux_mode: "popup",
          auto_select: false,
          context: text === "signup_with" ? "signup" : "signin",
        });
        const width = Math.min(400, Math.max(200, containerRef.current.offsetWidth || 340));
        containerRef.current.innerHTML = "";
        gsi.renderButton(containerRef.current, {
          type: "standard",
          theme: "outline",
          size: "large",
          text,
          shape: "rectangular",
          logo_alignment: "center",
          width,
          locale: "id",
        });
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [text]);

  if (!GOOGLE_CLIENT_ID) return null;

  return (
    <div className="w-full flex flex-col items-center gap-2">
      <div className={`relative w-full justify-center min-h-[44px] ${status === "error" ? "hidden" : "flex"}`}>
        <div ref={containerRef} className="w-full flex justify-center" />
        {status === "loading" && (
          <div className="absolute inset-0 rounded-xl bg-gray-100 animate-pulse" aria-hidden />
        )}
        {busy && (
          <div
            className="absolute inset-0 rounded-xl bg-white/80 flex items-center justify-center text-[12px] font-semibold text-gray-600 cursor-wait"
            aria-live="polite"
          >
            Memproses akun Google...
          </div>
        )}
      </div>
      {status === "error" && (
        <p className="text-[11px] text-gray-400 text-center">
          Tombol Google tidak dapat dimuat. Periksa koneksi atau gunakan email.
        </p>
      )}
    </div>
  );
}
