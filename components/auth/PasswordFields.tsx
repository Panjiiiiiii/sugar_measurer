"use client";

import React, { useId, useState } from "react";
import { Eye, EyeSlash } from "@phosphor-icons/react";

/** Same rules as passwordSchema in lib/auth/validation.ts. */
export const PASSWORD_RULES: { label: string; test: (v: string) => boolean }[] = [
  { label: "Minimal 8 karakter", test: (v) => v.length >= 8 },
  { label: "Mengandung angka", test: (v) => /[0-9]/.test(v) },
  { label: "Mengandung huruf kapital", test: (v) => /[A-Z]/.test(v) },
  { label: "Mengandung karakter unik (!@#$%^&*)", test: (v) => /[^a-zA-Z0-9]/.test(v) },
];

export const PASSWORD_MAX_LENGTH = 128;

/** True when the password passes every rule and the confirmation matches. */
export function isPasswordReady(password: string, confirm: string): boolean {
  return (
    PASSWORD_RULES.every((r) => r.test(password)) &&
    password.length <= PASSWORD_MAX_LENGTH &&
    password === confirm
  );
}

interface PasswordFieldsProps {
  password: string;
  confirmPassword: string;
  onPasswordChange: (value: string) => void;
  onConfirmPasswordChange: (value: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
}

const inputBase =
  "w-full pl-4 pr-12 py-3 rounded-xl border focus:outline-none focus:ring-1 bg-white text-gray-900 text-sm transition-all disabled:bg-gray-50 disabled:text-gray-500";
const inputOk = "border-gray-200 focus:border-[#00a0e9] focus:ring-[#00a0e9]";
const inputBad = "border-red-300 focus:border-red-400 focus:ring-red-200";

/**
 * "Password" + "Ulangi Password" with show/hide toggles, a live rule
 * checklist and a match indicator. Used by register and reset password.
 */
export default function PasswordFields({
  password,
  confirmPassword,
  onPasswordChange,
  onConfirmPasswordChange,
  disabled = false,
  autoFocus = false,
}: PasswordFieldsProps) {
  const id = useId();
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const passwordsMatch = confirmPassword.length > 0 && password === confirmPassword;
  const mismatch = confirmPassword.length > 0 && !passwordsMatch;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <label htmlFor={`${id}-password`} className="text-[13px] font-semibold text-gray-800">
          Password
        </label>
        <div className="relative flex items-center">
          <input
            id={`${id}-password`}
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(e) => onPasswordChange(e.target.value)}
            disabled={disabled}
            autoFocus={autoFocus}
            autoComplete="new-password"
            maxLength={PASSWORD_MAX_LENGTH}
            aria-describedby={`${id}-rules`}
            className={`${inputBase} ${inputOk}`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            tabIndex={-1}
            aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
            className="absolute right-4 text-gray-400 hover:text-gray-600 transition-colors"
          >
            {showPassword ? <EyeSlash size={19} weight="bold" /> : <Eye size={19} weight="bold" />}
          </button>
        </div>

        <ul id={`${id}-rules`} className="flex flex-col gap-1.5 mt-1 pl-1">
          {PASSWORD_RULES.map((rule) => {
            const passed = rule.test(password);
            const tone =
              password.length === 0 ? "gray" : passed ? "green" : "red";
            return (
              <li
                key={rule.label}
                className={`flex items-center gap-1.5 text-[11px] font-semibold transition-colors ${
                  tone === "gray" ? "text-gray-400" : tone === "green" ? "text-[#009b4c]" : "text-red-500"
                }`}
              >
                <span
                  aria-hidden
                  className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                    tone === "gray" ? "bg-gray-300" : tone === "green" ? "bg-[#009b4c]" : "bg-red-400"
                  }`}
                />
                {rule.label}
                <span className="sr-only">{passed ? "(terpenuhi)" : "(belum terpenuhi)"}</span>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor={`${id}-confirm`} className="text-[13px] font-semibold text-gray-800">
          Ulangi Password
        </label>
        <div className="relative flex items-center">
          <input
            id={`${id}-confirm`}
            type={showConfirm ? "text" : "password"}
            value={confirmPassword}
            onChange={(e) => onConfirmPasswordChange(e.target.value)}
            disabled={disabled}
            autoComplete="new-password"
            maxLength={PASSWORD_MAX_LENGTH}
            aria-invalid={mismatch}
            className={`${inputBase} ${mismatch ? inputBad : inputOk}`}
          />
          <button
            type="button"
            onClick={() => setShowConfirm((v) => !v)}
            tabIndex={-1}
            aria-label={showConfirm ? "Sembunyikan password" : "Tampilkan password"}
            className="absolute right-4 text-gray-400 hover:text-gray-600 transition-colors"
          >
            {showConfirm ? <EyeSlash size={19} weight="bold" /> : <Eye size={19} weight="bold" />}
          </button>
        </div>
        <div aria-live="polite" className="min-h-[16px] pl-1">
          {mismatch && (
            <span className="text-[11px] font-semibold text-red-500">Password tidak cocok</span>
          )}
          {passwordsMatch && (
            <span className="text-[11px] font-semibold text-[#009b4c]">Password cocok ✓</span>
          )}
        </div>
      </div>
    </div>
  );
}
