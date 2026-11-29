"use client";

import React, { useState } from "react";
import { Eye, EyeSlash, CheckCircle } from "@phosphor-icons/react";

const PASSWORD_RULES = [
  { label: "Minimal 8 karakter", test: (v: string) => v.length >= 8 },
  { label: "Mengandung angka", test: (v: string) => /[0-9]/.test(v) },
  { label: "Mengandung huruf kapital", test: (v: string) => /[A-Z]/.test(v) },
  { label: "Mengandung karakter unik (!@#$%^&*)", test: (v: string) => /[^a-zA-Z0-9]/.test(v) },
];

function roleHome(role?: string) {
  if (role === "admin") return "/admin/dashboard";
  if (role === "finance") return "/finance/dashboard";
  if (role === "manager") return "/manager/dashboard";
  return "/operator";
}

function PasswordInput({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <label className="text-[13px] font-semibold text-gray-800">{label}</label>
      <div className="relative flex items-center">
        <input
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          className="w-full pl-4 pr-12 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-[#00a0e9] focus:ring-1 focus:ring-[#00a0e9] bg-white text-gray-900 text-sm transition-all"
        />
        <button
          type="button"
          onClick={() => setShow(!show)}
          tabIndex={-1}
          className="absolute right-4 text-gray-400 hover:text-gray-600 focus:outline-none transition-colors"
        >
          {show ? <EyeSlash size={19} weight="bold" /> : <Eye size={19} weight="bold" />}
        </button>
      </div>
    </div>
  );
}

export default function ChangePasswordPage() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const allRulesPassed = PASSWORD_RULES.every((r) => r.test(newPassword));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) { setError("Password sementara wajib diisi"); return; }
    if (!allRulesPassed) { setError("Password belum memenuhi semua syarat"); return; }
    if (newPassword !== confirmPassword) { setError("Konfirmasi password tidak cocok"); return; }

    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
          confirm_password: confirmPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Gagal mengganti password");
      setSuccess(true);
      setTimeout(() => { window.location.href = roleHome(data.data?.role); }, 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan");
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
    window.location.href = "/auth/login";
  };

  return (
    <div className="min-h-screen w-full bg-[#f4f5f7] flex items-center justify-center py-12">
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
            <h2 className="text-white text-[16px] font-semibold select-none">Ganti Password</h2>
          </div>

          <div className="p-8">
            {success ? (
              <div className="flex flex-col items-center gap-4 py-4 text-center">
                <CheckCircle size={52} weight="duotone" className="text-[#009b4c]" />
                <p className="text-sm font-bold text-gray-900">Password berhasil diganti!</p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="flex flex-col gap-5">
                <p className="text-xs text-gray-400 -mt-1 leading-relaxed">
                  Akun kamu memakai password sementara dari admin. Buat password baru untuk melanjutkan.
                </p>

                {error && (
                  <div className="p-3.5 rounded-xl bg-red-50 border border-red-100 text-red-600 text-xs font-semibold text-center leading-relaxed">
                    {error}
                  </div>
                )}

                <PasswordInput label="Password Sementara" value={currentPassword} onChange={(v) => { setCurrentPassword(v); setError(null); }} disabled={loading} />
                <PasswordInput label="Password Baru" value={newPassword} onChange={(v) => { setNewPassword(v); setError(null); }} disabled={loading} />

                {newPassword.length > 0 && (
                  <ul className="flex flex-col gap-1.5 -mt-2">
                    {PASSWORD_RULES.map((rule) => (
                      <li key={rule.label} className={`text-[11px] font-semibold ${rule.test(newPassword) ? "text-[#009b4c]" : "text-gray-400"}`}>
                        {rule.test(newPassword) ? "✓" : "•"} {rule.label}
                      </li>
                    ))}
                  </ul>
                )}

                <PasswordInput label="Konfirmasi Password Baru" value={confirmPassword} onChange={(v) => { setConfirmPassword(v); setError(null); }} disabled={loading} />

                <div className="flex gap-4 mt-3">
                  <button
                    type="button"
                    onClick={handleLogout}
                    disabled={loading}
                    className="flex-1 py-3 px-4 rounded-xl border border-gray-100 bg-white hover:bg-gray-50 text-gray-800 text-[13px] font-bold transition-all"
                  >
                    Keluar
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 py-3 px-4 rounded-xl bg-[#009b4c] hover:bg-[#008741] text-white text-[13px] font-bold transition-all shadow-sm disabled:opacity-50"
                  >
                    {loading ? "Menyimpan..." : "Simpan"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
