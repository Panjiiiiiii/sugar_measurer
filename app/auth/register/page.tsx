import React from "react";
import RegisterFlow from "@/components/auth/RegisterFlow";

export const metadata = { title: "Daftar Akun" };

export default function RegisterPage() {
  return (
    <div className="min-h-screen w-full bg-[#f4f5f7] flex items-center justify-center py-12">
      <RegisterFlow />
    </div>
  );
}
