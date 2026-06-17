"use client";

import { Sidebar } from "@/components/sidebar";
import { AdminGuard } from "@/components/admin-guard";

export default function AdminDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AdminGuard>
      <div className="flex h-screen overflow-hidden relative">
        {/* Ambient background glows */}
        <div className="pointer-events-none fixed -top-[20%] -left-[10%] h-[50%] w-[50%] rounded-full bg-violet-600/20 blur-[120px]" />
        <div className="pointer-events-none fixed -bottom-[20%] -right-[10%] h-[50%] w-[50%] rounded-full bg-indigo-600/20 blur-[120px]" />
        
        <Sidebar />
        <main className="relative z-10 flex-1 overflow-y-auto p-6 lg:p-8">{children}</main>
      </div>
    </AdminGuard>
  );
}
