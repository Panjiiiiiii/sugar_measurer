"use client";

import React, { useCallback, useEffect, useState } from "react";
import { DotsThreeVertical, MagnifyingGlass } from "@phosphor-icons/react";
import { ActionMenu, Badge, Card, DeleteModal, Select, Toast } from "@/components/ui";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { UserFormModal } from "@/components/admin/UserFormModal";
import { RecoveryModal } from "@/components/admin/RecoveryModal";
import {
  apiError,
  roleLabel,
  ROLE_OPTIONS,
  statusLabel,
  STATUS_OPTIONS,
  type AdminUserRow,
  type LocationOption,
} from "@/components/admin/types";

interface PaginationMeta {
  number_page: number;
  total_page: number;
  total_data: number;
}

const PAGE_SIZE = 10;

const STATUS_BADGE: Record<string, "orange" | "success" | "gray"> = {
  pending: "orange",
  active: "success",
  disabled: "gray",
};

export default function AdminUserPage() {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({ number_page: 1, total_page: 1, total_data: 0 });
  const [pendingCount, setPendingCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [locations, setLocations] = useState<LocationOption[]>([]);
  const [meId, setMeId] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AdminUserRow | null>(null);
  const [recoveryUser, setRecoveryUser] = useState<AdminUserRow | null>(null);
  const [deletingUser, setDeletingUser] = useState<AdminUserRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [toast, setToast] = useState<{ message: string; type: "success" | "error" | "warning" } | null>(null);
  const showToast = (message: string, type: "success" | "error" | "warning" = "success") =>
    setToast({ message, type });

  // Debounce the search box
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Filters change → back to page 1
  useEffect(() => { setCurrentPage(1); }, [search, roleFilter, statusFilter]);

  useEffect(() => {
    fetch("/api/location?page=1&limit=100", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => setLocations((json?.data ?? []).map((l: LocationOption) => ({ id: l.id, name: l.name }))))
      .catch(() => {});
    fetch("/api/auth/me", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => setMeId(json?.data?.id ?? ""))
      .catch(() => {});
  }, []);

  const fetchUsers = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(currentPage), limit: String(PAGE_SIZE) });
      if (search) params.set("q", search);
      if (roleFilter) params.set("role", roleFilter);
      if (statusFilter) params.set("status", statusFilter);
      const res = await fetch(`/api/admin/users?${params}`, { credentials: "include" });
      if (!res.ok) throw new Error(await apiError(res, "Gagal memuat data user"));
      const json = await res.json();
      setUsers(json.data ?? []);
      setPagination(json.page);
      setPendingCount(Number(json.pending_count ?? 0));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan");
    } finally {
      setIsLoading(false);
    }
  }, [currentPage, search, roleFilter, statusFilter]);

  useEffect(() => { fetchUsers(); }, [fetchUsers]);

  const setStatus = async (row: AdminUserRow, status: "active" | "disabled") => {
    setBusyId(row.id);
    try {
      const res = await fetch(`/api/admin/users/${row.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error(await apiError(res, "Gagal memperbarui status"));
      const json = await res.json();
      showToast(json.message || "Status diperbarui");
      await fetchUsers();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal memperbarui status", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deletingUser) return;
    try {
      const res = await fetch(`/api/admin/users/${deletingUser.id}`, { method: "DELETE", credentials: "include" });
      if (!res.ok) throw new Error(await apiError(res, "Gagal menghapus user"));
      const json = await res.json();
      // Users with history are disabled instead of deleted: tell the admin why.
      showToast(json.message, json.disabled ? "warning" : "success");
      await fetchUsers();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Gagal menghapus user", "error");
    } finally {
      setDeletingUser(null);
    }
  };

  return (
    <div className="space-y-8 w-full max-w-full">
      <Toast
        isVisible={toast !== null}
        message={toast?.message ?? ""}
        type={toast?.type ?? "success"}
        duration={toast?.type === "warning" ? 6000 : 3000}
        onClose={() => setToast(null)}
      />

      <DeleteModal
        isOpen={deletingUser !== null}
        onClose={() => setDeletingUser(null)}
        onConfirm={handleDeleteConfirm}
        message={`Apakah anda yakin ingin menghapus user ${deletingUser?.name ?? ""}? User yang memiliki transaksi akan dinonaktifkan, bukan dihapus.`}
      />

      <UserFormModal
        isOpen={formOpen}
        user={editingUser}
        locations={locations}
        onClose={() => setFormOpen(false)}
        onSaved={(message) => {
          setFormOpen(false);
          showToast(message);
          fetchUsers();
        }}
      />

      <RecoveryModal
        isOpen={recoveryUser !== null}
        user={recoveryUser}
        onClose={() => setRecoveryUser(null)}
        onRecovered={(message) => {
          setRecoveryUser(null);
          showToast(message);
          fetchUsers();
        }}
      />

      <PageHeader
        title="Kelola User"
        primaryAction={{
          label: "Add",
          onClick: () => { setEditingUser(null); setFormOpen(true); },
        }}
      />

      <Card
        title={
          <div className="flex items-center gap-3">
            <h3 className="text-base font-bold text-gray-900">Data User</h3>
            {pendingCount > 0 && (
              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === "pending" ? "" : "pending")}
                className="cursor-pointer"
                title="Tampilkan akun yang menunggu persetujuan"
              >
                <Badge variant="orange">{pendingCount} menunggu persetujuan</Badge>
              </button>
            )}
          </div>
        }
        noPadding
        headerAction={
          <div className="flex items-center gap-3">
            <div className="relative">
              <MagnifyingGlass size={16} weight="bold" className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari nama atau email"
                className="w-56 h-[40px] pl-10 pr-4 rounded-xl border border-gray-100 bg-white text-xs font-semibold text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500/10"
              />
            </div>
            <div className="w-36">
              <Select
                variant="compact"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                options={[{ value: "", label: "Semua Role" }, ...ROLE_OPTIONS]}
              />
            </div>
            <div className="w-36">
              <Select
                variant="compact"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={[{ value: "", label: "Semua Status" }, ...STATUS_OPTIONS]}
              />
            </div>
          </div>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-gray-100 text-xs font-semibold text-gray-400">
                <th className="px-8 py-5 text-left font-semibold text-gray-400">Nama</th>
                <th className="px-8 py-5 text-left font-semibold text-gray-400">Email</th>
                <th className="px-8 py-5 text-left font-semibold text-gray-400">Role</th>
                <th className="px-8 py-5 text-left font-semibold text-gray-400">Lokasi</th>
                <th className="px-8 py-5 text-left font-semibold text-gray-400">Status</th>
                <th className="px-8 py-5 text-right font-semibold text-gray-400">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="px-8 py-10 text-center text-sm font-medium text-gray-400">
                    Memuat data...
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan={6} className="px-8 py-10 text-center text-sm font-medium text-red-400">
                    {error}
                  </td>
                </tr>
              ) : users.length > 0 ? (
                users.map((row) => {
                  const isSelf = row.id === meId;
                  return (
                    <tr key={row.id} className="hover:bg-gray-50/50 transition-colors">
                      <td className="px-8 py-4 text-xs font-semibold text-[#111827] text-left">
                        {row.name}
                        {isSelf && <span className="ml-2 text-[10px] font-bold text-gray-400">(Anda)</span>}
                      </td>
                      <td className="px-8 py-4 text-xs font-medium text-gray-500 text-left">
                        {row.email}
                        {row.auth_provider === "google" && (
                          <span className="ml-2 text-[10px] font-bold text-gray-400">Google</span>
                        )}
                      </td>
                      <td className="px-8 py-4 text-xs font-medium text-gray-500 text-left">{roleLabel(row.role)}</td>
                      <td className="px-8 py-4 text-xs font-medium text-gray-500 text-left">{row.location?.name ?? "-"}</td>
                      <td className="px-8 py-4 text-left">
                        <Badge variant={STATUS_BADGE[row.status] ?? "gray"}>{statusLabel(row.status)}</Badge>
                      </td>
                      <td className="px-8 py-4 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          {row.status === "pending" && (
                            <>
                              <button
                                onClick={() => setStatus(row, "active")}
                                disabled={busyId === row.id}
                                className="px-3 py-2 rounded-xl bg-[#10B981] hover:bg-[#0E9F6E] text-white text-[11px] font-bold transition-all disabled:opacity-50 cursor-pointer"
                              >
                                Setujui
                              </button>
                              <button
                                onClick={() => setStatus(row, "disabled")}
                                disabled={busyId === row.id}
                                className="px-3 py-2 rounded-xl border border-red-100 text-red-500 hover:bg-red-50 text-[11px] font-bold transition-all disabled:opacity-50 cursor-pointer"
                              >
                                Tolak
                              </button>
                            </>
                          )}
                          <ActionMenu
                            trigger={
                              <button className="p-2 text-gray-400 hover:text-gray-900 border border-gray-100 rounded-xl hover:bg-white hover:shadow-sm transition-all inline-flex items-center justify-center cursor-pointer">
                                <DotsThreeVertical size={18} weight="bold" />
                              </button>
                            }
                            items={[
                              { label: "Edit", onClick: () => { setEditingUser(row); setFormOpen(true); } },
                              ...(isSelf ? [] : [
                                { label: "Pulihkan Akun", onClick: () => setRecoveryUser(row) },
                                { label: "Hapus", variant: "danger" as const, onClick: () => setDeletingUser(row) },
                              ]),
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={6} className="px-8 py-10 text-center text-sm font-medium text-gray-400">
                    Tidak ada data user
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {!isLoading && !error && pagination.total_page > 1 && (
          <div className="flex items-center justify-between px-8 py-4 border-t border-gray-100">
            <span className="text-xs text-gray-400">
              Halaman {pagination.number_page} dari {pagination.total_page} ({pagination.total_data} data)
            </span>
            <div className="flex gap-2">
              <button
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => p - 1)}
                className="px-3 py-1.5 text-xs font-semibold border border-gray-200 rounded-lg disabled:opacity-40 hover:bg-gray-50 transition-all"
              >
                Sebelumnya
              </button>
              <button
                disabled={currentPage >= pagination.total_page}
                onClick={() => setCurrentPage((p) => p + 1)}
                className="px-3 py-1.5 text-xs font-semibold border border-gray-200 rounded-lg disabled:opacity-40 hover:bg-gray-50 transition-all"
              >
                Berikutnya
              </button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
