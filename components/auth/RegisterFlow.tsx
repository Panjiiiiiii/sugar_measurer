"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle, CircleNotch, EnvelopeSimple, ArrowClockwise } from "@phosphor-icons/react";
import AuthCard, {
  AuthError,
  authInputClass,
  authLabelClass,
  authPrimaryButtonClass,
  authSecondaryButtonClass,
} from "@/components/auth/AuthCard";
import PasswordFields, { isPasswordReady } from "@/components/auth/PasswordFields";
import GoogleButton from "@/components/auth/GoogleButton";
import OtpInput, { OTP_LENGTH } from "@/components/auth/OtpInput";
import {
  getJson,
  GOOGLE_CLIENT_ID,
  postJson,
  roleHome,
  type GoogleSignup,
  type GoogleStartBody,
} from "@/components/auth/authClient";

type Method = "email" | "google";
type Step = "method" | "profile" | "password" | "otp" | "done";
type Location = { id: string; name: string };

/** Roles offered on the registration page (matches REGISTRATION_ROLES on the server). */
const ROLE_OPTIONS = [
  { value: "operator", label: "Branch" },
  { value: "finance", label: "Finance" },
  { value: "manager", label: "Manager" },
] as const;

const RESEND_COOLDOWN_SEC = 60;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** { id, name } list from the public endpoint, or null when the request failed. */
async function fetchPublicLocations(): Promise<Location[] | null> {
  const res = await getJson<{ data?: Location[] }>("/api/auth/locations");
  return res.ok && Array.isArray(res.data.data) ? res.data.data : null;
}

function stepsFor(method: Method | null): { key: Step; label: string }[] {
  return [
    { key: "method", label: "Metode" },
    { key: "profile", label: "Data Diri" },
    { key: "password", label: "Password" },
    ...(method === "google" ? [] : [{ key: "otp" as Step, label: "Verifikasi" }]),
    { key: "done", label: "Selesai" },
  ];
}

