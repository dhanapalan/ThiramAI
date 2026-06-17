"use client";

import { useRouter } from "next/navigation";
import { useCandidateAuth } from "@/lib/auth";
import { CandidateSidebar } from "@/components/sidebar";
import { useEffect } from "react";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { candidate, loading } = useCandidateAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !candidate) router.replace("/login");
  }, [candidate, loading, router]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-gray-400">
        Loading…
      </div>
    );
  }

  if (!candidate) return null;

  return (
    <div className="flex min-h-screen">
      <CandidateSidebar />
      <main className="flex-1 overflow-auto p-8">{children}</main>
    </div>
  );
}
