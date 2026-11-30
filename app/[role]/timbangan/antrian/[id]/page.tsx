"use client";

import React, { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, CaretDown } from "@phosphor-icons/react";
import { Card, Input, Select, Button, Breadcrumbs } from "@/components/ui";
import { ReceiptModal } from "@/components/dashboard/ReceiptModal";
import { Toast } from "@/components/ui/Toast";
import axios from "@/lib/axios";
import { SCALE_FALLBACK_WEIGHT } from "@/lib/scale";
import { fallbackToastMessage } from "@/lib/scaleFieldController";
import { useScaleField } from "@/lib/useScaleField";
import { ScaleStatus } from "@/components/timbangan/ScaleStatus";
import { ArrowClockwise, LockSimple, LockSimpleOpen } from "@phosphor-icons/react";

// ─── Draft helpers ────────────────────────────────────────────────────────────

interface DraftTimbanganOut {
  draftId: string;
  type: "loading_out";
  transactionId: string;
  payload: { tare: string; loading_out: string; };
  meta: { nopol: string; customer: string; supir: string; };
  savedAt: string;
  status: "draft" | "failed";
}

const DRAFT_KEY = "timbangan_drafts";

function getDrafts(): any[] {
  if (typeof window === "undefined") return [];
  return JSON.parse(localStorage.getItem(DRAFT_KEY) || "[]");
}