function Progress({ method, step }: { method: Method | null; step: Step }) {
  const steps = stepsFor(method);
  const current = steps.findIndex((s) => s.key === step);
  return (
    <ol className="flex items-start justify-between gap-1 mb-6" aria-label="Langkah pendaftaran">
      {steps.map((s, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={s.key} className="flex-1 flex flex-col items-center gap-1.5 relative">
            {i > 0 && (
              <span
                aria-hidden
                className={`absolute top-3 right-1/2 w-full h-0.5 ${
                  i <= current ? "bg-[#00a0e9]" : "bg-gray-200"
                }`}
              />
            )}
            <span
              aria-current={active ? "step" : undefined}
              className={`relative z-10 w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold ${
                done
                  ? "bg-[#00a0e9] text-white"
                  : active
                    ? "bg-white text-[#00a0e9] border-2 border-[#00a0e9]"
                    : "bg-white text-gray-400 border-2 border-gray-200"
              }`}
            >
              {done ? "✓" : i + 1}
            </span>
            <span
              className={`text-[10px] font-semibold text-center leading-tight ${
                active ? "text-gray-900" : "text-gray-400"
              }`}
            >
              {s.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

interface RegisterFlowProps {
  /** Set when arriving from the login page with a Google account that has no user yet. */
  initialGoogle?: GoogleSignup | null;
}

/**
 * Registration step flow. The Google signup token lives only in this
 * component's state: never in localStorage, sessionStorage or the URL.
 */
export default function RegisterFlow({ initialGoogle = null }: RegisterFlowProps) {
  const [method, setMethod] = useState<Method | null>(initialGoogle ? "google" : null);
  const [step, setStep] = useState<Step>(initialGoogle ? "profile" : "method");
  const [google, setGoogle] = useState<GoogleSignup | null>(initialGoogle);

  const [name, setName] = useState(initialGoogle?.name ?? "");
  const [email, setEmail] = useState(initialGoogle?.email ?? "");
  const [role, setRole] = useState("");
  const [locationId, setLocationId] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [locations, setLocations] = useState<Location[]>([]);
  const [locationsStatus, setLocationsStatus] = useState<"loading" | "ready" | "error">("loading");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  // OTP step
  const [code, setCode] = useState("");
  const [otpFocusKey, setOtpFocusKey] = useState(0);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [otpLocked, setOtpLocked] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const [resending, setResending] = useState(false);
  const verifyingRef = useRef(false);

  const applyLocations = (list: Location[] | null) => {
    if (list) {
      setLocations(list);
      setLocationsStatus("ready");
    } else {
      setLocationsStatus("error");
    }
  };

  const reloadLocations = () => {
    setLocationsStatus("loading");
    fetchPublicLocations().then(applyLocations);
  };

  useEffect(() => {
    let cancelled = false;
    // Initial status is already "loading"; state is only set once the request settles.
    fetchPublicLocations().then((list) => {
      if (cancelled) return;
      if (list) {
        setLocations(list);
        setLocationsStatus("ready");
      } else {
        setLocationsStatus("error");
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const goTo = (next: Step) => {
    setError(null);
    setInfo(null);
    setStep(next);
  };

  const resetToMethod = (message: string | null = null) => {
    setGoogle(null);
    setMethod(null);
    setPassword("");
    setConfirmPassword("");
    setStep("method");
    setInfo(null);
    setError(message);
  };

  // ── Step 1: method ─────────────────────────────────────────────────────────

  const chooseEmail = () => {
    setGoogle(null);
    setMethod("email");
    goTo("profile");
  };

  const handleGoogleCredential = useCallback(async (credential: string) => {
    setLoading(true);
    setError(null);
    setInfo(null);

    const res = await postJson<GoogleStartBody>("/api/auth/google/start", { credential });

    if (res.ok && res.data.needs_profile && res.data.signup_token) {
      setGoogle({
        signup_token: res.data.signup_token,
        email: res.data.email ?? "",
        name: res.data.name ?? "",
      });
      setName(res.data.name ?? "");
      setEmail(res.data.email ?? "");
      setMethod("google");
      setStep("profile");
      setLoading(false);
      return;
    }

    if (res.ok && res.data.data?.role) {
      // This Google account already has an active user: start set the session.
      setInfo("Akun Google ini sudah terdaftar. Mengalihkan ke dashboard...");
      window.location.href = roleHome(res.data.data.role, res.data.data.must_change_password);
      return;
    }

    setError(res.data.message ?? "Pendaftaran dengan Google gagal. Silakan coba lagi.");
    setLoading(false);
  }, []);

  // ── Step 2: profile ────────────────────────────────────────────────────────

  const profileError = (): string | null => {
    if (!name.trim()) return "Nama wajib diisi";
    if (name.trim().length > 100) return "Nama maksimal 100 karakter";
    if (method === "email" && !EMAIL_RE.test(email.trim())) return "Format email tidak valid";
    if (!role) return "Role wajib dipilih";
    if (!locationId) return "Lokasi wajib dipilih";
    return null;
  };

  const submitProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const message = profileError();
    if (message) {
      setError(message);
      return;
    }
    goTo("password");
  };

  // ── Step 3: password ───────────────────────────────────────────────────────

  /** Server messages about profile fields send the user back to the profile step. */
  const isProfileProblem = (status: number, message: string) =>
    (method === "email" && status === 409) ||
    (status === 400 && /nama|email|role|lokasi/i.test(message));

  const submitPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPasswordReady(password, confirmPassword)) {
      setError("Password belum memenuhi semua syarat atau belum cocok");
      return;
    }

    setLoading(true);
    setError(null);
    setInfo(null);

    const profile = {
      name: name.trim(),
      role,
      location_id: locationId,
      password,
      confirm_password: confirmPassword,
    };

    if (method === "google") {
      if (!google) {
        setLoading(false);
        resetToMethod("Sesi pendaftaran Google tidak ditemukan. Silakan ulangi.");
        return;
      }
      const res = await postJson("/api/auth/google/complete", {
        signup_token: google.signup_token,
        ...profile,
      });
      setLoading(false);
      if (res.ok) {
        setGoogle(null); // the token is single-purpose; drop it once used
        setDoneMessage(res.data.message ?? null);
        goTo("done");
        return;
      }
      const message = res.data.message ?? "Pendaftaran gagal";
      if (res.status === 401) {
        resetToMethod(message);
        return;
      }
      if (isProfileProblem(res.status, message)) setStep("profile");
      setError(message);
      return;
    }

    const res = await postJson("/api/auth/register/start", { ...profile, email: email.trim() });
    setLoading(false);

    if (res.ok) {
      setCode("");
      setRemaining(null);
      setOtpLocked(false);
      setResendIn(RESEND_COOLDOWN_SEC);
      setOtpFocusKey((k) => k + 1);
      setStep("otp");
      setError(null);
      setInfo(res.data.message ?? "Kode verifikasi telah dikirim ke email Anda");
      return;
    }

    const message = res.data.message ?? "Pendaftaran gagal";
    if (isProfileProblem(res.status, message)) setStep("profile");
    if (res.status === 429) {
      const retry = Number(res.headers?.get("Retry-After"));
      if (retry > 0) setResendIn(retry);
    }
    setError(message);
  };

  // ── Step 4: OTP ────────────────────────────────────────────────────────────

  const verify = async (value: string) => {
    if (value.length !== OTP_LENGTH || verifyingRef.current || otpLocked) return;
    verifyingRef.current = true;
    setLoading(true);
    setError(null);
    setInfo(null);

    const res = await postJson("/api/auth/register/verify", { email: email.trim(), code: value });

    verifyingRef.current = false;
    setLoading(false);

    if (res.ok) {
      setDoneMessage(res.data.message ?? null);
      goTo("done");
      return;
    }

    const message = res.data.message ?? "Verifikasi gagal";
    setError(message);
    setCode("");
    setOtpFocusKey((k) => k + 1);

    const left = /Sisa percobaan:\s*(\d+)/i.exec(message);
    if (left) {
      setRemaining(Number(left[1]));
    } else if (
      res.status === 429 ||
      /minta kode baru|kedaluwarsa/i.test(message)
    ) {
      // No attempts left or the code expired: only a new code helps.
      setRemaining(0);
      setOtpLocked(true);
    }
    if (res.status === 409) {
      // Email got taken in the meantime.
      setStep("profile");
    }
  };

  const resend = async () => {
    if (resendIn > 0 || resending) return;
    setResending(true);
    setError(null);
    setInfo(null);

    const res = await postJson("/api/auth/register/resend", { email: email.trim() });
    setResending(false);

    if (res.ok) {
      setCode("");
      setRemaining(null);
      setOtpLocked(false);
      setResendIn(RESEND_COOLDOWN_SEC);
      setOtpFocusKey((k) => k + 1);
      setInfo(res.data.message ?? "Kode baru telah dikirim");
      return;
    }

    if (res.status === 429) {
      const retry = Number(res.headers?.get("Retry-After"));
      setResendIn(retry > 0 ? retry : RESEND_COOLDOWN_SEC);
    }
    setError(res.data.message ?? "Gagal mengirim ulang kode");
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  const title = step === "done" ? "Pendaftaran Berhasil" : "Daftar Akun";

  return (
    <AuthCard title={title}>
      <div className="p-8 flex flex-col">
        <Progress method={method} step={step} />

        {step === "method" && (
          <div className="flex flex-col gap-5">
            <p className="text-xs text-gray-400 leading-relaxed text-center">
              Pilih cara mendaftar. Akun baru perlu disetujui admin sebelum bisa digunakan.
            </p>
            <AuthError message={error} />
            {info && <p className="text-xs text-gray-500 text-center">{info}</p>}

            {GOOGLE_CLIENT_ID && (
              <>
                <div className="flex flex-col gap-2">
                  <span className={authLabelClass}>Daftar dengan Google</span>
                  <GoogleButton text="signup_with" onCredential={handleGoogleCredential} busy={loading} />
                </div>
                <div className="flex items-center gap-3 text-[11px] font-semibold text-gray-400">
                  <span className="flex-1 h-px bg-gray-200" />
                  atau
                  <span className="flex-1 h-px bg-gray-200" />
                </div>
              </>
            )}

            <button
              type="button"
              onClick={chooseEmail}
              disabled={loading}
              className="w-full py-3 px-4 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-800 text-[13px] font-bold transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <EnvelopeSimple size={18} weight="bold" />
              Daftar dengan Email
            </button>

            <p className="text-[12px] text-gray-500 text-center">
              Sudah punya akun?{" "}
              <Link href="/auth/login" className="font-semibold text-[#00a0e9] hover:underline">
                Masuk
              </Link>
            </p>
          </div>
        )}

        {step === "profile" && (
          <form onSubmit={submitProfile} className="flex flex-col gap-5" noValidate>
            <AuthError message={error} />

            <div className="flex flex-col gap-2">
              <label htmlFor="reg-name" className={authLabelClass}>Nama</label>
              <input
                id="reg-name"
                type="text"
                value={name}
                onChange={(e) => { setName(e.target.value); setError(null); }}
                maxLength={100}
                autoComplete="name"
                autoFocus
                className={authInputClass}
              />
            </div>

            <div className="flex flex-col gap-2">
              <label htmlFor="reg-email" className={authLabelClass}>Email</label>
              <input
                id="reg-email"
                type="email"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setError(null); }}
                disabled={method === "google"}
                autoComplete="email"
                placeholder="email@example.com"
                className={authInputClass}
              />
              {method === "google" && (
                <span className="text-[11px] text-gray-400 pl-1">Email dari akun Google Anda.</span>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <label htmlFor="reg-role" className={authLabelClass}>Role</label>
              <select
                id="reg-role"
                value={role}
                onChange={(e) => { setRole(e.target.value); setError(null); }}
                className={authInputClass}
              >
                <option value="" disabled>Pilih role</option>
                {ROLE_OPTIONS.map((r) => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-2">
              <label htmlFor="reg-location" className={authLabelClass}>Lokasi</label>
              <select
                id="reg-location"
                value={locationId}
                onChange={(e) => { setLocationId(e.target.value); setError(null); }}
                disabled={locationsStatus !== "ready"}
                className={authInputClass}
              >
                <option value="" disabled>
                  {locationsStatus === "loading"
                    ? "Memuat lokasi..."
                    : locationsStatus === "error"
                      ? "Gagal memuat lokasi"
                      : locations.length === 0
                        ? "Belum ada lokasi"
                        : "Pilih lokasi"}
                </option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </select>
              {locationsStatus === "error" && (
                <button
                  type="button"
                  onClick={reloadLocations}
                  className="self-start flex items-center gap-1 text-[12px] font-semibold text-[#00a0e9] hover:underline"
                >
                  <ArrowClockwise size={14} weight="bold" /> Coba muat ulang
                </button>
              )}
            </div>

            <div className="flex gap-4 mt-2">
              <button
                type="button"
                onClick={() => resetToMethod()}
                className={authSecondaryButtonClass}
              >
                Kembali
              </button>
              <button
                type="submit"
                disabled={locationsStatus !== "ready"}
                className={authPrimaryButtonClass}
              >
                Lanjut
              </button>
            </div>
          </form>
        )}

        {step === "password" && (
          <form onSubmit={submitPassword} className="flex flex-col gap-5">
            <p className="text-xs text-gray-400 -mt-1 leading-relaxed">
              Buat password untuk akun <span className="font-semibold text-gray-600">{email.trim()}</span>.
            </p>
            <AuthError message={error} />

            <PasswordFields
              password={password}
              confirmPassword={confirmPassword}
              onPasswordChange={(v) => { setPassword(v); setError(null); }}
              onConfirmPasswordChange={(v) => { setConfirmPassword(v); setError(null); }}
              disabled={loading}
              autoFocus
            />

            <div className="flex gap-4 mt-2">
              <button
                type="button"
                onClick={() => goTo("profile")}
                disabled={loading}
                className={authSecondaryButtonClass}
              >
                Kembali
              </button>
              <button
                type="submit"
                disabled={loading || !isPasswordReady(password, confirmPassword)}
                className={authPrimaryButtonClass}
              >
                {loading
                  ? method === "google" ? "Mendaftarkan..." : "Mengirim kode..."
                  : method === "google" ? "Daftar" : "Kirim Kode"}
              </button>
            </div>
          </form>
        )}

        {step === "otp" && (
          <form
            onSubmit={(e) => { e.preventDefault(); verify(code); }}
            className="flex flex-col gap-5"
          >
            <p className="text-xs text-gray-500 leading-relaxed text-center">
              Masukkan 6 digit kode yang dikirim ke{" "}
              <span className="font-semibold text-gray-800">{email.trim()}</span>. Kode berlaku 10 menit.
            </p>

            {info && (
              <div className="p-3.5 rounded-xl bg-green-50 border border-green-100 text-green-700 text-xs font-semibold text-center leading-relaxed" aria-live="polite">
                {info}
              </div>
            )}
            <AuthError message={error} />

            <OtpInput
              value={code}
              onChange={(v) => { setCode(v); setError(null); }}
              onComplete={verify}
              disabled={loading || otpLocked}
              invalid={!!error}
              focusKey={otpFocusKey}
            />

            {remaining !== null && remaining > 0 && (
              <p className="text-[11px] font-semibold text-amber-600 text-center">
                Sisa percobaan: {remaining}
              </p>
            )}
            {otpLocked && (
              <p className="text-[11px] font-semibold text-red-500 text-center">
                Kode ini tidak bisa digunakan lagi. Minta kode baru untuk melanjutkan.
              </p>
            )}

            <div className="text-center text-[12px] text-gray-500">
              {resendIn > 0 ? (
                <span>Kirim ulang kode dalam <span className="font-semibold tabular-nums">{resendIn}</span> detik</span>
              ) : (
                <button
                  type="button"
                  onClick={resend}
                  disabled={resending}
                  className="font-semibold text-[#00a0e9] hover:underline disabled:opacity-50 disabled:no-underline"
                >
                  {resending ? "Mengirim ulang..." : "Kirim ulang kode"}
                </button>
              )}
            </div>

            <div className="flex gap-4">
              <button
                type="button"
                onClick={() => { setCode(""); goTo("profile"); }}
                disabled={loading}
                className={authSecondaryButtonClass}
              >
                Ubah Data
              </button>
              <button
                type="submit"
                disabled={loading || otpLocked || code.length !== OTP_LENGTH}
                className={authPrimaryButtonClass}
              >
                {loading ? (
                  <span className="inline-flex items-center gap-2">
                    <CircleNotch size={14} className="animate-spin" /> Memverifikasi...
                  </span>
                ) : (
                  "Verifikasi"
                )}
              </button>
            </div>
          </form>
        )}

        {step === "done" && (
          <div className="flex flex-col items-center gap-4 py-2 text-center">
            <CheckCircle size={52} weight="duotone" className="text-[#009b4c]" />
            <div className="flex flex-col gap-1.5">
              <p className="text-sm font-bold text-gray-900">
                {doneMessage ?? "Pendaftaran berhasil."}
              </p>
              <p className="text-xs text-gray-400 leading-relaxed">
                Akun Anda menunggu persetujuan admin. Anda bisa masuk setelah akun disetujui.
              </p>
            </div>
            <Link href="/auth/login" className={`w-full mt-2 ${authPrimaryButtonClass}`}>
              Kembali ke Login
            </Link>
          </div>
        )}
      </div>
    </AuthCard>
  );
}
