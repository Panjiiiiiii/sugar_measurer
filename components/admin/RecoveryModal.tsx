"use client";

import React, { useEffect, useState } from "react";
import { Copy, Check, Warning } from "@phosphor-icons/react";
import { Button, Input, Modal } from "@/components/ui";
import { PasswordPairFields, passwordPairError } from "@/components/admin/PasswordPairFields";
import { apiError, type AdminUserRow } from "@/components/admin/types";

type PasswordMode = "keep" | "set" | "generate";

const MODES: { value: PasswordMode; label: string }[] = [
  { value: "keep", label: "Tidak diubah" },
  { value: "generate", label: "Buat password sementara" },
  { value: "set", label: "Atur password baru" },
];

/**
 * "Pulihkan Akun": one modal for a user who forgot their email and/or
 * password. A generated temporary password is shown here once.
 */
export function RecoveryModal({
  isOpen,
  user,
  onClose,
  onRecovered,
}: {
  isOpen: boolean;
  user: AdminUserRow | null;
  onClose: () => void;
  onRecovered: (message: string) => void;
}) {
  const [email, setEmail] = useState("");
  const [mode, setMode] = useState<PasswordMode>("keep");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [tempPassword, setTempPassword] = useState<string | null>(null);
  const [resultMessage, setResultMessage] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setEmail(user?.email ?? "");
    setMode("keep");
    setPassword("");
    setConfirm("");
    setError(null);
    setTempPassword(null);
    setResultMessage("");
    setCopied(false);
  }, [isOpen, user]);

  if (!user) return null;

  const emailChanged = email.trim().toLowerCase() !== user.email.toLowerCase();

  const handleSubmit = async () => {
    if (!emailChanged && mode === "keep") {
      return setError("Ubah email atau pilih tindakan password");
    }
    if (mode === "set") {
      const pwError = passwordPairError(password, confirm);
      if (pwError) return setError(pwError);
    }

    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/users/${user.id}/recovery`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          ...(emailChanged ? { email: email.trim() } : {}),
          ...(mode === "set" ? { new_password: password, confirm_password: confirm } : {}),
          ...(mode === "generate" ? { generate_password: true } : {}),
        }),
      });
      if (!res.ok) throw new Error(await apiError(res, "Gagal memulihkan akun"));
      const body = await res.json();

      if (body.temporary_password) {
        // Keep the modal open so the admin can copy it; it is never shown again.
        setTempPassword(body.temporary_password);
        setResultMessage(body.message);
      } else {
        onRecovered(body.message || "Akun berhasil dipulihkan");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan");
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async () => {
    if (!tempPassword) return;
    try {
      await navigator.clipboard.writeText(tempPassword);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const handleDone = () => {
    const message = resultMessage;
    setTempPassword(null);
    onRecovered(message || "Akun berhasil dipulihkan");
  };

  if (tempPassword) {
    return (
      <Modal
        isOpen={isOpen}
        onClose={handleDone}
        title="Password Sementara"
        size="md"
        footer={
          <Button variant="secondary" onClick={handleDone} className="bg-[#0095FF] hover:bg-[#0084FF] px-6 py-3 text-xs">
            Selesai
          </Button>
        }
      >
        <div className="flex flex-col gap-5">
          <div className="flex gap-3 p-4 rounded-xl bg-[#FFF4E6] border border-[#FFEDD5] text-[#C2410C]">
            <Warning size={20} weight="fill" className="shrink-0" />
            <p className="text-xs font-semibold leading-relaxed">
              Password ini hanya ditampilkan sekali. Salin dan berikan ke {user.name} lewat jalur yang aman.
              User wajib menggantinya saat login berikutnya.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <code className="flex-1 px-4 py-3 rounded-xl bg-gray-50 border border-gray-100 text-sm font-bold text-gray-900 tracking-wider select-all break-all">
              {tempPassword}
            </code>
            <Button variant="white" onClick={handleCopy} icon={copied ? <Check size={16} weight="bold" /> : <Copy size={16} weight="bold" />} className="px-4 py-3 text-xs">
              {copied ? "Tersalin" : "Salin"}
            </Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Pulihkan Akun"
      size="md"
      footer={
        <>
          <Button variant="white" onClick={onClose} disabled={saving} className="px-6 py-3 text-xs">
            Batal
          </Button>
          <Button
            variant="secondary"
            onClick={handleSubmit}
            disabled={saving}
            className="bg-[#0095FF] hover:bg-[#0084FF] px-6 py-3 text-xs"
          >
            {saving ? "Menyimpan..." : "Pulihkan"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <p className="text-xs text-gray-400 leading-relaxed">
          Pulihkan akun <span className="font-bold text-gray-600">{user.name}</span> yang lupa email dan/atau password.
        </p>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-100 text-red-600 text-xs font-semibold text-center">
            {error}
          </div>
        )}

        <Input
          label="Email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={saving}
          helperText="Ubah jika user lupa atau kehilangan akses ke email lama. Email baru dianggap terverifikasi."
        />

        <div className="flex flex-col gap-2">
          <label className="text-xs font-bold text-gray-600">Password</label>
          <div className="grid grid-cols-3 gap-2">
            {MODES.map((m) => (
              <button
                key={m.value}
                type="button"
                onClick={() => { setMode(m.value); setError(null); }}
                disabled={saving}
                className={`px-3 py-2.5 rounded-xl border text-[11px] font-bold transition-all ${
                  mode === m.value
                    ? "border-[#0095FF] bg-blue-50 text-[#0095FF]"
                    : "border-gray-100 bg-white text-gray-600 hover:bg-gray-50"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
          {mode === "generate" && (
            <p className="text-[10px] text-gray-400">
              Password kuat dibuat otomatis, ditampilkan sekali, dan user wajib menggantinya saat login.
            </p>
          )}
        </div>

        {mode === "set" && (
          <PasswordPairFields
            label="Password Baru"
            password={password}
            confirm={confirm}
            onPasswordChange={setPassword}
            onConfirmChange={setConfirm}
            disabled={saving}
          />
        )}
      </div>
    </Modal>
  );
}
