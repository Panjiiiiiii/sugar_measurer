"use client";

import React, { Suspense, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AdminTimbanganTab } from "@/components/admin/AdminTimbanganTab";
import { AdminTransferTab } from "@/components/admin/AdminTransferTab";
import { TransaksiTabBar, type TransaksiTab } from "@/components/admin/TransaksiTabs";
import type { LocationOption } from "@/components/admin/types";

/**
 * Data Transaksi (read-only): "Timbangan" and "Transfer" tabs across all
 * locations. Tab, location and filters live in the URL like the other pages.
 */
function AdminTransaksiContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab: TransaksiTab = searchParams.get("tab") === "transfer" ? "transfer" : "timbangan";

  const [locations, setLocations] = useState<LocationOption[]>([]);
  useEffect(() => {
    fetch("/api/location?page=1&limit=100", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) =>
        setLocations(
          (json?.data ?? []).map((l: LocationOption) => ({ id: l.id, name: l.name, sugar_price: l.sugar_price }))
        )
      )
      .catch(() => {});
  }, []);

  // Switching tab or location resets the page and the tab-specific filters.
  const navigate = (nextTab: TransaksiTab, locationId: string) => {
    const next = new URLSearchParams();
    next.set("tab", nextTab);
    if (locationId) next.set("location_id", locationId);
    router.push(`${pathname}?${next.toString()}`);
  };
  const locationId = searchParams.get("location_id") ?? "";

  const tabBar = <TransaksiTabBar active={tab} onChange={(t) => navigate(t, locationId)} />;
  const props = { locations, tabBar, onLocationChange: (id: string) => navigate(tab, id) };

  return tab === "transfer" ? <AdminTransferTab {...props} /> : <AdminTimbanganTab {...props} />;
}

export default function AdminTransaksiPage() {
  return (
    <Suspense fallback={null}>
      <AdminTransaksiContent />
    </Suspense>
  );
}
