import React from "react";

interface AuthCardProps {
  title: string;
  children: React.ReactNode;
}

/** Logo + card with the blue header bar, same look as the login and forgot-password pages. */
export default function AuthCard({ title, children }: AuthCardProps) {
  return (
    <div className="w-full max-w-[440px] px-4 flex flex-col items-center">
      <div className="flex items-center gap-3.5 mb-8">
        <div className="w-[50px] h-[50px] flex-shrink-0">
          <svg viewBox="0 0 100 100" className="w-full h-full">
            <circle cx="50" cy="50" r="48" fill="#00a0e9" />
            <path d="M55 22 L32 54 H48 L41 78 L68 44 H52 L59 22 Z" fill="white" />
          </svg>
        </div>
        <h1 className="text-[25px] font-bold text-gray-900 leading-none font-sans select-none tracking-tight">
          PT Musla Trans Utama
        </h1>
      </div>

      <div className="w-full bg-white rounded-[20px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] border border-gray-100/50 overflow-hidden">
        <div className="bg-[#00a0e9] py-4.5 text-center">
          <h2 className="text-white text-[16px] font-semibold select-none">{title}</h2>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Red error box used across the auth pages. */
export function AuthError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="p-3.5 rounded-xl bg-red-50 border border-red-100 text-red-600 text-xs font-semibold text-center leading-relaxed"
    >
      {message}
    </div>
  );
}

/** Shared class names so every auth form looks the same. */
export const authInputClass =
  "w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-[#00a0e9] focus:ring-1 focus:ring-[#00a0e9] bg-white text-gray-900 text-sm transition-all disabled:bg-gray-50 disabled:text-gray-500";
export const authLabelClass = "text-[13px] font-semibold text-gray-800 text-left";
export const authPrimaryButtonClass =
  "flex-1 py-3 px-4 rounded-xl bg-[#009b4c] hover:bg-[#008741] text-white text-[13px] font-bold transition-all shadow-sm focus:outline-none focus:ring-1 focus:ring-[#009b4c] disabled:opacity-50 disabled:cursor-not-allowed text-center";
export const authSecondaryButtonClass =
  "flex-1 py-3 px-4 rounded-xl border border-gray-100 bg-white hover:bg-gray-50 text-gray-800 text-[13px] font-bold transition-all focus:outline-none focus:ring-1 focus:ring-gray-200 disabled:opacity-50 disabled:cursor-not-allowed text-center";
