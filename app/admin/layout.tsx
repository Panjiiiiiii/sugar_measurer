import React from "react";
import { headers } from "next/headers";
import Sidebar from "@/components/dashboard/Sidebar";
import FinanceHeader from "@/components/finance/FinanceHeader";
import PushNotificationInit from "@/components/PushNotificationInit";

// Static admin area. Not under app/[role] because those pages are shared and
// scoped to one location; admin pages see all locations.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const headersList = await headers();
  const userId = headersList.get("x-user-id") ?? "";

  return (
    <div className="min-h-screen bg-[#F9FAFB] flex role-finance-manager">
      <Sidebar />
      <div className="flex-1 flex flex-col ml-64 min-w-0">
        <FinanceHeader />
        <main className="flex-1 mt-[72px] p-8 overflow-x-hidden w-full">
          {userId && <PushNotificationInit userId={userId} />}
          {children}
        </main>
      </div>
    </div>
  );
}
