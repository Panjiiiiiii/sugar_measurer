"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Eye, EyeSlash } from "@phosphor-icons/react";
import GoogleButton from "@/components/auth/GoogleButton";
import RegisterFlow from "@/components/auth/RegisterFlow";
import {
  GOOGLE_CLIENT_ID,
  postJson,
  roleHome,
  type GoogleSignup,
  type GoogleStartBody,
} from "@/components/auth/authClient";

type LoginBody = { data?: { role?: string; must_change_password?: boolean } | null };

/** The login API answers in English for some errors; show Indonesian copy instead. */
function loginErrorMessage(status: number, apiMessage: string | undefined): string {
  if (status === 400) return "Email dan password wajib diisi";
  if (status === 401) return "Email atau password salah";
  // 403 carries "Akun menunggu persetujuan admin" / "Akun dinonaktifkan" from the API.
  if (status === 403 && apiMessage) return apiMessage;
  if (status === 0 && apiMessage) return apiMessage; // network error from postJson
  return "Terjadi kesalahan saat masuk. Silakan coba lagi.";
}

interface LoginFormProps {
  initialRole?: string;
}

export default function LoginForm({ initialRole }: LoginFormProps) {
  useEffect(() => {
    localStorage.setItem("theme", "light");
    document.documentElement.classList.remove("dark");
  }, []);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  // Google account without a user yet: continue in the register flow's
  // completion step. The signup token stays in component state only.
  const [googleSignup, setGoogleSignup] = useState<GoogleSignup | null>(null);

  const busy = loading || googleLoading;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username || !password) {
      setError("Email dan password wajib diisi");
      return;
    }

    setLoading(true);
    setError(null);

    // credentials: include agar cookie di-set oleh browser (postJson sets it)
    const res = await postJson<LoginBody>("/api/auth/login", { email: username, password });

    if (!res.ok) {
      setError(loginErrorMessage(res.status, res.data.message));
      setLoading(false);
      return;
    }

    // Token ada di httpOnly cookie — tinggal redirect berdasarkan role dari response body
    const role = res.data.data?.role;
    if (!role) {
      setError("Role tidak ditemukan");
      setLoading(false);
      return;
    }

    // Password sementara dari admin: wajib ganti dulu (middleware juga memaksa ini)
    window.location.href = roleHome(role, res.data.data?.must_change_password);
  };

  const handleGoogleCredential = useCallback(async (credential: string) => {
    setGoogleLoading(true);
    setError(null);

    const res = await postJson<GoogleStartBody>("/api/auth/google/start", { credential });

    if (res.ok && res.data.needs_profile && res.data.signup_token) {
      setGoogleSignup({
        signup_token: res.data.signup_token,
        email: res.data.email ?? "",
        name: res.data.name ?? "",
      });
      setGoogleLoading(false);
      return;
    }

    if (res.ok && res.data.data?.role) {
      window.location.href = roleHome(res.data.data.role, res.data.data.must_change_password);
      return;
    }

    // 403: "Akun menunggu persetujuan admin" / "Akun dinonaktifkan"; 401/409/500: API message.
    setError(res.data.message ?? "Masuk dengan Google gagal. Silakan coba lagi.");
    setGoogleLoading(false);
  }, []);

  if (googleSignup) {
    return <RegisterFlow initialGoogle={googleSignup} />;
  }

  const handleCancel = () => {
    setUsername("");
    setPassword("");
    setError(null);
  };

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
          <h2 className="text-white text-[16px] font-semibold select-none">Login</h2>
        </div>

        <form onSubmit={handleLogin} className="p-8 flex flex-col">
          {error && (
            <div className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-100 text-red-600 text-xs font-semibold text-center leading-relaxed">
              {error}
            </div>
          )}

          <div className="flex flex-col gap-2">
            <label className="text-[13px] font-semibold text-gray-800 text-left">email</label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={busy}
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-[#00a0e9] focus:ring-1 focus:ring-[#00a0e9] bg-white text-gray-900 text-sm transition-all"
            />
          </div>

          <div className="flex flex-col gap-2 mt-5">
            <label className="text-[13px] font-semibold text-gray-800 text-left">Password</label>
            <div className="relative w-full flex items-center">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={busy}
                className="w-full pl-4 pr-12 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-[#00a0e9] focus:ring-1 focus:ring-[#00a0e9] bg-white text-gray-900 text-sm transition-all"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                tabIndex={-1}
                className="absolute right-4 text-gray-400 hover:text-gray-600 focus:outline-none transition-colors"
              >
                {showPassword ? <EyeSlash size={19} weight="bold" /> : <Eye size={19} weight="bold" />}
              </button>
            </div>
          </div>

          <div className="flex justify-end mt-2">
            <Link
              href="/auth/forgot-password"
              className="text-[12px] font-semibold text-[#00a0e9] hover:underline"
            >
              Lupa password?
            </Link>
          </div>

          <div className="flex gap-4 mt-6">
            <button
              type="button"
              onClick={handleCancel}
              disabled={busy}
              className="flex-1 py-3 px-4 rounded-xl border border-gray-100 bg-white hover:bg-gray-50 text-gray-800 text-[13px] font-bold transition-all focus:outline-none focus:ring-1 focus:ring-gray-200 disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex-1 py-3 px-4 rounded-xl bg-[#009b4c] hover:bg-[#008741] text-white text-[13px] font-bold transition-all shadow-sm focus:outline-none focus:ring-1 focus:ring-[#009b4c] disabled:opacity-50"
            >
              {loading ? "Loading..." : "Login"}
            </button>
          </div>

          {GOOGLE_CLIENT_ID && (
            <>
              <div className="flex items-center gap-3 mt-6 text-[11px] font-semibold text-gray-400">
                <span className="flex-1 h-px bg-gray-200" />
                atau
                <span className="flex-1 h-px bg-gray-200" />
              </div>
              <div className="flex flex-col gap-2 mt-4">
                <span className="text-[13px] font-semibold text-gray-800 text-left">Masuk dengan Google</span>
                <GoogleButton text="signin_with" onCredential={handleGoogleCredential} busy={busy} />
              </div>
            </>
          )}

          <p className="mt-6 text-[12px] text-gray-500 text-center">
            Belum punya akun?{" "}
            <Link href="/auth/register" className="font-semibold text-[#00a0e9] hover:underline">
              Daftar
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}