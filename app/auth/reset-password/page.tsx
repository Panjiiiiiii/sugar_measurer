"use client";

import React, { useState, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { CheckCircle, CircleNotch } from "@phosphor-icons/react";
import AuthCard, {
  AuthError,
  authPrimaryButtonClass,
  authSecondaryButtonClass,
} from "@/components/auth/AuthCard";
import PasswordFields, { isPasswordReady } from "@/components/auth/PasswordFields";
import { getJson, postJson } from "@/components/auth/authClient";

function ResetPasswordContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = searchParams.get("token") ?? "";

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [checkedValid, setCheckedValid] = useState<boolean | null>(null);
  // No token in the URL: invalid without asking the server.
  const tokenValid = token ? checkedValid : false;

  // Cek token lebih awal supaya tautan kedaluwarsa langsung ketahuan
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getJson<{ valid?: boolean }>(
      `/api/auth/reset-password/validate?token=${encodeURIComponent(token)}`
    ).then((res) => {
      if (!cancelled) setCheckedValid(res.data.valid === true);
    });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const ready = isPasswordReady(newPassword, confirmPassword);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) {
      setError("Password belum memenuhi semua syarat atau belum cocok");
      return;
    }

    setLoading(true);
    setError(null);

    const res = await postJson("/api/auth/reset-password", {
      token,
      new_password: newPassword,
      confirm_password: confirmPassword,
    });

    if (!res.ok) {
      setError(res.data.message ?? "Gagal reset password");
      setLoading(false);
      return;
    }

    setSuccess(true);
    setLoading(false);
    setTimeout(() => router.push("/auth/login"), 2000);
  };

  return (
    <div className="min-h-screen w-full bg-[#f4f5f7] flex items-center justify-center py-12">
      <AuthCard title="Reset Password">
        <div className="p-8">
          {tokenValid === null ? (
            <div className="flex flex-col items-center gap-3 py-6 text-center" aria-live="polite">
              <CircleNotch size={32} className="text-[#00a0e9] animate-spin" />
              <p className="text-xs text-gray-400">Memeriksa tautan reset...</p>
            </div>
          ) : !tokenValid ? (
            <div className="flex flex-col items-center gap-5 py-2 text-center">
              <p className="text-sm font-bold text-gray-900">
                Tautan reset tidak valid atau sudah kedaluwarsa
              </p>
              <p className="text-xs text-gray-400 leading-relaxed">
                Silakan minta tautan reset password yang baru.
              </p>
              <Link href="/auth/forgot-password" className={`w-full ${authPrimaryButtonClass}`}>
                Minta Tautan Baru
              </Link>
            </div>
          ) : success ? (
            <div className="flex flex-col items-center gap-4 py-4 text-center">
              <CheckCircle size={52} weight="duotone" className="text-[#009b4c]" />
              <div>
                <p className="text-sm font-bold text-gray-900">Password berhasil direset!</p>
                <p className="text-xs text-gray-400 mt-1">Mengalihkan ke halaman login...</p>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-5">
              <p className="text-xs text-gray-400 -mt-1 leading-relaxed">
                Masukkan password baru untuk akun kamu.
              </p>

              <AuthError message={error} />

              <PasswordFields
                password={newPassword}
                confirmPassword={confirmPassword}
                onPasswordChange={(v) => {
                  setNewPassword(v);
                  setError(null);
                }}
                onConfirmPasswordChange={(v) => {
                  setConfirmPassword(v);
                  setError(null);
                }}
                disabled={loading}
                autoFocus
              />

              <div className="flex gap-4 mt-2">
                <Link href="/auth/login" className={authSecondaryButtonClass}>
                  Batal
                </Link>
                <button
                  type="submit"
                  disabled={loading || !ready}
                  className={authPrimaryButtonClass}
                >
                  {loading ? "Menyimpan..." : "Reset Password"}
                </button>
              </div>
            </form>
          )}
        </div>
      </AuthCard>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetPasswordContent />
    </Suspense>
  );
}
