"use client";

import { Sidebar } from "@/components/sidebar";
import { RoleGuard } from "@/components/role-guard";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RoleGuard>
      <div className="flex h-screen overflow-hidden">
        <Sidebar />
        <main className="flex-1 overflow-y-auto p-4 pt-16 md:p-6 md:pt-6">{children}</main>
      </div>
    </RoleGuard>
  );
}
