"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useParams } from "next/navigation";
import { 
  Scales, 
  Truck, 
  User,
  Users,
  SquaresFour,
  ArrowsLeftRight,
  Lightning,
  Sun,
  Moon
} from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";

export default function Sidebar() {
  const pathname = usePathname();
  const params = useParams();
  const { theme, toggleTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);
  
  // The admin area lives under static routes (app/admin/...), so there is no [role] param.
  const isAdmin = pathname.startsWith("/admin");
  const roleRaw = params.role as string;
  const role = isAdmin ? "admin" : (!roleRaw || roleRaw === "undefined") ? "branch" : roleRaw;

  // Pending registrations badge on "Kelola User" (refreshes on navigation)
  const [pendingCount, setPendingCount] = React.useState(0);
  React.useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    fetch("/api/admin/users?status=pending&limit=1", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => { if (!cancelled && json) setPendingCount(Number(json.pending_count ?? 0)); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [isAdmin, pathname]);

  const adminMenuItems = [
    { name: "Dashboard", icon: SquaresFour, href: "/admin/dashboard", badge: 0 },
    { name: "Data Transaksi", icon: ArrowsLeftRight, href: "/admin/transaksi", badge: 0 },
    { name: "Kelola User", icon: Users, href: "/admin/user", badge: pendingCount },
  ];

  const branchMenuItems = [
    {
      name: "Timbangan",
      icon: Scales,
      href: `/${role}/timbangan`,
    },
    {
      name: "Data Truk",
      icon: Truck,
      href: `/${role}/truk`,
    },
    {
      name: "Data Customer",
      icon: User,
      href: `/${role}/customer`,
    },
    {
      name: "Riwayat Transaksi",
      icon: ArrowsLeftRight,
      href: `/${role}/transaksi`,
    },
  ];

  const menuItems: { name: string; icon: typeof Scales; href: string; badge?: number }[] =
    isAdmin ? adminMenuItems : branchMenuItems;

  return (
    <div className="sidebar-container w-64 h-full bg-white border-r border-gray-100 flex flex-col fixed left-0 top-0 transition-all z-50">
      {/* Brand */}
      <div className="p-6 flex items-center gap-3">
        <div className="w-10 h-10 bg-blue-600 rounded-full flex items-center justify-center shrink-0">
          <Lightning weight="fill" className="text-white text-xl" />
        </div>
        <span className="font-bold text-gray-900 text-lg leading-tight">
          PT Musla Trans Utama
        </span>
      </div>

      {/* Menu Label */}
      <div className="px-6 py-4">
        <span className="text-[10px] font-bold text-gray-400 uppercase tracking-[0.1em]">
          Menu
        </span>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3">
        <ul className="space-y-1">
          {menuItems.map((item) => {
            const isActive = pathname.startsWith(item.href);
            const Icon = item.icon;
            
            return (
              <li key={item.name}>
                <Link
                  href={item.href}
                  className={`flex items-center gap-3 px-3 py-3 rounded-xl transition-all ${
                    isActive
                      ? "bg-blue-50/80 text-[#2563EB]"
                      : "text-[#64748B] hover:bg-gray-50/80 hover:text-gray-900"
                  }`}
                >
                  <Icon 
                    size={22} 
                    weight={isActive ? "fill" : "bold"} 
                  />
                  <span className={`text-sm font-bold ${isActive ? "text-[#2563EB]" : "text-[#64748B]"}`}>
                    {item.name}
                  </span>
                  {item.badge ? (
                    <span className="ml-auto min-w-5 h-5 px-1.5 rounded-full bg-[#FFF4E6] text-[#F97316] text-[10px] font-bold inline-flex items-center justify-center">
                      {item.badge}
                    </span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Theme Toggle */}
      <div className="px-3 py-4 border-t border-gray-100 dark:border-zinc-800/80 mt-auto">
        <button
          onClick={toggleTheme}
          className="w-full flex items-center gap-3 px-3 py-3 rounded-xl transition-all text-[#64748B] hover:bg-gray-50/80 hover:text-gray-900 cursor-pointer"
        >
          {!mounted ? (
            <>
              <Moon size={22} weight="bold" />
              <span className="text-sm font-bold text-[#64748B]">Mode Gelap</span>
            </>
          ) : theme === "light" ? (
            <>
              <Moon size={22} weight="bold" />
              <span className="text-sm font-bold text-[#64748B]">Mode Gelap</span>
            </>
          ) : (
            <>
              <Sun size={22} weight="bold" />
              <span className="text-sm font-bold text-[#64748B]">Mode Terang</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
