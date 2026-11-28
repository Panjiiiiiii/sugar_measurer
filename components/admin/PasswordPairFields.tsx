"use client";

import React, { useState } from "react";
import { Eye, EyeSlash } from "@phosphor-icons/react";
import { Input } from "@/components/ui";

export const PASSWORD_RULES = [
  { label: "Minimal 8 karakter", test: (v: string) => v.length >= 8 },
  { label: "Mengandung angka", test: (v: string) => /[0-9]/.test(v) },
  { label: "Mengandung huruf kapital", test: (v: string) => /[A-Z]/.test(v) },
  { label: "Mengandung karakter unik", test: (v: string) => /[^a-zA-Z0-9]/.test(v) },
];

export function passwordPairError(password: string, confirm: string): string | null {
  const failed = PASSWORD_RULES.find((r) => !r.test(password));
  if (failed) return `Password: ${failed.label.toLowerCase()}`;
  if (password !== confirm) return "Konfirmasi password tidak cocok";
  return null;
}

/** Simple password + confirmation pair with the app's password rules. */
export function PasswordPairFields({
  password,
  confirm,
  onPasswordChange,
  onConfirmChange,
  label = "Password",
  disabled,
}: {
  password: string;
  confirm: string;
  onPasswordChange: (v: string) => void;
  onConfirmChange: (v: string) => void;
  label?: string;
  disabled?: boolean;
}) {
  const [show, setShow] = useState(false);
  const toggle = (
    <button
      type="button"
      tabIndex={-1}
      onClick={() => setShow((s) => !s)}
      className="pointer-events-auto text-gray-400 hover:text-gray-600"
    >
      {show ? <EyeSlash size={18} weight="bold" /> : <Eye size={18} weight="bold" />}
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="relative">
        <Input
          label={label}
          required
          type={show ? "text" : "password"}
          value={password}
          onChange={(e) => onPasswordChange(e.target.value)}
          disabled={disabled}
          autoComplete="new-password"
          className="pr-10"
        />
        <div className="absolute right-4 bottom-3.5">{toggle}</div>
      </div>
      {password.length > 0 && (
        <ul className="grid grid-cols-2 gap-1 -mt-2">
          {PASSWORD_RULES.map((rule) => (
            <li
              key={rule.label}
              className={`text-[10px] font-bold ${rule.test(password) ? "text-[#10B981]" : "text-gray-400"}`}
            >
              {rule.test(password) ? "✓" : "•"} {rule.label}
            </li>
          ))}
        </ul>
      )}
      <Input
        label={`Konfirmasi ${label}`}
        required
        type={show ? "text" : "password"}
        value={confirm}
        onChange={(e) => onConfirmChange(e.target.value)}
        disabled={disabled}
        autoComplete="new-password"
      />
    </div>
  );
}
