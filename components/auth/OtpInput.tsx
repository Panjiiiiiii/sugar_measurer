"use client";

import React, { useEffect, useRef } from "react";

export const OTP_LENGTH = 6;

interface OtpInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Called once all boxes are filled. */
  onComplete?: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  /** Change this number to clear focus back to the first box (e.g. after a wrong code). */
  focusKey?: number;
}

/** Six single-digit boxes with paste support and arrow/backspace navigation. */
export default function OtpInput({
  value,
  onChange,
  onComplete,
  disabled = false,
  invalid = false,
  focusKey = 0,
}: OtpInputProps) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length: OTP_LENGTH }, (_, i) => value[i] ?? "");

  useEffect(() => {
    if (!disabled) refs.current[Math.min(value.length, OTP_LENGTH - 1)]?.focus();
    // Only refocus when asked to (mount, wrong code, new code), not on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, disabled]);

  const commit = (next: string, focusIndex: number) => {
    const clean = next.replace(/\D/g, "").slice(0, OTP_LENGTH);
    onChange(clean);
    refs.current[Math.min(focusIndex, OTP_LENGTH - 1)]?.focus();
    if (clean.length === OTP_LENGTH) onComplete?.(clean);
  };

  const handleChange = (index: number, raw: string) => {
    let typed = raw.replace(/\D/g, "");
    if (!typed) return;
    // Typing into a filled box whose digit was not selected: keep only the new digit.
    if (typed.length === 2 && digits[index]) {
      typed = typed.startsWith(digits[index]) ? typed[1] : typed[0];
    }
    // Autofill (e.g. iOS one-time-code) can put the whole code into one box.
    if (typed.length > 1) {
      commit(value.slice(0, index) + typed, index + typed.length);
      return;
    }
    const chars = digits.slice();
    chars[index] = typed;
    // Keep the digits contiguous: never leave a hole before the typed box.
    const joined = chars.join("").slice(0, OTP_LENGTH);
    commit(joined, Math.min(joined.length, index + 1));
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace") {
      e.preventDefault();
      if (digits[index]) {
        onChange(value.slice(0, index) + value.slice(index + 1));
        refs.current[index]?.focus();
      } else if (index > 0) {
        onChange(value.slice(0, index - 1) + value.slice(index));
        refs.current[index - 1]?.focus();
      }
    } else if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      refs.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < OTP_LENGTH - 1) {
      e.preventDefault();
      refs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (index: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "");
    if (!pasted) return;
    e.preventDefault();
    commit(value.slice(0, index) + pasted, index + pasted.length);
  };

  return (
    <div className="flex justify-center gap-2" role="group" aria-label="Kode verifikasi 6 digit">
      {digits.map((digit, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          pattern="[0-9]*"
          maxLength={OTP_LENGTH}
          value={digit}
          disabled={disabled}
          aria-label={`Digit ${i + 1}`}
          aria-invalid={invalid}
          onChange={(e) => handleChange(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          onPaste={(e) => handlePaste(i, e)}
          onFocus={(e) => e.target.select()}
          className={`w-11 h-13 sm:w-12 sm:h-14 rounded-xl border text-center text-lg font-bold text-gray-900 bg-white focus:outline-none focus:ring-1 transition-all disabled:bg-gray-50 disabled:text-gray-400 ${
            invalid
              ? "border-red-300 focus:border-red-400 focus:ring-red-200"
              : "border-gray-200 focus:border-[#00a0e9] focus:ring-[#00a0e9]"
          }`}
        />
      ))}
    </div>
  );
}
