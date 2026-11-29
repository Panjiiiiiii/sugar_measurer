"use client";

import React, { useEffect, useState } from "react";
import { Button, Input, Modal, Select } from "@/components/ui";
import { PasswordPairFields, passwordPairError } from "@/components/admin/PasswordPairFields";
import {
  apiError,
  ROLE_OPTIONS,
  STATUS_OPTIONS,
  type AdminRole,
  type AdminUserRow,
  type LocationOption,
  type UserStatus,
} from "@/components/admin/types";

interface UserFormModalProps {
  isOpen: boolean;
  /** null = create, otherwise edit this user */
  user: AdminUserRow | null;
  locations: LocationOption[];
  onClose: () => void;
  onSaved: (message: string) => void;
}

export function UserFormModal({ isOpen, user, locations, onClose, onSaved }: UserFormModalProps) {
  const isEdit = user !== null;

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AdminRole>("operator");
  const [locationId, setLocationId] = useState("");
  const [status, setStatus] = useState<UserStatus>("active");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setName(user?.name ?? "");
    setEmail(user?.email ?? "");
    setRole(user?.role ?? "operator");
    setLocationId(user?.location_id ?? locations[0]?.id ?? "");
    setStatus(user?.status ?? "active");
    setPassword("");
    setConfirm("");
    setError(null);
  }, [isOpen, user, locations]);

  const handleSubmit = async () => {
    if (!name.trim()) return setError("Nama wajib diisi");
    if (!locationId) return setError("Lokasi wajib dipilih");
    if (!isEdit) {
      if (!email.trim()) return setError("Email wajib diisi");
      const pwError = passwordPairError(password, confirm);
      if (pwError) return setError(pwError);
    }

    setSaving(true);
    setError(null);
    try {
      const res = await fetch(isEdit ? `/api/admin/users/${user.id}` : "/api/admin/users", {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(
          isEdit
            ? { name, role, location_id: locationId, status }
            : { name, email, role, location_id: locationId, password, confirm_password: confirm }
        ),
      });
      if (!res.ok) throw new Error(await apiError(res, "Gagal menyimpan user"));
      const body = await res.json();
      onSaved(body.message || "Data Berhasil Disimpan");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEdit ? "Edit User" : "Tambah User"}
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
            {saving ? "Menyimpan..." : "Simpan"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-100 text-red-600 text-xs font-semibold text-center">
            {error}
          </div>
        )}

        <Input label="Nama" required value={name} onChange={(e) => setName(e.target.value)} disabled={saving} />

        {isEdit ? (
          <Input label="Email" value={email} disabled helperText="Ubah email lewat menu Pulihkan Akun." />
        ) : (
          <Input
            label="Email"
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={saving}
            autoComplete="off"
          />
        )}

        <div className="grid grid-cols-2 gap-4">
          <Select
            label="Role"
            required
            value={role}
            onChange={(e) => setRole(e.target.value as AdminRole)}
            options={ROLE_OPTIONS}
            disabled={saving}
          />
          <Select
            label="Lokasi"
            required
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            options={locations.map((l) => ({ value: l.id, label: l.name }))}
            placeholder="Pilih lokasi"
            disabled={saving}
          />
        </div>

        {isEdit ? (
          <Select
            label="Status"
            required
            value={status}
            onChange={(e) => setStatus(e.target.value as UserStatus)}
            options={STATUS_OPTIONS}
            disabled={saving}
          />
        ) : (
          <PasswordPairFields
            label="Password Awal"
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