function saveDraftOut(transactionId: string, payload: DraftTimbanganOut["payload"], meta: DraftTimbanganOut["meta"]) {
  const drafts = getDrafts();
  drafts.push({
    draftId: `draft-out-${Date.now()}`,
    type: "loading_out",
    transactionId,
    payload,
    meta,
    savedAt: new Date().toISOString(),
    status: "draft",
  });
  localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts));
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function AntrianTimbanganDetailPage() {
  const params = useParams();
  const router = useRouter();
  const role = (params.role as string) || "branch";
  const transactionId = params.id as string;

  const [isHargaSpesial, setIsHargaSpesial] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formData, setFormData] = useState({
    nopol: "N 1234 AC", customer: "Abah", supir: "Budi",
    masuk: "15:00", keluar: "", bruto: "100", tara: "0",
    harga: "", paymentMethod: "cash",
  });
  const [isReceiptOpen, setIsReceiptOpen] = useState(false);
  const [authUserName, setAuthUserName] = useState("");
  const [data, setData] = useState<any>({});
  const [showToast, setShowToast] = useState(false);
  const [toastMessage, setToastMessage] = useState("");
  const [toastType, setToastType] = useState<"success" | "error" | "warning">("success");

  // ── Timbangan (weight scale) fetch state — Bruto & Tara ──────────────────
  const [isBrutoLocked, setIsBrutoLocked] = useState(true); // Bruto is from DB, locked by default
  const [isTaraLocked, setIsTaraLocked] = useState(false);
  // Last scale read for each field fell back to SCALE_FALLBACK_WEIGHT (scale offline)
  const [brutoFallback, setBrutoFallback] = useState(false);
  const [taraFallback, setTaraFallback] = useState(false);
  // Polls the scale bridge until the weight is stable; fills the field only with an accepted weight.
  const brutoScale = useScaleField((r) => {
    if (!r.keepValue) setFormData((cur) => ({ ...cur, bruto: String(r.weight) }));
    setIsBrutoLocked(!r.isFallback);
    setBrutoFallback(r.isFallback && !r.keepValue);
    if (r.isFallback) showWarningToast(fallbackToastMessage("Berat", r));
  });
  const taraScale = useScaleField((r) => {
    if (!r.keepValue) setFormData((cur) => ({ ...cur, tara: String(r.weight) }));
    setIsTaraLocked(!r.isFallback);
    setTaraFallback(r.isFallback && !r.keepValue);
    if (r.isFallback) showWarningToast(fallbackToastMessage("Tara", r));
  });
  const { markConfirmed: confirmBruto } = brutoScale;
  const { markConfirmed: confirmTara, start: startTaraScale, cancel: cancelTaraScale } = taraScale;

  useEffect(() => {
    axios.get<{ data?: { name?: string } }>("/api/auth/me")
      .then((res) => {
        const name = res.data?.data?.name;
        if (name) setAuthUserName(name);
      }).catch(() => {});
  }, []);

  useEffect(() => {
    async function fetchTransaction(id: string) {
      try {
        const response = await axios.get(`/api/branch/transaction/${id}`);
        const transaction = response.data.data;
        setData(transaction);
        setIsHargaSpesial(transaction.ownership_type === "special");
        setFormData((current) => ({
          ...current,
          nopol: transaction.lisence_plate ?? current.nopol,
          customer: transaction.owner_name ?? current.customer,
          supir: transaction.driver ?? current.supir,
          masuk: transaction.loading_in || current.masuk,
          keluar: transaction.loading_out || current.keluar,
          bruto: String(transaction.bruto ?? current.bruto),
          tara: String(transaction.tare ?? current.tara),
          harga: String(transaction.price ?? current.harga),
          paymentMethod: transaction.payment_method ?? current.paymentMethod,
        }));
        // Values saved in the DB count as confirmed: a scale fallback must not replace them.
        if (transaction.bruto != null) confirmBruto();
        if ((Number(transaction.tare) || 0) > 0) confirmTara();
      } catch (error) {
        console.error("Error fetching transaction data:", error);
      }
    }
    if (transactionId) fetchTransaction(transactionId);
  }, [transactionId, confirmBruto, confirmTara]);

  // Auto-fetch TARA on mount (after DB data loads)
  useEffect(() => {
    // Wait until DB data has been loaded (data object populated)
    if (!data || Object.keys(data).length === 0) return;

    // Only auto-fetch if TARA is still at default/zero
    const currentTara = parseFloat(formData.tara) || 0;
    if (currentTara > 0) return;

    startTaraScale();
    return () => cancelTaraScale();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per DB load, not on every tara keystroke
  }, [data, startTaraScale, cancelTaraScale]);

  const buildLoadingOutDateTime = (timeValue: string) => {
    const [hours, minutes] = timeValue.split(":");
    const d = new Date();
    d.setHours(Number(hours) || 0, Number(minutes) || 0, 0, 0);
    return d.toISOString();
  };

  const handleSave = async () => {
    if (!transactionId) return;

    const payload = {
      tare: formData.tara,
      loading_out: buildLoadingOutDateTime(formData.keluar),
    };

    try {
      setIsSaving(true);
      await axios.put(`/api/branch/transaction/out/${transactionId}`, payload);
      router.push(`/${role}/timbangan?success=true`);
    } catch (error) {
      console.error("Error saving transaction out:", error);
      // API gagal → simpan draft
      saveDraftOut(transactionId, payload, {
        nopol: formData.nopol,
        customer: formData.customer,
        supir: formData.supir,
      });
      setToastType("warning");
      setToastMessage("Gagal menyimpan. Data disimpan sebagai draft.");
      setShowToast(true);
      setTimeout(() => router.push(`/${role}/timbangan?draft=true`), 1200);
    } finally {
      setIsSaving(false);
    }
  };

  const isFormValid = formData.nopol && formData.customer && formData.supir && formData.masuk && formData.keluar && formData.bruto && formData.tara && formData.harga && formData.paymentMethod;

  const showErrorToast = (message: string) => { setToastType("error"); setToastMessage(message); setShowToast(true); };
  const showWarningToast = (message: string) => { setToastType("warning"); setToastMessage(message); setShowToast(true); };

  const handleFetchBruto = () => {
    if (isBrutoLocked) {
      setIsBrutoLocked(false);
      return;
    }
    brutoScale.start();
  };

  const handleFetchTara = () => {
    if (isTaraLocked) {
      setIsTaraLocked(false);
      return;
    }
    taraScale.start();
  };

  const brutoVal = parseFloat(formData.bruto) || 0;
  const taraVal = parseFloat(formData.tara) || 0;
  const nettoKw = Math.max(0, brutoVal - taraVal) / 100;
  const hargaVal = parseFloat(formData.harga.replace(/[^0-9]/g, "")) || 0;
  const totalHarga = nettoKw * 100 * hargaVal;
  const totalHargaDisplay = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", minimumFractionDigits: 0 }).format(totalHarga);

  const receiptData = {
    customer: formData.customer,
    nopol: formData.nopol,
    masuk: formData.masuk,
    keluar: formData.keluar,
    bruto: formData.bruto,
    tara: formData.tara,
    netto: nettoKw.toFixed(2),
    hargaPerKw: hargaVal.toLocaleString("id-ID"),
    total: totalHargaDisplay,
    operator: authUserName || "-",
    // Entry date from the transaction; exit is set now unless it was already saved.
    tglMasuk: data?.loading_in_date ?? undefined,
    tglKeluar: data?.loading_out_date ?? undefined,
    nettoKg: String(Math.max(0, brutoVal - taraVal)),
    brutoFallback: brutoFallback && brutoVal === SCALE_FALLBACK_WEIGHT,
    taraFallback: taraFallback && taraVal === SCALE_FALLBACK_WEIGHT,
  };

  return (
    <div className="flex flex-col gap-6 w-full max-w-full pb-10">
      <Toast isVisible={showToast} onClose={() => setShowToast(false)} type={toastType} message={toastMessage} />

      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Button variant="white" size="sm" onClick={() => router.back()} className="p-2" icon={<ArrowLeft size={18} weight="bold" className="text-gray-600" />} />
            <h1 className="text-2xl font-bold text-gray-900 tracking-tight">Antrian Timbangan</h1>
          </div>
          <Breadcrumbs items={[{ label: "Timbangan", href: `/${role}/timbangan` }, { label: "Antrian Timbangan", active: true }]} />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 flex flex-col gap-6">
          <Card title="Form Timbangan" className="h-full">
            <div className="flex flex-col gap-5">
              <Input label="Input Nopol" required disabled value={formData.nopol} />
              <Input label="Customer" required disabled value={formData.customer} />
              <Input label="Supir" required disabled value={formData.supir} />
              <div className="grid grid-cols-2 gap-4">
                <Input label="Masuk" required type="time" disabled value={formData.masuk} />
                <Input label="Keluar" type="time" value={formData.keluar} onChange={(e) => setFormData({ ...formData, keluar: e.target.value })} />
              </div>
              <div className="grid grid-cols-2 gap-4">
                {/* Bruto — dengan tombol ambil dari timbangan */}
                <div className="flex flex-col gap-2 w-full">
                  <label className="text-xs font-bold text-gray-600">Bruto(Kg) <span className="text-red-500">*</span></label>
                  <div className="flex items-center gap-2">
                    <Input
                      required
                      type="number"
                      placeholder="0"
                      value={formData.bruto}
                      disabled={isBrutoLocked}
                      readOnly={isBrutoLocked}
                      onChange={(e) => { brutoScale.markEdited(); setFormData({ ...formData, bruto: e.target.value }); }}
                      className={`flex-1 ${isBrutoLocked ? "bg-gray-50 text-gray-500 cursor-not-allowed" : ""}`}
                    />
                    <Button
                      type="button"
                      variant="white"
                      size="sm"
                      onClick={handleFetchBruto}
                      disabled={brutoScale.isWaiting}
                      title={isBrutoLocked ? "Buka kunci untuk ubah manual" : "Ambil berat dari timbangan"}
                      className="p-2 shrink-0"
                      icon={
                        brutoScale.isWaiting ? (
                          <ArrowClockwise size={18} className="animate-spin text-gray-500" />
                        ) : isBrutoLocked ? (
                          <LockSimple size={18} weight="bold" className="text-[#00A3FF]" />
                        ) : (
                          <LockSimpleOpen size={18} weight="bold" className="text-gray-600" />
                        )
                      }
                    >
                      {null}
                    </Button>
                  </div>
                  <ScaleStatus status={brutoScale.status} onRetry={brutoScale.start} />
                </div>

                {/* Tara — dengan tombol ambil dari timbangan */}
                <div className="flex flex-col gap-2 w-full">
                  <label className="text-xs font-bold text-gray-600">Tara(Kg)</label>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      placeholder="0"
                      value={formData.tara}
                      disabled={isTaraLocked}
                      readOnly={isTaraLocked}
                      onChange={(e) => { taraScale.markEdited(); setFormData({ ...formData, tara: e.target.value }); }}
                      className={`flex-1 ${isTaraLocked ? "bg-gray-50 text-gray-500 cursor-not-allowed" : ""}`}
                    />
                    <Button
                      type="button"
                      variant="white"
                      size="sm"
                      onClick={handleFetchTara}
                      disabled={taraScale.isWaiting}
                      title={isTaraLocked ? "Buka kunci untuk ubah manual" : "Ambil berat dari timbangan"}
                      className="p-2 shrink-0"
                      icon={
                        taraScale.isWaiting ? (
                          <ArrowClockwise size={18} className="animate-spin text-gray-500" />
                        ) : isTaraLocked ? (
                          <LockSimple size={18} weight="bold" className="text-[#00A3FF]" />
                        ) : (
                          <LockSimpleOpen size={18} weight="bold" className="text-gray-600" />
                        )
                      }
                    >
                      {null}
                    </Button>
                  </div>
                  <ScaleStatus status={taraScale.status} onRetry={taraScale.start} />
                </div>
              </div>
              <div className="flex items-center justify-between py-2">
                <label className="text-xs font-bold text-gray-600">Harga Spesial <span className="text-red-500">*</span></label>
                <button onClick={() => { if (data?.ownership_type === "special") return; setIsHargaSpesial((cur) => !cur); }} disabled={data?.ownership_type === "special"} className={`w-12 h-6 rounded-full transition-all relative ${isHargaSpesial ? "bg-[#00A3FF]" : "bg-gray-200"} ${data?.ownership_type === "special" ? "opacity-60 cursor-not-allowed" : ""}`}>
                  <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${isHargaSpesial ? "left-7" : "left-1"}`} />
                </button>
              </div>
              <Input label="Harga" required disabled value={String(data?.price ?? "")} />
              <Select label="Payment Method" required disabled value={formData.paymentMethod} onChange={(e) => setFormData({ ...formData, paymentMethod: e.target.value })} icon={<CaretDown size={18} weight="bold" />} options={[{ value: "cash", label: "Cash" }, { value: "transfer", label: "Transfer" }]} />
            </div>
          </Card>
        </div>

        <div className="lg:col-span-5 flex flex-col gap-6">
          <Card title="Output Timbangan">
            <div className="flex flex-col gap-5">
              <Input label="Output Netto(kw)" placeholder="" disabled value={nettoKw.toFixed(2)} />
              <Input label="Output Harga" placeholder="" disabled value={totalHargaDisplay} />
            </div>
          </Card>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7">
          <Button variant="white" className="w-full py-4 text-sm font-bold" onClick={() => router.back()}>Batal</Button>
        </div>
        <div className="lg:col-span-5 flex flex-col gap-4">
          <Button variant="white" className="w-full py-4 text-sm font-bold" onClick={() => setIsReceiptOpen(true)}>Print Struk</Button>
          <Button variant="primary" className={`w-full py-4 text-sm font-bold bg-[#009262] hover:bg-[#007a52] ${!isFormValid || isSaving ? "opacity-50 cursor-not-allowed" : ""}`} disabled={!isFormValid || isSaving} onClick={handleSave}>
            {isSaving ? "Menyimpan..." : "Simpan"}
          </Button>
        </div>
      </div>

      <ReceiptModal isOpen={isReceiptOpen} onClose={() => setIsReceiptOpen(false)} data={receiptData} />
    </div>
  );
}